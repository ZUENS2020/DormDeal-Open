import { afterAll, describe, expect, inject, it, vi } from "vitest";

vi.mock("../../cloudfunctions/runtime/mysql.js", () => ({ execSql: vi.fn() }));

import { createMysqlRecommendationStore } from "../../cloudfunctions/runtime/recommendations.js";
import { sqlRows } from "../../cloudfunctions/runtime/sql-result.js";
import { createMysqlTestClient, createSqlExecutor } from "./support/client.js";
import { createMarketplaceFixture, fixtureId } from "./support/fixtures.js";
import { createRaceBarrier } from "./support/race.js";

// DOR-44: repository-level regression for concurrent Favorite idempotency.
// The primitives suite (favorite-concurrency.test.ts) proves the SQL atoms;
// this suite proves createMysqlRecommendationStore reports "changed" from the
// write's own affectedRows, so the domain writes exactly one interaction.

const database = inject("mysqlDatabase");
const pool = createMysqlTestClient(database);
const execute = createSqlExecutor(pool);
const store = createMysqlRecommendationStore(execute);

afterAll(async () => pool.end());

async function favoriteRowCount(profileId: string, listingId: string): Promise<number> {
  return sqlRows(
    await execute("SELECT profile_id FROM favorites WHERE profile_id = ? AND listing_id = ?", [
      profileId,
      listingId,
    ]),
  ).length;
}

async function favoriteInteractionCount(profileId: string, listingId: string): Promise<number> {
  return sqlRows(
    await execute(
      "SELECT id FROM interactions WHERE profile_id = ? AND target_id = ? AND action = 'favorite'",
      [profileId, listingId],
    ),
  ).length;
}

describe("Favorite repository idempotency on real MySQL (DOR-44)", () => {
  it("reports exactly one change for concurrent favorite=true", async () => {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      const barrier = createRaceBarrier(6);
      const favorite = async () => {
        await barrier.arrive();
        return store.setFavorite(fixture.buyerId, fixture.listingId, true, Date.now());
      };

      const changes = await Promise.all(Array.from({ length: 6 }, () => favorite()));
      expect(changes.filter((changed) => changed)).toHaveLength(1);
      expect(changes.filter((changed) => !changed)).toHaveLength(5);
      expect(await favoriteRowCount(fixture.buyerId, fixture.listingId)).toBe(1);
    }
  });

  it("reports exactly one change for concurrent favorite=false", async () => {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      await store.setFavorite(fixture.buyerId, fixture.listingId, true, Date.now());
      const barrier = createRaceBarrier(6);
      const unfavorite = async () => {
        await barrier.arrive();
        return store.setFavorite(fixture.buyerId, fixture.listingId, false, Date.now());
      };

      const changes = await Promise.all(Array.from({ length: 6 }, () => unfavorite()));
      expect(changes.filter((changed) => changed)).toHaveLength(1);
      expect(await favoriteRowCount(fixture.buyerId, fixture.listingId)).toBe(0);
    }
  });

  it("keeps serial idempotent semantics unchanged", async () => {
    const fixture = await createMarketplaceFixture(execute);
    expect(await store.setFavorite(fixture.buyerId, fixture.listingId, true, Date.now())).toBe(true);
    expect(await store.setFavorite(fixture.buyerId, fixture.listingId, true, Date.now())).toBe(
      false,
    );
    expect(await store.setFavorite(fixture.buyerId, fixture.listingId, false, Date.now())).toBe(
      true,
    );
    expect(await store.setFavorite(fixture.buyerId, fixture.listingId, false, Date.now())).toBe(
      false,
    );
    expect(await favoriteRowCount(fixture.buyerId, fixture.listingId)).toBe(0);
  });

  it("interleaved true/false requests converge with consistent change flags", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const sequence: Array<{ favorited: boolean; changed: boolean }> = [
      { favorited: true, changed: true },
      { favorited: true, changed: false },
      { favorited: false, changed: true },
      { favorited: true, changed: true },
      { favorited: false, changed: true },
      { favorited: false, changed: false },
    ];
    for (const step of sequence) {
      expect(await store.setFavorite(fixture.buyerId, fixture.listingId, step.favorited, Date.now())).toBe(
        step.changed,
      );
    }
    expect(await store.isFavorite(fixture.buyerId, fixture.listingId)).toBe(false);
    expect(await favoriteRowCount(fixture.buyerId, fixture.listingId)).toBe(0);
  });

  it("domain-style interaction writes stay consistent under the concurrent favorite race", async () => {
    for (let iteration = 0; iteration < 3; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      const barrier = createRaceBarrier(6);
      const favoriteAndRecord = async () => {
        await barrier.arrive();
        const changed = await store.setFavorite(fixture.buyerId, fixture.listingId, true, Date.now());
        // Mirrors packages/domain setListingFavorite: append an interaction
        // only when the store reports an actual state change.
        if (changed) {
          await execute(
            `INSERT INTO interactions
              (id, profile_id, target_type, target_id, action, metadata, _openid)
             VALUES (?, ?, 'listing', ?, 'favorite', '{}', '')`,
            [fixtureId("interaction"), fixture.buyerId, fixture.listingId],
          );
        }
        return changed;
      };

      const changes = await Promise.all(Array.from({ length: 6 }, () => favoriteAndRecord()));
      expect(changes.filter((changed) => changed)).toHaveLength(1);
      expect(await favoriteInteractionCount(fixture.buyerId, fixture.listingId)).toBe(1);
      expect(await favoriteRowCount(fixture.buyerId, fixture.listingId)).toBe(1);
    }
  });
});
