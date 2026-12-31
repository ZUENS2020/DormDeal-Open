import { afterAll, describe, expect, inject, it, vi } from "vitest";

vi.mock("../../cloudfunctions/runtime/mysql.js", () => ({ execSql: vi.fn() }));

import { confirmLock, type DealLockRecord } from "@dormdeal/domain";
import { createMysqlImDealStore } from "../../cloudfunctions/runtime/im-deal.js";
import { createMysqlListingStore } from "../../cloudfunctions/runtime/listings.js";
import { sqlField, sqlRows } from "../../cloudfunctions/runtime/sql-result.js";
import { createMysqlTestClient, createSqlExecutor } from "./support/client.js";
import { createImContextFixture, createMarketplaceFixture, fixtureId } from "./support/fixtures.js";
import { createRaceBarrier } from "./support/race.js";

const pool = createMysqlTestClient(inject("mysqlDatabase"));
const execute = createSqlExecutor(pool);
const store = createMysqlImDealStore(execute);
const listings = createMysqlListingStore(execute);

afterAll(async () => pool.end());

function dealRecord(
  fixture: Awaited<ReturnType<typeof createMarketplaceFixture>>,
  dealId = fixtureId("deal"),
): DealLockRecord {
  return {
    dealId,
    listingId: fixture.listingId,
    wantedId: null,
    buyerId: fixture.buyerId,
    sellerId: fixture.sellerId,
    acceptedOfferId: null,
    agreedPrice: "123.45",
    status: "accepted",
    version: 1,
  };
}

describe("Deal concurrency on real MySQL", () => {
  it("allows exactly one CAS update from the same version", async () => {
    const fixture = await createMarketplaceFixture(execute);

    for (let iteration = 0; iteration < 8; iteration += 1) {
      const deal = dealRecord(fixture);
      await store.insertDeal(deal);
      const barrier = createRaceBarrier(2);
      const update = async () => {
        await barrier.arrive();
        return store.saveDeal({ ...deal, status: "cancelled", version: 2 });
      };

      const results = await Promise.all([update(), update()]);
      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await store.getDeal(deal.dealId)).toMatchObject({ status: "cancelled", version: 2 });
    }
  });

  it("attaches one durable deal when two candidates race", async () => {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      const contextId = await createImContextFixture(execute, fixture);
      const first = dealRecord(fixture);
      const second = dealRecord(fixture);
      await Promise.all([store.insertDeal(first), store.insertDeal(second)]);
      const barrier = createRaceBarrier(2);
      const attach = async (dealId: string) => {
        await barrier.arrive();
        return store.attachDeal({ contextId, dealId, updatedAt: Date.now() });
      };

      const results = await Promise.all([attach(first.dealId), attach(second.dealId)]);
      expect(results.filter(Boolean)).toHaveLength(1);
      const stored = await store.get(contextId);
      expect([first.dealId, second.dealId]).toContain(stored?.dealId);
      const rows = sqlRows(
        await execute("SELECT deal_id FROM im_contexts WHERE id = ?", [contextId]),
      );
      expect(sqlField(rows[0]!, "deal_id")).toBe(stored?.dealId);
    }
  });

  it("creates one accepted deal and one reserved fact when both sides confirm concurrently", async () => {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      const contextId = await createImContextFixture(execute, fixture);
      const barrier = createRaceBarrier(2);
      const confirm = async (actorId: string) => {
        await barrier.arrive();
        return confirmLock(store, listings, {
          actorId,
          contextId,
          now: Date.now(),
          requestId: fixtureId("request"),
        });
      };

      const results = await Promise.all([confirm(fixture.buyerId), confirm(fixture.sellerId)]);
      expect(results.every((result) => result.ok)).toBe(true);

      const context = await store.get(contextId);
      expect(context?.dealId).toBeTruthy();
      const dealId = context?.dealId as string;
      expect(await listings.get(fixture.listingId)).toMatchObject({ status: "reserved" });

      const acceptedDeals = sqlRows(
        await execute("SELECT id FROM deals WHERE listing_id = ? AND status = 'accepted'", [
          fixture.listingId,
        ]),
      );
      const reservedEvents = sqlRows(
        await execute("SELECT id FROM deal_events WHERE deal_id = ? AND event_type = 'reserved'", [
          dealId,
        ]),
      );
      const reservedOutbox = sqlRows(
        await execute(
          "SELECT id FROM outbox_events WHERE aggregate_type = 'listing' AND aggregate_id = ? AND event_type = 'deal.reserved'",
          [fixture.listingId],
        ),
      );
      expect(acceptedDeals).toHaveLength(1);
      expect(sqlField(acceptedDeals[0]!, "id")).toBe(dealId);
      expect(reservedEvents).toHaveLength(1);
      expect(reservedOutbox).toHaveLength(1);
    }
  });

  it("does not let a stale cancellation clear a newer deal association", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const contextId = await createImContextFixture(execute, fixture);
    const oldDeal = dealRecord(fixture);
    const newDeal = dealRecord(fixture);
    await Promise.all([store.insertDeal(oldDeal), store.insertDeal(newDeal)]);
    await store.attachDeal({ contextId, dealId: newDeal.dealId, updatedAt: Date.now() });

    const cleared = await store.clearDealState({
      contextId,
      expectedDealId: oldDeal.dealId,
      updatedAt: Date.now(),
    });

    expect(cleared).toBeNull();
    expect(await store.get(contextId)).toMatchObject({ dealId: newDeal.dealId });
  });
});
