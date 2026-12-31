import { afterAll, describe, expect, inject, it, vi } from "vitest";

vi.mock("../../cloudfunctions/runtime/mysql.js", () => ({ execSql: vi.fn() }));

import {
  counterOfferCommand,
  createOfferCommand,
  listOffersCommand,
  planAcceptOffer,
  planCreateOffer,
  respondOfferCommand,
  withdrawOfferCommand,
} from "@dormdeal/domain";
import { createMysqlOfferStore, expireDueOffers, SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION } from "../../cloudfunctions/runtime/offers.js";
import { sqlRows } from "../../cloudfunctions/runtime/sql-result.js";
import { createMysqlTestClient, createSqlExecutor } from "./support/client.js";
import { createMarketplaceFixture, fixtureId } from "./support/fixtures.js";
import { createRaceBarrier } from "./support/race.js";

// DOR-34: Offer state machine on real MySQL. These tests run the exact SQL the
// production store runs (single-statement CAS, no multi-statement transactions)
// so the concurrency conclusions transfer to CloudBase $runSQLRaw deployments.

const database = inject("mysqlDatabase");
const pool = createMysqlTestClient(database);
const execute = createSqlExecutor(pool);
const store = createMysqlOfferStore(execute);

const NOW = Date.now();

afterAll(async () => pool.end());

async function insertBuyer(profileId: string, nickname: string): Promise<string> {
  await execute("INSERT INTO profiles (id, status, nickname) VALUES (?, 'active', ?)", [profileId, nickname]);
  return profileId;
}

async function offerStatus(offerId: string): Promise<{ status: string; version: number }> {
  const rows = sqlRows(await execute("SELECT status, version FROM offers WHERE id = ?", [offerId]));
  const row = rows[0] ?? {};
  return {
    status: String((row as { status?: unknown }).status ?? ""),
    version: Number((row as { version?: unknown }).version ?? 0),
  };
}

async function listingState(
  listingId: string,
): Promise<{ status: string; version: number } | null> {
  const listing = await store.getListing(listingId);
  return listing ? { status: listing.status, version: listing.version } : null;
}

async function dealCount(listingId: string): Promise<number> {
  const rows = sqlRows(await execute("SELECT id FROM deals WHERE listing_id = ?", [listingId]));
  return rows.length;
}

function payloadObject(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object") return value as Record<string, unknown>;
  if (typeof value === "string" && value) {
    try {
      return JSON.parse(value) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  return {};
}

async function outboxEvents(aggregateId: string): Promise<{ event_type: string; payload: string }[]> {
  return sqlRows(
    await execute(
      "SELECT event_type, payload FROM outbox_events WHERE aggregate_id = ? ORDER BY created_at, id",
      [aggregateId],
    ),
  ) as { event_type: string; payload: string }[];
}

describe("Offer lifecycle on real MySQL (DOR-34)", () => {
  it("walks create -> counter -> accept and reserves the listing once", async () => {
    const fixture = await createMarketplaceFixture(execute);

    const created = await createOfferCommand({
      store,
      actorId: fixture.buyerId,
      listingId: fixture.listingId,
      amount: "80",
      now: NOW,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const offerId = created.data.offerId;
    expect(created.data).toMatchObject({ status: "proposed", amountFrom: "buyer", mine: true });
    expect(await offerStatus(offerId)).toMatchObject({ status: "proposed", version: 1 });

    const countered = await counterOfferCommand({
      store,
      actorId: fixture.sellerId,
      offerId,
      amount: "95",
      expectedVersion: 1,
      now: NOW,
    });
    expect(countered.ok).toBe(true);
    expect(await offerStatus(offerId)).toMatchObject({ status: "countered", version: 2 });

    // The buyer is the recipient of the seller's number and accepts it.
    const accepted = await respondOfferCommand({
      store,
      actorId: fixture.buyerId,
      request: { offerId, decision: "accept", expectedVersion: 2, expectedListingVersion: 1 },
      now: NOW,
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.data.dealId).toMatch(/^deal_/);

    expect(await offerStatus(offerId)).toMatchObject({ status: "accepted", version: 3 });
    expect(await listingState(fixture.listingId)).toMatchObject({ status: "reserved", version: 2 });
    expect(await dealCount(fixture.listingId)).toBe(1);

    const events = (await outboxEvents(offerId)).map((row) => row.event_type);
    expect(events).toContain("offer.created");
    expect(events).toContain("offer.countered");
    expect(events).toContain("offer.accepted");
    // deal.reserved carries the worker-facing recommendation payload.
    const reserved = sqlRows(
      await execute("SELECT payload FROM outbox_events WHERE event_type = 'deal.reserved' AND aggregate_id = ?", [
        fixture.listingId,
      ]),
    )[0] as { payload?: unknown } | undefined;
    expect(payloadObject(reserved?.payload)).toMatchObject({
      profileId: fixture.buyerId,
      listingId: fixture.listingId,
    });
  });

  it("keeps one winner when two buyers' offers are accepted concurrently", async () => {
    for (let iteration = 0; iteration < 8; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      const otherBuyer = await insertBuyer(fixtureId("buyer"), "Buyer2");

      const first = await createOfferCommand({
        store,
        actorId: fixture.buyerId,
        listingId: fixture.listingId,
        amount: "80",
        now: NOW,
      });
      const second = await createOfferCommand({
        store,
        actorId: otherBuyer,
        listingId: fixture.listingId,
        amount: "70",
        now: NOW,
      });
      expect(first.ok && second.ok).toBe(true);
      if (!first.ok || !second.ok) return;

      const barrier = createRaceBarrier(2);
      const accept = (offerId: string) =>
        respondOfferCommand({
          store,
          actorId: fixture.sellerId,
          request: { offerId, decision: "accept", expectedVersion: 1, expectedListingVersion: 1 },
          now: NOW,
        });
      const race = async (offerId: string) => {
        await barrier.arrive();
        return accept(offerId);
      };

      const results = await Promise.all([race(first.data.offerId), race(second.data.offerId)]);
      const winners = results.filter((r) => r.ok);
      expect(winners).toHaveLength(1);
      const loser = results.find((r) => !r.ok);
      expect(loser?.code).toBe("CONFLICT");

      // Single fact base: one reserve, one deal, winner accepted, loser rejected.
      expect(await listingState(fixture.listingId)).toMatchObject({ status: "reserved" });
      expect(await dealCount(fixture.listingId)).toBe(1);
      const statuses = [await offerStatus(first.data.offerId), await offerStatus(second.data.offerId)];
      expect(statuses.filter((s) => s.status === "accepted")).toHaveLength(1);
      expect(statuses.filter((s) => s.status === "rejected")).toHaveLength(1);
    }
  });

  it.each(["counter", "withdraw"] as const)("accepts safely after a sibling %s races its snapshot", async (race) => {
    const fixture = await createMarketplaceFixture(execute);
    const otherBuyer = await insertBuyer(fixtureId("buyer"), "Sibling buyer");
    const winner = await createOfferCommand({
      store, actorId: fixture.buyerId, listingId: fixture.listingId, amount: "80", now: NOW,
    });
    const sibling = await createOfferCommand({
      store, actorId: otherBuyer, listingId: fixture.listingId, amount: "70", now: NOW,
    });
    if (!winner.ok || !sibling.ok) throw new Error("create failed");
    const plan = planAcceptOffer({
      now: NOW,
      actorId: fixture.sellerId, expectedListingVersion: 1, expectedOfferVersion: 1,
      listing: await store.getListing(fixture.listingId),
      offer: await store.getOffer(winner.data.offerId),
      siblingLiveOffers: await store.listByListing(fixture.listingId),
    });
    if (!plan.ok) throw new Error("plan failed");
    const changed = race === "counter"
      ? await counterOfferCommand({ store, actorId: fixture.sellerId, offerId: sibling.data.offerId, amount: "75", expectedVersion: 1, now: NOW })
      : await withdrawOfferCommand({ store, actorId: otherBuyer, offerId: sibling.data.offerId, expectedVersion: 1, now: NOW });
    expect(changed.ok).toBe(true);
    expect(await store.applyPlan(plan)).toEqual({ ok: true });
    expect(await listingState(fixture.listingId)).toEqual({ status: "reserved", version: 2 });
    expect(await offerStatus(winner.data.offerId)).toEqual({ status: "accepted", version: 2 });
    expect(await dealCount(fixture.listingId)).toBe(1);
    expect(await offerStatus(sibling.data.offerId)).toEqual({
      status: race === "counter" ? "rejected" : "withdrawn", version: race === "counter" ? 3 : 2,
    });
    const rejected = async () => (await outboxEvents(sibling.data.offerId)).filter((event) => event.event_type === "offer.rejected");
    expect(await rejected()).toHaveLength(race === "counter" ? 1 : 0);
    const siblingSteps = plan.steps.filter((step) =>
      (step.op === "reject_live_offer" && step.id === sibling.data.offerId) ||
      (step.op === "outbox" && step.aggregateId === sibling.data.offerId));
    expect(await store.applyPlan({ ok: true, steps: siblingSteps })).toEqual({ ok: true });
    expect(await rejected()).toHaveLength(race === "counter" ? 1 : 0);
  });

  it.each(["+00:00", "+08:00"])("preserves UTC offer TTL with session time_zone %s", async (timeZone) => {
    const connection = await pool.getConnection();
    const sessionExecute = createSqlExecutor(connection);
    const sessionStore = createMysqlOfferStore(sessionExecute);
    try {
      await connection.query("SET time_zone = ?", [timeZone]);
      const fixture = await createMarketplaceFixture(sessionExecute);
      const now = Date.parse("2026-10-30T09:00:00.123Z");
      const created = await createOfferCommand({
        store: sessionStore, actorId: fixture.buyerId, listingId: fixture.listingId,
        amount: "80", now, ttlMs: 60_000,
      });
      if (!created.ok) throw new Error("create failed");
      expect((await sessionStore.getOffer(created.data.offerId))?.expiresAt).toBe(now + 60_000);
      const countered = await counterOfferCommand({
        store: sessionStore, actorId: fixture.sellerId, offerId: created.data.offerId,
        amount: "90", expectedVersion: 1, now: now + 30_000, ttlMs: 120_000,
      });
      expect(countered.ok).toBe(true);
      expect((await sessionStore.getOffer(created.data.offerId))?.expiresAt).toBe(now + 150_000);
      expect((await sessionStore.listExpiredLive(now + 149_999, 1000)).map((offer) => offer.id)).not.toContain(created.data.offerId);
      expect((await expireDueOffers(sessionExecute, now + 150_000, 1000)).map((offer) => offer.id)).toContain(created.data.offerId);
      expect(await offerStatus(created.data.offerId)).toEqual({ status: "expired", version: 3 });
    } finally {
      await connection.query("SET time_zone = '+00:00'");
      connection.release();
    }
  });

  it("rejects a new sibling created after accept planning and before reservation", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const otherBuyer = await insertBuyer(fixtureId("buyer"), "Late buyer");
    const created = await createOfferCommand({
      store, actorId: fixture.buyerId, listingId: fixture.listingId, amount: "80", now: NOW,
    });
    if (!created.ok) throw new Error("create failed");
    const plan = planAcceptOffer({
      now: NOW, actorId: fixture.sellerId, expectedListingVersion: 1, expectedOfferVersion: 1,
      listing: await store.getListing(fixture.listingId),
      offer: await store.getOffer(created.data.offerId), siblingLiveOffers: [],
    });
    if (!plan.ok) throw new Error("plan failed");
    const late = await createOfferCommand({
      store, actorId: otherBuyer, listingId: fixture.listingId, amount: "70", now: NOW,
    });
    if (!late.ok) throw new Error("late create failed");
    expect(await store.applyPlan(plan)).toEqual({ ok: true });
    expect(await offerStatus(late.data.offerId)).toEqual({ status: "rejected", version: 2 });
    expect(await listingState(fixture.listingId)).toEqual({ status: "reserved", version: 2 });
    expect(await dealCount(fixture.listingId)).toBe(1);
  });

  it("rejects applying a stale create plan after its listing was reserved", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const plan = planCreateOffer({
      actorId: fixture.buyerId, listing: await store.getListing(fixture.listingId),
      existingLive: null, amount: "80", now: NOW, ttlMs: 60_000,
    });
    if (!plan.ok) throw new Error("create plan failed");
    await execute("UPDATE listings SET status = 'reserved', version = version + 1 WHERE id = ?", [fixture.listingId]);
    expect(await store.applyPlan(plan)).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(await store.listByListing(fixture.listingId)).toEqual([]);
    const inserted = plan.steps.find((step) => step.op === "insert_offer");
    if (!inserted) throw new Error("insert missing");
    expect(await outboxEvents(inserted.id)).toEqual([]);
  });

  it.each(["READ COMMITTED", "REPEATABLE READ"] as const)("never leaves a live new offer when create races acceptance at %s", async (isolation) => {
    const creatorConnection = await pool.getConnection();
    const acceptorConnection = await pool.getConnection();
    try {
      await creatorConnection.query(`SET SESSION TRANSACTION ISOLATION LEVEL ${isolation}`);
      await acceptorConnection.query(`SET SESSION TRANSACTION ISOLATION LEVEL ${isolation}`);
      const creatorStore = createMysqlOfferStore(createSqlExecutor(creatorConnection));
      const acceptorStore = createMysqlOfferStore(createSqlExecutor(acceptorConnection));
      for (let iteration = 0; iteration < 8; iteration += 1) {
        const fixture = await createMarketplaceFixture(execute);
        const otherBuyer = await insertBuyer(fixtureId("buyer"), "Racing buyer");
        const winner = await createOfferCommand({
          store, actorId: fixture.buyerId, listingId: fixture.listingId, amount: "80", now: NOW,
        });
        if (!winner.ok) throw new Error("winner create failed");
        const barrier = createRaceBarrier(2);
        const results = await Promise.all([
          (async () => {
            await barrier.arrive();
            return createOfferCommand({
              store: creatorStore, actorId: otherBuyer, listingId: fixture.listingId, amount: "70", now: NOW,
            });
          })(),
          (async () => {
            await barrier.arrive();
            return respondOfferCommand({
              store: acceptorStore, actorId: fixture.sellerId, now: NOW,
              request: { offerId: winner.data.offerId, decision: "accept", expectedVersion: 1, expectedListingVersion: 1 },
            });
          })(),
        ]);
        expect(results[1]?.ok).toBe(true);
        expect(await listingState(fixture.listingId)).toEqual({ status: "reserved", version: 2 });
        expect(await dealCount(fixture.listingId)).toBe(1);
        const live = sqlRows(await execute(
          "SELECT id FROM offers WHERE listing_id = ? AND status IN ('proposed', 'countered')",
          [fixture.listingId],
        ));
        expect(live).toEqual([]);
        if (results[0]?.ok) expect(await offerStatus(results[0].data.offerId)).toMatchObject({ status: "rejected" });
      }
    } finally {
      await creatorConnection.query("SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await acceptorConnection.query("SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      creatorConnection.release();
      acceptorConnection.release();
    }
  });

  it("rejects a repeated accept on an already-accepted offer without a second deal", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const created = await createOfferCommand({
      store,
      actorId: fixture.buyerId,
      listingId: fixture.listingId,
      amount: "80",
      now: NOW,
    });
    if (!created.ok) throw new Error("create failed");
    const offerId = created.data.offerId;

    const acceptInput = {
      store,
      actorId: fixture.sellerId,
      request: { offerId, decision: "accept" as const, expectedVersion: 1, expectedListingVersion: 1 },
      now: NOW,
    };
    expect((await respondOfferCommand(acceptInput)).ok).toBe(true);
    const repeat = await respondOfferCommand(acceptInput);
    expect(repeat.ok).toBe(false);
    if (!repeat.ok) expect(repeat.code).toBe("INVALID_STATE");
    expect(await dealCount(fixture.listingId)).toBe(1);
    expect((await outboxEvents(offerId)).filter((e) => e.event_type === "offer.accepted")).toHaveLength(1);
  });

  it.each(["READ COMMITTED", "REPEATABLE READ"] as const)("allows exactly one live offer per (listing, buyer) under concurrent creates at %s", async (isolation) => {
    const firstConnection = await pool.getConnection();
    const secondConnection = await pool.getConnection();
    try {
      await firstConnection.query(`SET SESSION TRANSACTION ISOLATION LEVEL ${isolation}`);
      await secondConnection.query(`SET SESSION TRANSACTION ISOLATION LEVEL ${isolation}`);
      const firstStore = createMysqlOfferStore(createSqlExecutor(firstConnection));
      const secondStore = createMysqlOfferStore(createSqlExecutor(secondConnection));
      for (let iteration = 0; iteration < 5; iteration += 1) {
        const fixture = await createMarketplaceFixture(execute);
        const barrier = createRaceBarrier(2);
        const create = async (amount: string, sessionStore = firstStore) => {
          await barrier.arrive();
          return createOfferCommand({
            store: sessionStore,
            actorId: fixture.buyerId,
            listingId: fixture.listingId,
            amount,
            now: NOW,
          });
        };
        const results = await Promise.all([create("80"), create("82", secondStore)]);
        expect(results.filter((r) => r.ok)).toHaveLength(1);
        expect(results.find((r) => !r.ok)?.code).toBe("CONFLICT");

        const live = sqlRows(
          await execute(
            "SELECT id FROM offers WHERE listing_id = ? AND buyer_id = ? AND status IN ('proposed', 'countered')",
            [fixture.listingId, fixture.buyerId],
          ),
        );
        expect(live).toHaveLength(1);
      }
    } finally {
      await firstConnection.query("SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      await secondConnection.query("SET SESSION TRANSACTION ISOLATION LEVEL REPEATABLE READ");
      firstConnection.release();
      secondConnection.release();
    }
  });

  it("returns CONFLICT without mutation on stale counter versions", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const created = await createOfferCommand({
      store,
      actorId: fixture.buyerId,
      listingId: fixture.listingId,
      amount: "80",
      now: NOW,
    });
    if (!created.ok) throw new Error("create failed");

    const result = await counterOfferCommand({
      store,
      actorId: fixture.sellerId,
      offerId: created.data.offerId,
      amount: "95",
      expectedVersion: 42,
      now: NOW,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("CONFLICT");
    expect(await offerStatus(created.data.offerId)).toMatchObject({ status: "proposed", version: 1 });
    expect(await listingState(fixture.listingId)).toMatchObject({ status: "active", version: 1 });
  });

  it("compensates the listing reserve when the offer CAS loses after reserve", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const created = await createOfferCommand({
      store,
      actorId: fixture.buyerId,
      listingId: fixture.listingId,
      amount: "80",
      now: NOW,
    });
    if (!created.ok) throw new Error("create failed");
    const offerId = created.data.offerId;

    // Freeze a stale offer snapshot, then bump the row behind the plan's back.
    const staleOffer = await store.getOffer(offerId);
    const listing = await store.getListing(fixture.listingId);
    await execute("UPDATE offers SET version = 5, status = 'countered' WHERE id = ?", [offerId]);

    const plan = planAcceptOffer({
      now: NOW,
      actorId: fixture.sellerId,
      expectedListingVersion: listing?.version ?? 1,
      expectedOfferVersion: staleOffer?.version ?? 1,
      listing,
      offer: staleOffer,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;

    const applied = await store.applyPlan(plan);
    expect(applied.ok).toBe(false);
    if (!applied.ok) expect(applied.code).toBe("CONFLICT");

    // The reserve executed first is rolled back: active again, version walked twice.
    const after = await listingState(fixture.listingId);
    expect(after).toMatchObject({ status: "active" });
    expect(after?.version).toBe(3);
    expect(await offerStatus(offerId)).toMatchObject({ status: "countered", version: 5 });
    expect(await dealCount(fixture.listingId)).toBe(0);
  });

  it("rejects a resumed accept after recovery has released its reservation", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const created = await createOfferCommand({
      store, actorId: fixture.buyerId, listingId: fixture.listingId, amount: "80", now: NOW,
    });
    if (!created.ok) throw new Error("create failed");
    const interruptedStore = createMysqlOfferStore(async (sql, params = []) => {
      const result = await execute(sql, params);
      if (sql.startsWith("UPDATE listings SET") && params[0] === "reserved") {
        await execute(SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION, [fixture.listingId, 2]);
      }
      return result;
    });
    const accepted = await respondOfferCommand({
      store: interruptedStore, actorId: fixture.sellerId,
      request: { offerId: created.data.offerId, decision: "accept", expectedVersion: 1, expectedListingVersion: 1 },
      now: NOW,
    });
    expect(accepted).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(await listingState(fixture.listingId)).toEqual({ status: "active", version: 3 });
    expect(await offerStatus(created.data.offerId)).toEqual({ status: "proposed", version: 1 });
    expect(await dealCount(fixture.listingId)).toBe(0);
  });

  it("never releases a pending dual-confirm chat reservation", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const contextId = fixtureId("ctx");
    await execute(
      "INSERT INTO im_contexts (id, conversation_key, listing_id, buyer_id, seller_id, status, buyer_confirmed_at, seller_confirmed_at) VALUES (?, ?, ?, ?, ?, 'open', ?, ?)",
      [contextId, contextId, fixture.listingId, fixture.buyerId, fixture.sellerId, "2026-10-30 09:00:00.000", "2026-10-30 09:00:00.000"],
    );
    await execute("UPDATE listings SET status = 'reserved', version = 2 WHERE id = ?", [fixture.listingId]);
    await execute(SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION, [fixture.listingId, 2]);
    expect(await listingState(fixture.listingId)).toEqual({ status: "reserved", version: 2 });
    expect(await dealCount(fixture.listingId)).toBe(0);
  });

  it("serializes recovery against the guarded winner update without active accepted deals", async () => {
    for (let iteration = 0; iteration < 8; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      const created = await createOfferCommand({
        store, actorId: fixture.buyerId, listingId: fixture.listingId, amount: "80", now: NOW,
      });
      if (!created.ok) throw new Error("create failed");
      let raced = false;
      const racingStore = createMysqlOfferStore(async (sql, params = []) => {
        if (!raced && sql.startsWith("UPDATE offers o JOIN listings")) {
          raced = true;
          const [accepted] = await Promise.all([
            execute(sql, params),
            // Recovery is best-effort; a deadlock victim retries on the next sweep.
            execute(SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION, [fixture.listingId, 2]).catch((error: unknown) => {
              if ((error as { code?: string }).code !== "ER_LOCK_DEADLOCK") throw error;
            }),
          ]);
          return accepted;
        }
        return execute(sql, params);
      });
      const result = await respondOfferCommand({
        store: racingStore, actorId: fixture.sellerId,
        request: { offerId: created.data.offerId, decision: "accept", expectedVersion: 1, expectedListingVersion: 1 },
        now: NOW,
      });
      expect(raced).toBe(true);
      if (result.ok) {
        expect(await listingState(fixture.listingId)).toEqual({ status: "reserved", version: 2 });
        expect(await offerStatus(created.data.offerId)).toEqual({ status: "accepted", version: 2 });
        expect(await dealCount(fixture.listingId)).toBe(1);
      } else {
        expect(result.code).toBe("CONFLICT");
        expect(await listingState(fixture.listingId)).toEqual({ status: "active", version: 3 });
        expect(await offerStatus(created.data.offerId)).toEqual({ status: "proposed", version: 1 });
        expect(await dealCount(fixture.listingId)).toBe(0);
      }
    }
  });

  it("expires overdue live offers exactly once via the worker sweep", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const created = await createOfferCommand({
      store,
      actorId: fixture.buyerId,
      listingId: fixture.listingId,
      amount: "80",
      now: NOW,
      ttlMs: -1_000,
    });
    if (!created.ok) throw new Error("create failed");
    const offerId = created.data.offerId;

    const firstPass = await expireDueOffers(execute, NOW + 60_000, 100);
    expect(firstPass.map((row) => row.id)).toContain(offerId);
    expect(await offerStatus(offerId)).toMatchObject({ status: "expired", version: 2 });

    const secondPass = await expireDueOffers(execute, NOW + 60_000, 100);
    expect(secondPass.map((row) => row.id)).not.toContain(offerId);
    expect((await outboxEvents(offerId)).filter((e) => e.event_type === "offer.expired")).toHaveLength(1);
  });

  it("withdraws live offers and rejects terminal ones", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const created = await createOfferCommand({
      store,
      actorId: fixture.buyerId,
      listingId: fixture.listingId,
      amount: "80",
      now: NOW,
    });
    if (!created.ok) throw new Error("create failed");

    const withdrawn = await withdrawOfferCommand({
      store,
      actorId: fixture.buyerId,
      offerId: created.data.offerId,
      expectedVersion: 1,
      now: NOW,
    });
    expect(withdrawn.ok).toBe(true);
    expect(await offerStatus(created.data.offerId)).toMatchObject({ status: "withdrawn", version: 2 });

    const again = await withdrawOfferCommand({
      store,
      actorId: fixture.buyerId,
      offerId: created.data.offerId,
      expectedVersion: 2,
      now: NOW,
    });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe("INVALID_STATE");
  });

  it("scopes offer.list to seller-all / buyer-own", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const otherBuyer = await insertBuyer(fixtureId("buyer"), "Buyer3");
    await createOfferCommand({ store, actorId: fixture.buyerId, listingId: fixture.listingId, amount: "80", now: NOW });
    await createOfferCommand({ store, actorId: otherBuyer, listingId: fixture.listingId, amount: "70", now: NOW });

    const asSeller = await listOffersCommand({ store, actorId: fixture.sellerId, listingId: fixture.listingId });
    expect(asSeller.ok && asSeller.data).toHaveLength(2);
    const asBuyer = await listOffersCommand({ store, actorId: otherBuyer, listingId: fixture.listingId });
    expect(asBuyer.ok && asBuyer.data).toHaveLength(1);
    expect(asBuyer.ok && asBuyer.data[0].buyerId).toBe(otherBuyer);
    const asOutsider = await listOffersCommand({
      store,
      actorId: await insertBuyer(fixtureId("buyer"), "Outsider"),
      listingId: fixture.listingId,
    });
    expect(asOutsider).toEqual({ ok: true, data: [] });
  });
});
