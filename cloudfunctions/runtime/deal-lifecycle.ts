import { DealLifecycleStatusSchema } from "@dormdeal/contracts";
import type { DealLifecycleStore, DealLifecycleEvent, LifecycleDeal } from "@dormdeal/domain";
import { planDealLifecycle } from "@dormdeal/domain";
import { logJson, newId, sha256Hex } from "@dormdeal/shared";
import { execSql } from "./mysql.js";
import { asText, sqlRows, sqlAffected, asMoneyText } from "./sql-result.js";

type Execute = (sql: string, params?: unknown[]) => Promise<unknown>;
const date = (at: number | null) =>
  at === null ? null : new Date(at).toISOString().slice(0, 23).replace("T", " ");
function time(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === "") return null;
  if (raw instanceof Date) return raw.getTime();
  const value = String(raw);
  const parsed = Date.parse(
    /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(value)
      ? value.replace(" ", "T") + "Z"
      : value,
  );
  return Number.isFinite(parsed) ? parsed : null;
}
function record(row: Record<string, unknown>): LifecycleDeal {
  return {
    dealId: asText(row.id),
    listingId: asText(row.listing_id),
    wantedId: asText(row.wanted_id) || null,
    buyerId: asText(row.buyer_id),
    sellerId: asText(row.seller_id),
    status: DealLifecycleStatusSchema.parse(row.status),
    version: Number(row.version),
    agreedPrice: asMoneyText(row.agreed_price) ?? "0.00",
    meetingTime: time(row.meeting_time),
    meetingPlace: asText(row.meeting_place) || null,
    buyerCompleted: row.buyer_completed_at != null,
    sellerCompleted: row.seller_completed_at != null,
    expiresAt: time(row.expires_at),
    lastCommandId: asText(row.last_command_id),
  };
}
function eventValue(raw: unknown): DealLifecycleEvent {
  const event =
    typeof raw === "string" ? (JSON.parse(raw) as DealLifecycleEvent) : (raw as DealLifecycleEvent);
  if (
    !event ||
    typeof event.id !== "string" ||
    typeof event.dealId !== "string" ||
    !Number.isInteger(event.version)
  )
    throw new Error("deal_pending_event_invalid");
  return event;
}

export function createMysqlDealLifecycleStore(run: Execute = execSql): DealLifecycleStore {
  const store: DealLifecycleStore = {
    async get(dealId) {
      const rows = sqlRows(await run("SELECT * FROM deals WHERE id = ?", [dealId]));
      return rows[0] ? record(rows[0]) : null;
    },
    async forContext(contextId, actorId) {
      const rows = sqlRows(
        await run(
          "SELECT d.* FROM im_contexts c JOIN deals d ON d.buyer_id = c.buyer_id AND d.seller_id = c.seller_id AND (d.id = NULLIF(c.deal_id, '') OR (NOT (c.listing_id <=> NULL) AND d.listing_id = c.listing_id) OR (NOT (c.wanted_id <=> NULL) AND d.wanted_id = c.wanted_id)) WHERE c.id = ? AND (c.buyer_id = ? OR c.seller_id = ?) ORDER BY d.created_at DESC, d.id DESC LIMIT 1",
          [contextId, actorId, actorId],
        ),
      );
      return rows[0] ? record(rows[0]) : null;
    },
    async timeline(dealId) {
      const rows = sqlRows(
        await run(
          "SELECT id, actor_id, event_type, from_status, to_status, metadata, created_at FROM deal_events WHERE deal_id = ? ORDER BY created_at DESC, id DESC LIMIT 50",
          [dealId],
        ),
      );
      return rows.reverse().map((row) => {
        let metadata: Record<string, unknown> = {};
        if (row.metadata && typeof row.metadata === "object")
          metadata = row.metadata as Record<string, unknown>;
        else if (typeof row.metadata === "string")
          metadata = JSON.parse(row.metadata) as Record<string, unknown>;
        return {
          eventId: asText(row.id),
          actorId: asText(row.actor_id),
          type: asText(row.event_type),
          fromStatus: asText(row.from_status) || null,
          toStatus: asText(row.to_status) || null,
          reason: asText(metadata.reason) || null,
          createdAt: time(row.created_at) ?? 0,
        };
      });
    },
    async flush(dealId) {
      const row = sqlRows(
        await run("SELECT pending_event FROM deals WHERE id = ? AND NOT (pending_event <=> NULL)", [
          dealId,
        ]),
      )[0];
      if (!row) return;
      const e = eventValue(row.pending_event);
      await run(
        "INSERT IGNORE INTO deal_events (id, deal_id, actor_id, event_type, from_status, to_status, metadata, created_at, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '')",
        [
          e.id,
          e.dealId,
          e.actorId,
          e.type,
          e.fromStatus,
          e.toStatus,
          JSON.stringify({ reason: e.reason, version: e.version }),
          date(e.createdAt),
        ],
      );
      const outboxId = "ox_" + sha256Hex(e.id).slice(0, 28);
      await run(
        "INSERT IGNORE INTO outbox_events (id, event_type, aggregate_type, aggregate_id, payload, status, attempt, available_at, _openid) VALUES (?, ?, 'deal', ?, ?, 'pending', 0, CURRENT_TIMESTAMP(3), '')",
        [
          outboxId,
          "deal." + e.type,
          e.dealId,
          JSON.stringify({
            dealId: e.dealId,
            listingId: e.listingId,
            wantedId: e.wantedId ?? null,
            buyerId: e.buyerId,
            sellerId: e.sellerId,
            profileId: e.buyerId,
          }),
        ],
      );
      if (e.adminActorId) {
        await run(
          "INSERT IGNORE INTO audit_logs (id, actor_type, actor_id, action, target_type, target_id, after_json, request_id, _openid) VALUES (?, 'admin', ?, 'deal.dispute_resolved', 'deal', ?, ?, ?, '')",
          [
            "aud_" + sha256Hex(e.id).slice(0, 28),
            e.adminActorId,
            e.dealId,
            JSON.stringify({ reason: e.reason, toStatus: e.toStatus }),
            e.requestId ?? null,
          ],
        );
      }
      if (["completed", "cancelled", "expired"].includes(e.toStatus)) {
        // Keep legacy context cleanup inside the recoverable journal. A crash
        // after the primary release must not leave both confirmation flags set.
        await run(
          "UPDATE im_contexts SET buyer_confirmed_at = NULL, seller_confirmed_at = NULL, deal_id = '' WHERE deal_id = ?",
          [e.dealId],
        );
      }
      await run(
        "UPDATE deals SET pending_event = NULL WHERE id = ? AND JSON_UNQUOTE(JSON_EXTRACT(pending_event, '$.id')) = ?",
        [dealId, e.id],
      );
    },
    async apply(before, after, event, listingStatus) {
      // Primary status + resource release + recoverable event journal commit in ONE statement.
      // Never unlock a newer transaction or let the legacy cancel path bypass this version.
      const table = before.listingId ? "listings" : "wanted_requests";
      const foreignKey = before.listingId ? "listing_id" : "wanted_id";
      const targetStatus =
        !before.listingId && listingStatus === "sold" ? "fulfilled" : listingStatus;
      const result = await run(
        `UPDATE deals d JOIN ${table} l ON l.id = d.${foreignKey} SET d.status = ?, d.version = ?, d.meeting_time = ?, d.meeting_place = ?, d.buyer_completed_at = IF(?, COALESCE(d.buyer_completed_at, ?), NULL), d.seller_completed_at = IF(?, COALESCE(d.seller_completed_at, ?), NULL), d.expires_at = ?, d.last_command_id = ?, d.pending_event = ?, l.status = ?, l.version = l.version + 1 WHERE d.id = ? AND d.version = ? AND d.status = ? AND (d.pending_event <=> NULL) AND l.status = 'reserved'`,
        [
          after.status,
          after.version,
          date(after.meetingTime),
          after.meetingPlace,
          after.buyerCompleted,
          date(event.createdAt),
          after.sellerCompleted,
          date(event.createdAt),
          date(after.expiresAt),
          after.lastCommandId,
          JSON.stringify(event),
          targetStatus,
          before.dealId,
          before.version,
          before.status,
        ],
      );
      // A multi-table UPDATE reports both changed rows; success is any positive count.
      if (sqlAffected(result) === 0) return false;
      await store.flush(before.dealId);
      return true;
    },
  };
  return store;
}

export async function processDealLifecycle(run: Execute = execSql, now = Date.now()) {
  const store = createMysqlDealLifecycleStore(run);
  const pending = sqlRows(
    await run(
      "SELECT id FROM deals WHERE NOT (pending_event <=> NULL) ORDER BY updated_at LIMIT 100",
    ),
  );
  let repaired = 0;
  let expired = 0;
  for (const row of pending) {
    try {
      await store.flush(asText(row.id));
      repaired++;
    } catch {
      logJson("error", "deal_projection_recovery_failed", {
        service: "worker",
        action: "deal.flush",
        aggregateId: asText(row.id),
      });
    }
  }
  const due = sqlRows(
    await run(
      "SELECT * FROM deals WHERE status IN ('accepted', 'meeting') AND expires_at <= ? ORDER BY expires_at LIMIT 100",
      [date(now)],
    ),
  );
  for (const row of due) {
    const deal = record(row);
    const planned = planDealLifecycle({
      deal,
      actorId: "system",
      expectedVersion: deal.version,
      command: "expire",
      now,
    });
    if (!planned.ok) continue;
    const id = newId("dev_");
    try {
      if (
        await store.apply(
          deal,
          { ...planned.data.after, lastCommandId: id },
          {
            id,
            dealId: deal.dealId,
            listingId: deal.listingId,
            wantedId: deal.wantedId ?? null,
            buyerId: deal.buyerId,
            sellerId: deal.sellerId,
            actorId: "system",
            type: "expired",
            fromStatus: deal.status,
            toStatus: "expired",
            reason: null,
            createdAt: now,
            version: deal.version + 1,
          },
          "active",
        )
      )
        expired++;
    } catch {
      logJson("error", "deal_expiry_failed", {
        service: "worker",
        action: "deal.expire",
        aggregateId: deal.dealId,
      });
    }
  }
  return { repaired, expired };
}
