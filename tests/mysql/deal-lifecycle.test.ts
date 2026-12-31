import { afterAll, describe, expect, inject, it, vi } from "vitest";
vi.mock("../../cloudfunctions/runtime/mysql.js", () => ({ execSql: vi.fn() }));
import {
  createMysqlDealLifecycleStore,
  processDealLifecycle,
} from "../../cloudfunctions/runtime/deal-lifecycle.js";
import { resolveDealCase, listDealCases } from "../../cloudfunctions/runtime/deal-cases.js";
import { createMysqlOfferStore } from "../../cloudfunctions/runtime/offers.js";
import {
  executeDealCommand,
  createOfferCommand,
  respondOfferCommand,
  type LifecycleDeal,
} from "@dormdeal/domain";
import type { DealCommandInput as Command } from "@dormdeal/contracts";
import { createMysqlTestClient, createSqlExecutor } from "./support/client.js";
import { createMarketplaceFixture } from "./support/fixtures.js";
import { createRaceBarrier } from "./support/race.js";
import { sqlRows } from "../../cloudfunctions/runtime/sql-result.js";
const pool = createMysqlTestClient(inject("mysqlDatabase"));
const run = createSqlExecutor(pool);
const store = createMysqlDealLifecycleStore(run);
const now = Date.now();
let sequence = 0;
afterAll(async () => pool.end());
async function reserved() {
  const fixture = await createMarketplaceFixture(run);
  const offers = createMysqlOfferStore(run);
  const created = await createOfferCommand({
    store: offers,
    actorId: fixture.buyerId,
    listingId: fixture.listingId,
    amount: "25",
    now,
  });
  if (!created.ok) throw new Error(created.code);
  const accepted = await respondOfferCommand({
    store: offers,
    actorId: fixture.sellerId,
    request: {
      offerId: created.data.offerId,
      decision: "accept",
      expectedVersion: 1,
      expectedListingVersion: 1,
    },
    now,
  });
  if (!accepted.ok || !accepted.data.dealId) throw new Error("accept_failed");
  const deal = await store.get(accepted.data.dealId);
  if (!deal) throw new Error("missing_deal");
  return { ...fixture, deal };
}
async function command(
  deal: LifecycleDeal,
  actorId: string,
  type: Command["command"],
  useStore = store,
) {
  const key = `test-${++sequence}`;
  return executeDealCommand({
    store: useStore,
    deal,
    actorId,
    commandId: key,
    eventId: `dev_${String(sequence).padStart(26, "0")}`,
    now,
    request: {
      command: type,
      expectedVersion: deal.version,
      meetingTime: new Date(now + 3600000).toISOString(),
      meetingPlace: "图书馆门口",
      reason: "双方协商确认本次面交状态",
    },
  });
}
async function current(id: string) {
  const d = await store.get(id);
  if (!d) throw new Error("missing_deal");
  return d;
}
async function status(id: string) {
  return sqlRows(await run("SELECT status FROM listings WHERE id = ?", [id]))[0]?.status;
}

describe("Deal lifecycle on real MySQL", () => {
  it("walks accepted → meeting → two confirmations → completed with one journal per version", async () => {
    const f = await reserved();
    expect(await command(f.deal, f.buyerId, "schedule")).toMatchObject({
      ok: true,
      data: { status: "meeting" },
    });
    expect(await command(await current(f.deal.dealId), f.buyerId, "complete")).toMatchObject({
      data: { buyerCompleted: true, sellerCompleted: false },
    });
    expect(await command(await current(f.deal.dealId), f.sellerId, "complete")).toMatchObject({
      data: { status: "completed" },
    });
    expect(await status(f.listingId)).toBe("sold");
    const events = await store.timeline(f.deal.dealId);
    expect(events.filter((e) => e.type === "completed")).toHaveLength(1);
    await store.flush(f.deal.dealId);
    expect(await store.timeline(f.deal.dealId)).toHaveLength(events.length);
    expect(await command(await current(f.deal.dealId), f.buyerId, "cancel")).toMatchObject({
      code: "INVALID_STATE",
    });
  });
  it("serializes competing complete/cancel and leaves a consistent listing", async () => {
    const f = await reserved();
    await command(f.deal, f.buyerId, "schedule");
    await command(await current(f.deal.dealId), f.buyerId, "complete");
    const snapshot = await current(f.deal.dealId);
    const barrier = createRaceBarrier(2);
    const race = async (type: "complete" | "cancel") => {
      await barrier.arrive();
      return command(snapshot, f.sellerId, type);
    };
    const results = await Promise.all([race("complete"), race("cancel")]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    const after = await current(f.deal.dealId);
    expect(await status(f.listingId)).toBe(after.status === "completed" ? "sold" : "active");
  });
  it("preserves a committed primary write when timeline insert fails and repairs it idempotently", async () => {
    const f = await reserved();
    let fail = true;
    const interrupted = createMysqlDealLifecycleStore(async (sql, params) => {
      if (fail && sql.startsWith("INSERT IGNORE INTO deal_events")) {
        fail = false;
        throw new Error("injected_projection_failure");
      }
      return run(sql, params);
    });
    await expect(command(f.deal, f.buyerId, "cancel", interrupted)).rejects.toThrow(
      "injected_projection_failure",
    );
    expect((await current(f.deal.dealId)).status).toBe("cancelled");
    expect(await status(f.listingId)).toBe("active");
    const repaired = await processDealLifecycle(run, now);
    expect(repaired.repaired).toBeGreaterThanOrEqual(1);
    await processDealLifecycle(run, now);
    expect(
      (await store.timeline(f.deal.dealId)).filter((e) => e.type === "cancelled"),
    ).toHaveLength(1);
  });
  it("freezes disputes, enforces school scope and role, and audits resolution", async () => {
    const f = await reserved();
    await command(f.deal, f.buyerId, "dispute");
    const d = await current(f.deal.dealId);
    expect((await listDealCases(f.schoolId, run)).items.map((i) => i.dealId)).toContain(d.dealId);
    await run("UPDATE deals SET expires_at = '2000-01-01 00:00:00' WHERE id = ?", [d.dealId]);
    await processDealLifecycle(run, now);
    expect((await current(d.dealId)).status).toBe("disputed");
    const ctx = {
      actorId: "admin-test",
      role: "school_admin" as const,
      schoolId: "other-school",
      reason: "核实双方证据后结束本次争议",
      requestId: "resolve-test",
    };
    expect(await resolveDealCase(d.dealId, "cancel", d.version, ctx, run)).toMatchObject({
      code: "FORBIDDEN",
    });
    expect(
      await resolveDealCase(
        d.dealId,
        "cancel",
        d.version,
        { ...ctx, role: "reviewer", schoolId: f.schoolId },
        run,
      ),
    ).toMatchObject({ code: "FORBIDDEN" });
    expect(
      await resolveDealCase(d.dealId, "cancel", d.version, { ...ctx, schoolId: f.schoolId }, run),
    ).toEqual({ ok: true });
    expect(await status(f.listingId)).toBe("active");
    expect(
      sqlRows(
        await run(
          "SELECT id FROM audit_logs WHERE target_id = ? AND action = 'deal.dispute_resolved'",
          [d.dealId],
        ),
      ),
    ).toHaveLength(1);
  });
  it("expires a due live deal once and releases its reservation", async () => {
    const f = await reserved();
    await run("UPDATE deals SET expires_at = '2000-01-01 00:00:00' WHERE id = ?", [f.deal.dealId]);
    await processDealLifecycle(run, now);
    await processDealLifecycle(run, now);
    expect((await current(f.deal.dealId)).status).toBe("expired");
    expect(await status(f.listingId)).toBe("active");
    expect((await store.timeline(f.deal.dealId)).filter((e) => e.type === "expired")).toHaveLength(
      1,
    );
  });
  it("completes a Wanted-backed deal and scopes context lookup to participants", async () => {
    const f = await createMarketplaceFixture(run);
    const wantedId = "wnt_01ARZ3NDEKTSV4RRFFQ69G5FAV";
    const dealId = "deal_01ARZ3NDEKTSV4RRFFQ69G5FAV";
    const contextId = "imc_01ARZ3NDEKTSV4RRFFQ69G5FAV";
    await run(
      "INSERT INTO wanted_requests (id,buyer_id,school_id,campus_id,category_id,title,raw_text,status) VALUES (?,?,?,?,?,'测试需求','测试需求','reserved')",
      [wantedId, f.buyerId, f.schoolId, f.campusId, f.categoryId],
    );
    await run(
      "INSERT INTO deals (id,wanted_id,buyer_id,seller_id,agreed_price,status,expires_at) VALUES (?,?,?,?,15.5,'accepted',TIMESTAMPADD(DAY,1,UTC_TIMESTAMP(3)))",
      [dealId, wantedId, f.buyerId, f.sellerId],
    );
    await run(
      "INSERT INTO im_contexts (id,conversation_key,wanted_id,buyer_id,seller_id,status,deal_id) VALUES (?,?,?,?,?,'open',?)",
      [
        contextId,
        `wanted:${wantedId}:seller:${f.sellerId}`,
        wantedId,
        f.buyerId,
        f.sellerId,
        dealId,
      ],
    );
    expect(await store.forContext(contextId, "outsider")).toBeNull();
    expect(await store.forContext(contextId, f.buyerId)).toMatchObject({ dealId, wantedId });
    await command(await current(dealId), f.buyerId, "schedule");
    await command(await current(dealId), f.buyerId, "complete");
    await command(await current(dealId), f.sellerId, "complete");
    expect((await current(dealId)).status).toBe("completed");
    expect(
      sqlRows(await run("SELECT status FROM wanted_requests WHERE id = ?", [wantedId]))[0]?.status,
    ).toBe("fulfilled");
    expect(await store.forContext(contextId, f.sellerId)).toMatchObject({
      dealId,
      status: "completed",
    });
  });
  it("recovers legacy context cleanup after a committed cancellation is interrupted", async () => {
    const f = await reserved();
    const contextId = "imc_01ARZ3NDEKTSV4RRFFQ69G5FAW";
    await run(
      "INSERT INTO im_contexts (id,conversation_key,listing_id,buyer_id,seller_id,status,deal_id,buyer_confirmed_at,seller_confirmed_at) VALUES (?,?,?,?,?,'open',?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))",
      [
        contextId,
        `listing:${f.listingId}:buyer:${f.buyerId}`,
        f.listingId,
        f.buyerId,
        f.sellerId,
        f.deal.dealId,
      ],
    );
    let fail = true;
    const interrupted = createMysqlDealLifecycleStore(async (sql, params) => {
      if (fail && sql.startsWith("UPDATE im_contexts")) {
        fail = false;
        throw new Error("injected_context_cleanup_failure");
      }
      return run(sql, params);
    });
    await expect(command(f.deal, f.buyerId, "cancel", interrupted)).rejects.toThrow(
      "injected_context_cleanup_failure",
    );
    expect((await current(f.deal.dealId)).status).toBe("cancelled");
    expect(await status(f.listingId)).toBe("active");
    await store.flush(f.deal.dealId);
    await store.flush(f.deal.dealId);
    expect(
      sqlRows(
        await run(
          "SELECT deal_id,buyer_confirmed_at,seller_confirmed_at FROM im_contexts WHERE id = ?",
          [contextId],
        ),
      )[0],
    ).toMatchObject({ deal_id: "", buyer_confirmed_at: null, seller_confirmed_at: null });
    expect(
      (await store.timeline(f.deal.dealId)).filter((e) => e.type === "cancelled"),
    ).toHaveLength(1);
  });
});
