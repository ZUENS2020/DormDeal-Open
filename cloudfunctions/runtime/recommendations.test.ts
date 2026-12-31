import { describe, expect, it, vi } from "vitest";

vi.mock("./mysql.js", () => ({ execSql: vi.fn() }));

import {
  favoriteFromRow,
  historyFromRow,
  interactionFromRow,
  packedVector,
  profileFromRow,
} from "./recommendation-mappers.js";
import { RECOMMENDATION_SQL } from "./recommendation-queries.js";
import { createMysqlRecommendationStore } from "./recommendations.js";

describe("recommendation SQL mapping", () => {
  it("maps CloudBase rows, packed vectors, decimal strings, and dates", () => {
    const vector = [0.6, 0.8];
    const profile = profileFromRow({
      profile_id: "usr_a",
      model: "rec-test",
      dimension: "2",
      demand_short_embedding: packedVector(vector),
      demand_long_embedding: null,
      negative_embedding: null,
      supply_embedding: packedVector(vector),
      demand_price_p25: "20.50",
      demand_price_median: "30.00",
      demand_price_p75: "40.00",
      supply_price_p25: null,
      supply_price_median: null,
      supply_price_p75: null,
      short_source_count: "3",
      long_source_count: 0,
      negative_source_count: 0,
      supply_source_count: "1",
      weights_version: "rec-weights-v1",
      algorithm_version: "rec-v1",
      last_interaction_at: null,
      computed_at: "2026-09-22 12:00:00.000",
    });
    expect(profile).toMatchObject({
      profileId: "usr_a",
      model: "rec-test",
      dimension: 2,
      demandPriceP25: 20.5,
      demandPriceMedian: 30,
      shortSourceCount: 3,
      supplySourceCount: 1,
      lastInteractionAt: null,
    });
    expect(profile.demandShortEmbedding?.[0]).toBeCloseTo(vector[0], 3);
    expect(profile.supplyEmbedding?.[1]).toBeCloseTo(vector[1], 3);
    expect(profile.computedAt).toBe(Date.parse("2026-09-22 12:00:00.000"));

    expect(
      interactionFromRow({
        id: "int_a",
        profile_id: "usr_a",
        target_type: "listing",
        target_id: "lst_a",
        action: "search_click",
        metadata: '{"source":"search"}',
        created_at: new Date("2026-09-22T12:00:00.000Z"),
      }),
    ).toMatchObject({
      profileId: "usr_a",
      action: "search_click",
      metadata: { source: "search" },
      createdAt: Date.parse("2026-09-22T12:00:00.000Z"),
    });
    expect(favoriteFromRow({ profile_id: "usr_a", listing_id: "lst_a", created_at: 123 })).toEqual({
      profileId: "usr_a",
      listingId: "lst_a",
      createdAt: 123,
    });
    expect(
      historyFromRow({
        profile_id: "usr_a",
        listing_id: "lst_a",
        last_viewed_at: 456,
        view_count: "0",
      }),
    ).toEqual({
      profileId: "usr_a",
      listingId: "lst_a",
      lastViewedAt: 456,
      viewCount: 1,
    });
  });
});

describe("recommendation MySQL adapter", () => {
  it("binds actor-scoped queries and maps relation rows with an injected executor", async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const store = createMysqlRecommendationStore(async (sql, params = []) => {
      calls.push({ sql, params });
      if (sql === RECOMMENDATION_SQL.getPreference) {
        return { data: [{ personalization_enabled: "0" }] };
      }
      if (sql === RECOMMENDATION_SQL.listFavorites) {
        return {
          data: [{ profile_id: "usr_a", listing_id: "lst_a", created_at: 123 }],
        };
      }
      if (sql === RECOMMENDATION_SQL.listHistory) {
        return {
          data: [
            {
              profile_id: "usr_a",
              listing_id: "lst_a",
              last_viewed_at: 456,
              view_count: "2",
            },
          ],
        };
      }
      return { data: [] };
    });

    expect(await store.getPreference("usr_a")).toBe(false);
    expect(await store.listFavorites("usr_a", 10)).toEqual([
      { profileId: "usr_a", listingId: "lst_a", createdAt: 123 },
    ]);
    expect(await store.listHistory("usr_a", 10)).toEqual([
      { profileId: "usr_a", listingId: "lst_a", lastViewedAt: 456, viewCount: 2 },
    ]);
    await store.clearHistoryAndImplicitInteractions("usr_a");

    expect(calls).toEqual([
      { sql: RECOMMENDATION_SQL.getPreference, params: ["usr_a"] },
      { sql: RECOMMENDATION_SQL.listFavorites, params: ["usr_a", 10] },
      { sql: RECOMMENDATION_SQL.listHistory, params: ["usr_a", 10] },
      { sql: RECOMMENDATION_SQL.deleteImplicitInteractions, params: ["usr_a"] },
      { sql: RECOMMENDATION_SQL.deleteHistory, params: ["usr_a"] },
    ]);
  });

  it("persists profile vectors through the repository mapping", async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const store = createMysqlRecommendationStore(async (sql, params = []) => {
      calls.push({ sql, params });
      return { data: [] };
    });
    await store.upsertProfile({
      profileId: "usr_a",
      model: "rec-test",
      dimension: 2,
      demandShortEmbedding: [0.6, 0.8],
      demandLongEmbedding: null,
      negativeEmbedding: null,
      supplyEmbedding: [1, 0],
      demandPriceP25: 20,
      demandPriceMedian: 30,
      demandPriceP75: 40,
      supplyPriceP25: null,
      supplyPriceMedian: null,
      supplyPriceP75: null,
      shortSourceCount: 2,
      longSourceCount: 0,
      negativeSourceCount: 0,
      supplySourceCount: 1,
      weightsVersion: "rec-weights-v1",
      algorithmVersion: "rec-v1",
      lastInteractionAt: null,
      computedAt: 123,
    });

    expect(calls).toHaveLength(1);
    expect(calls[0]?.sql).toBe(RECOMMENDATION_SQL.upsertProfile);
    expect(calls[0]?.params?.slice(0, 7)).toEqual([
      "usr_a",
      "rec-test",
      2,
      packedVector([0.6, 0.8]),
      null,
      null,
      packedVector([1, 0]),
    ]);
  });
});
