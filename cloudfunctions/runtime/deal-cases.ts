import type { AdminWriteContext, AdminWriteResult } from "@dormdeal/domain";
import { planDealLifecycle } from "@dormdeal/domain";
import { sha256Hex } from "@dormdeal/shared";
import { createMysqlDealLifecycleStore } from "./deal-lifecycle.js";
import { execSql } from "./mysql.js";
import { asText, asMoneyText, sqlRows } from "./sql-result.js";

type Execute = typeof execSql;
export async function listDealCases(schoolId: string | null, run: Execute = execSql) {
  const rows = sqlRows(
    await run(
      "SELECT d.id, d.listing_id, d.buyer_id, d.seller_id, d.agreed_price, d.version, d.updated_at, COALESCE(l.title,w.title) AS title, COALESCE(l.school_id,w.school_id) AS school_id FROM deals d LEFT JOIN listings l ON l.id = d.listing_id LEFT JOIN wanted_requests w ON w.id = d.wanted_id WHERE d.status = 'disputed' AND ((? <=> NULL) OR COALESCE(l.school_id,w.school_id) = ?) ORDER BY d.updated_at DESC, d.id DESC LIMIT 100",
      [schoolId, schoolId],
    ),
  );
  return {
    items: rows.map((row) => ({
      dealId: asText(row.id),
      listingId: asText(row.listing_id),
      title: asText(row.title),
      buyerId: asText(row.buyer_id),
      sellerId: asText(row.seller_id),
      agreedPrice: asMoneyText(row.agreed_price) ?? "0",
      version: Number(row.version),
      updatedAt:
        row.updated_at instanceof Date ? row.updated_at.toISOString() : asText(row.updated_at),
    })),
    nextCursor: null,
  };
}
export async function resolveDealCase(
  dealId: string,
  decision: "cancel" | "complete",
  version: number,
  ctx: AdminWriteContext,
  run: Execute = execSql,
): Promise<AdminWriteResult> {
  if (
    !["moderator", "school_admin", "platform_admin"].includes(ctx.role) ||
    (ctx.role !== "platform_admin" && !ctx.schoolId)
  )
    return { ok: false, code: "FORBIDDEN" };
  const store = createMysqlDealLifecycleStore(run);
  const deal = await store.get(dealId);
  if (!deal) return { ok: false, code: "RESOURCE_NOT_FOUND" };
  const subject = sqlRows(
    await run(
      deal.listingId
        ? "SELECT school_id FROM listings WHERE id = ?"
        : "SELECT school_id FROM wanted_requests WHERE id = ?",
      [deal.listingId || deal.wantedId],
    ),
  )[0];
  if (!subject || (ctx.schoolId !== null && subject.school_id !== ctx.schoolId))
    return { ok: false, code: "FORBIDDEN" };
  await store.flush(dealId);
  const key = sha256Hex(`${ctx.actorId}:${dealId}:${ctx.requestId}`);
  if (deal.lastCommandId === key) return { ok: true };
  const actorId = "adm_" + sha256Hex(ctx.actorId).slice(0, 24);
  const planned = planDealLifecycle({
    deal,
    actorId,
    expectedVersion: version,
    command: decision === "cancel" ? "resolve_cancel" : "resolve_complete",
    admin: true,
    now: Date.now(),
    reason: ctx.reason,
  });
  if (!planned.ok)
    return {
      ok: false,
      code:
        planned.code === "INVALID_INPUT"
          ? "INVALID_STATE"
          : planned.code === "FORBIDDEN"
            ? "FORBIDDEN"
            : planned.code === "CONFLICT"
              ? "CONFLICT"
              : "INVALID_STATE",
    };
  const after = { ...planned.data.after, lastCommandId: key };
  const changed = await store.apply(
    deal,
    after,
    {
      id: "dev_" + key.slice(0, 28),
      dealId,
      listingId: deal.listingId,
      wantedId: deal.wantedId ?? null,
      buyerId: deal.buyerId,
      sellerId: deal.sellerId,
      actorId,
      type: "dispute_resolved",
      fromStatus: deal.status,
      toStatus: after.status,
      reason: ctx.reason,
      createdAt: Date.now(),
      version: after.version,
      adminActorId: ctx.actorId,
      requestId: ctx.requestId,
    },
    planned.data.listingStatus,
  );
  return changed ? { ok: true } : { ok: false, code: "CONFLICT" };
}
