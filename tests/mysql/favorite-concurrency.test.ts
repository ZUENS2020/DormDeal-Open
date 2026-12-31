import { afterAll, describe, expect, inject, it } from "vitest";

import { sqlAffected, sqlField, sqlRows } from "../../cloudfunctions/runtime/sql-result.js";
import { createMysqlTestClient, createSqlExecutor } from "./support/client.js";
import { createMarketplaceFixture, fixtureId } from "./support/fixtures.js";
import { createRaceBarrier } from "./support/race.js";

const database = inject("mysqlDatabase");
const pool = createMysqlTestClient(database);
const execute = createSqlExecutor(pool);

afterAll(async () => pool.end());

describe("Favorite and interaction primitives on real MySQL", () => {
  it("reports one changed row for concurrent idempotent favorite inserts", async () => {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      const barrier = createRaceBarrier(6);
      const insert = async () => {
        await barrier.arrive();
        return execute(
          "INSERT IGNORE INTO favorites (profile_id, listing_id, _openid) VALUES (?, ?, '')",
          [fixture.buyerId, fixture.listingId],
        );
      };

      const results = await Promise.all(Array.from({ length: 6 }, () => insert()));
      expect(results.reduce((total, result) => total + sqlAffected(result), 0)).toBe(1);
      const rows = sqlRows(
        await execute("SELECT * FROM favorites WHERE profile_id = ? AND listing_id = ?", [
          fixture.buyerId,
          fixture.listingId,
        ]),
      );
      expect(rows).toHaveLength(1);
    }
  });

  it("reports at most one changed row for concurrent deletes", async () => {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      await execute("INSERT INTO favorites (profile_id, listing_id, _openid) VALUES (?, ?, '')", [
        fixture.buyerId,
        fixture.listingId,
      ]);
      const barrier = createRaceBarrier(6);
      const remove = async () => {
        await barrier.arrive();
        return execute("DELETE FROM favorites WHERE profile_id = ? AND listing_id = ?", [
          fixture.buyerId,
          fixture.listingId,
        ]);
      };

      const results = await Promise.all(Array.from({ length: 6 }, () => remove()));
      expect(results.reduce((total, result) => total + sqlAffected(result), 0)).toBe(1);
    }
  });

  it("round-trips interaction JSON and keeps the profile/target indexes", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const interactionId = fixtureId("interaction");
    const metadata = { source: "dor43", position: 2, nested: { stable: true } };
    await execute(
      `INSERT INTO interactions
        (id, profile_id, target_type, target_id, action, metadata, _openid)
       VALUES (?, ?, 'listing', ?, 'favorite', ?, '')`,
      [interactionId, fixture.buyerId, fixture.listingId, JSON.stringify(metadata)],
    );

    const rows = sqlRows(await execute("SELECT * FROM interactions WHERE id = ?", [interactionId]));
    expect(sqlField(rows[0]!, "metadata")).toEqual(metadata);

    const indexes = sqlRows(
      await execute(
        `SELECT DISTINCT index_name
           FROM information_schema.statistics
          WHERE table_schema = ? AND table_name = 'interactions'`,
        [database],
      ),
    ).map((row) => sqlField(row, "index_name"));
    expect(indexes).toEqual(
      expect.arrayContaining(["idx_interactions_profile_time", "idx_interactions_target"]),
    );
  });
});

// DOR-44 repository-level regression lives in favorite-repository-concurrency.test.ts;
// it drives createMysqlRecommendationStore over these sqlAffected semantics.
