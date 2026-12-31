import { describe, expect, it } from "vitest";

import {
  RECOMMENDATION_ALGORITHM_VERSION,
  RECOMMENDATION_WEIGHTS_VERSION,
} from "@dormdeal/contracts";

import { PILOT_SCHOOL_ID } from "./catalog.js";
import { MemoryEmbeddingStore } from "./embeddings.js";
import { MemoryListingStore, type ListingRecord } from "./listing.js";
import {
  MemoryRecommendationStore,
  demandSemantic,
  diversifyTopTwenty,
  hideRecommendation,
  normalizeVector,
  priceFit,
  rebuildRecommendationProfile,
  recommendFeed,
  recordListingView,
  setListingFavorite,
  stableExploration,
  timeDecay,
  wantedMaxSimilarity,
  weightedVector,
} from "./recommendation.js";
import { MemoryWantedStore, type WantedRecord } from "./wanted.js";

const DAY = 86_400_000;
const NOW = 2_000_000_000_000;
const MODEL = "rec-test";

async function addListing(
  store: MemoryListingStore,
  embeddings: MemoryEmbeddingStore,
  input: {
    id: string;
    sellerId?: string;
    title?: string;
    categoryId?: string;
    price?: string;
    publishedAt?: number;
    vector?: number[];
  },
) {
  const record: ListingRecord = {
    listingId: input.id,
    sellerId: input.sellerId ?? "usr_seller",
    schoolId: PILOT_SCHOOL_ID,
    campusId: "cmp_xidian_south",
    meetupSpotId: null,
    meetupNote: "",
    categoryId: input.categoryId ?? "cat_digital",
    title: input.title ?? input.id,
    description: "描述完整，支持当面检查后再确认交易。",
    price: input.price ?? "100",
    condition: "八成新",
    status: "active",
    version: 1,
    publishedAt: input.publishedAt ?? NOW,
    deletedAt: null,
    createdAt: input.publishedAt ?? NOW,
    updatedAt: input.publishedAt ?? NOW,
    feedback: "none",
    feedbackMessage: null,
  };
  await store.create(record);
  if (input.vector) {
    await embeddings.upsert({
      entityType: "listing_interest",
      entityId: input.id,
      model: MODEL,
      dimension: input.vector.length,
      embedding: normalizeVector(input.vector),
      contentHash: input.id,
    });
  }
  return record;
}

async function addWanted(
  store: MemoryWantedStore,
  embeddings: MemoryEmbeddingStore,
  input: {
    id: string;
    buyerId?: string;
    categoryId?: string;
    price?: string;
    updatedAt?: number;
    vector?: number[];
  },
) {
  const record: WantedRecord = {
    wantedId: input.id,
    buyerId: input.buyerId ?? "usr_buyer",
    schoolId: PILOT_SCHOOL_ID,
    campusId: "cmp_xidian_south",
    meetupSpotId: null,
    meetupNote: "",
    categoryId: input.categoryId ?? "cat_digital",
    title: `求购 ${input.id}`,
    rawText: "希望功能正常，可以线下验货。",
    maxPrice: input.price ?? "100",
    status: "active",
    version: 1,
    createdAt: input.updatedAt ?? NOW,
    updatedAt: input.updatedAt ?? NOW,
    deletedAt: null,
  };
  await store.create(record);
  if (input.vector) {
    await embeddings.upsert({
      entityType: "wanted_interest",
      entityId: input.id,
      model: MODEL,
      dimension: input.vector.length,
      embedding: normalizeVector(input.vector),
      contentHash: input.id,
    });
  }
  return record;
}

describe("rec-v1 math", () => {
  it("applies the declared half-life and normalizes weighted vectors", () => {
    expect(timeDecay(6, 30 * DAY, 30)).toBeCloseTo(3, 8);
    expect(timeDecay(5, 14 * DAY, 7)).toBeCloseTo(1.25, 8);
    const combined = weightedVector(2, [
      { vector: [1, 0], weight: 1 },
      { vector: [0, 1], weight: 1 },
    ]);
    expect(combined?.[0]).toBeCloseTo(Math.SQRT1_2, 12);
    expect(combined?.[1]).toBeCloseTo(Math.SQRT1_2, 12);
  });

  it("keeps active Wanted as a max similarity instead of averaging it", () => {
    const candidate = [1, 0];
    const wanted = [normalizeVector([1, 0]), normalizeVector([-1, 0])];
    expect(wantedMaxSimilarity(candidate, wanted)).toBeCloseTo(1, 8);
    expect(
      demandSemantic({
        candidate,
        wantedVectors: wanted,
        short: [0, 1],
        long: null,
      }),
    ).toBeGreaterThan(0.64);
  });

  it("uses a neutral price fit for sparse data and logarithmic distance otherwise", () => {
    expect(priceFit(100, null)).toBe(0.5);
    expect(priceFit(null, 100)).toBe(0.5);
    expect(priceFit(100, 100)).toBe(1);
    expect(priceFit(200, 100)).toBeCloseTo(priceFit(50, 100), 8);
  });

  it("makes daily exploration deterministic", () => {
    const input = { profileId: "usr_a", itemId: "lst_a", now: NOW };
    expect(stableExploration(input)).toBe(stableExploration(input));
    expect(stableExploration(input)).not.toBe(stableExploration({ ...input, itemId: "lst_b" }));
  });

  it("caps publishers and categories in the first twenty before filling gaps", () => {
    const rows = Array.from({ length: 30 }, (_, index) => ({
      item: index,
      id: `lst_${String(index).padStart(2, "0")}`,
      ownerId: index < 8 ? "usr_same" : `usr_${index}`,
      categoryId: index < 10 ? "cat_same" : `cat_${index}`,
      score: 1 - index / 100,
      reasons: [],
    }));
    const diverse = diversifyTopTwenty(rows);
    const first = diverse.slice(0, 20);
    expect(first.filter((row) => row.ownerId === "usr_same")).toHaveLength(2);
    expect(first.filter((row) => row.categoryId === "cat_same")).toHaveLength(3);
    expect(diverse).toHaveLength(rows.length);
  });
});

describe("rec-v1 behavior and profile", () => {
  it("keeps history when personalization is disabled and skips implicit interactions", async () => {
    const listings = new MemoryListingStore();
    const embeddings = new MemoryEmbeddingStore();
    const store = new MemoryRecommendationStore();
    await addListing(listings, embeddings, { id: "lst_a", vector: [1, 0] });
    await store.setPreference("usr_viewer", false, NOW);
    const result = await recordListingView({
      store,
      listings,
      profileId: "usr_viewer",
      listingId: "lst_a",
      source: "search",
      query: "充电宝",
      now: NOW,
    });
    expect(result).toMatchObject({ ok: true, data: { recorded: true } });
    expect(await store.countHistory("usr_viewer")).toBe(1);
    expect(store.interactions).toHaveLength(0);
  });

  it("keeps favorite writes idempotent and scopes them to the actor", async () => {
    const listings = new MemoryListingStore();
    const embeddings = new MemoryEmbeddingStore();
    const store = new MemoryRecommendationStore();
    await addListing(listings, embeddings, { id: "lst_a", vector: [1, 0] });
    await setListingFavorite({
      store,
      listings,
      profileId: "usr_viewer",
      listingId: "lst_a",
      favorited: true,
      now: NOW,
    });
    await setListingFavorite({
      store,
      listings,
      profileId: "usr_viewer",
      listingId: "lst_a",
      favorited: true,
      now: NOW + 1,
    });
    expect(await store.countFavorites("usr_viewer")).toBe(1);
    expect(await store.countFavorites("usr_other")).toBe(0);
    expect(store.interactions.filter((row) => row.action === "favorite")).toHaveLength(1);
  });

  it("uses only the latest favorite state when a user removes and adds it again", async () => {
    const listings = new MemoryListingStore();
    const wanted = new MemoryWantedStore();
    const embeddings = new MemoryEmbeddingStore();
    const store = new MemoryRecommendationStore();
    await addListing(listings, embeddings, { id: "lst_toggle", vector: [1, 0] });
    for (const [offset, favorited] of [true, false, true].entries()) {
      await setListingFavorite({
        store,
        listings,
        profileId: "usr_viewer",
        listingId: "lst_toggle",
        favorited,
        now: NOW + offset,
      });
    }
    const profile = await rebuildRecommendationProfile({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      model: MODEL,
      dimension: 2,
      now: NOW + 3,
    });
    expect(profile?.shortSourceCount).toBe(1);
    expect(profile?.longSourceCount).toBe(1);
  });

  it("separates short and long profiles and caps repeated views per target", async () => {
    const listings = new MemoryListingStore();
    const wanted = new MemoryWantedStore();
    const embeddings = new MemoryEmbeddingStore();
    const store = new MemoryRecommendationStore();
    await addListing(listings, embeddings, { id: "lst_search", vector: [1, 0], price: "80" });
    await addListing(listings, embeddings, { id: "lst_favorite", vector: [0, 1], price: "120" });
    for (let index = 0; index < 5; index += 1) {
      await store.appendInteraction({
        id: `int_view_${index}`,
        profileId: "usr_viewer",
        targetType: "listing",
        targetId: "lst_search",
        action: "view",
        metadata: null,
        createdAt: NOW - index,
      });
    }
    await store.appendInteraction({
      id: "int_search",
      profileId: "usr_viewer",
      targetType: "listing",
      targetId: "lst_search",
      action: "search_click",
      metadata: null,
      createdAt: NOW,
    });
    await store.appendInteraction({
      id: "int_favorite",
      profileId: "usr_viewer",
      targetType: "listing",
      targetId: "lst_favorite",
      action: "favorite",
      metadata: null,
      createdAt: NOW,
    });
    const profile = await rebuildRecommendationProfile({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      model: MODEL,
      dimension: 2,
      now: NOW,
    });
    expect(profile?.shortSourceCount).toBe(3);
    expect(profile?.longSourceCount).toBe(1);
    expect(profile?.demandLongEmbedding).toEqual([0, 1]);
    expect(profile?.demandShortEmbedding?.[0]).toBeGreaterThan(0);
    expect(profile?.demandShortEmbedding?.[1]).toBeGreaterThan(0);
  });
});

describe("rec-v1 feed", () => {
  it("falls back to deterministic recency for cold start and disabled personalization", async () => {
    const listings = new MemoryListingStore();
    const wanted = new MemoryWantedStore();
    const embeddings = new MemoryEmbeddingStore();
    const store = new MemoryRecommendationStore();
    await addListing(listings, embeddings, {
      id: "lst_old",
      publishedAt: NOW - DAY,
      vector: [1, 0],
    });
    await addListing(listings, embeddings, { id: "lst_new", publishedAt: NOW, vector: [0, 1] });
    const cold = await recommendFeed({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      plaza: "sell",
      campusCode: "south",
      model: MODEL,
      dimension: 2,
      now: NOW,
      limit: 1,
    });
    expect(cold).toMatchObject({
      ranking: "recency",
      degradedReason: "cold_start",
      items: [{ id: "lst_new" }],
    });
    expect(cold.nextCursor).toMatch(/^r:/);
    await store.setPreference("usr_viewer", false, NOW);
    const disabled = await recommendFeed({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      plaza: "sell",
      campusCode: "south",
      model: MODEL,
      dimension: 2,
      now: NOW,
    });
    expect(disabled.degradedReason).toBe("personalization_disabled");
  });

  it("ranks against demand without remote calls and excludes hidden or own content", async () => {
    const listings = new MemoryListingStore();
    const wanted = new MemoryWantedStore();
    const embeddings = new MemoryEmbeddingStore();
    const store = new MemoryRecommendationStore();
    await addListing(listings, embeddings, { id: "lst_match", vector: [1, 0], price: "100" });
    await addListing(listings, embeddings, { id: "lst_other", vector: [0, 1], price: "100" });
    await addListing(listings, embeddings, {
      id: "lst_own",
      sellerId: "usr_viewer",
      vector: [1, 0],
    });
    await store.upsertProfile({
      profileId: "usr_viewer",
      model: MODEL,
      dimension: 2,
      demandShortEmbedding: [1, 0],
      demandLongEmbedding: null,
      negativeEmbedding: null,
      supplyEmbedding: null,
      demandPriceP25: 80,
      demandPriceMedian: 100,
      demandPriceP75: 120,
      supplyPriceP25: null,
      supplyPriceMedian: null,
      supplyPriceP75: null,
      shortSourceCount: 1,
      longSourceCount: 0,
      negativeSourceCount: 0,
      supplySourceCount: 0,
      weightsVersion: RECOMMENDATION_WEIGHTS_VERSION,
      algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION,
      lastInteractionAt: NOW,
      computedAt: NOW,
    });
    const result = await recommendFeed({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      plaza: "sell",
      campusCode: "south",
      model: MODEL,
      dimension: 2,
      now: NOW,
    });
    expect(result.ranking).toBe("personalized");
    expect(result.items[0]?.id).toBe("lst_match");
    expect(result.items.map((item) => item.id)).not.toContain("lst_own");
    expect(result.items[0]?.reasons.length).toBeGreaterThan(0);

    await hideRecommendation({
      store,
      listings,
      wanted,
      profileId: "usr_viewer",
      targetType: "listing",
      targetId: "lst_match",
      now: NOW,
    });
    const hidden = await recommendFeed({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      plaza: "sell",
      campusCode: "south",
      model: MODEL,
      dimension: 2,
      now: NOW,
    });
    expect(hidden.items.map((item) => item.id)).not.toContain("lst_match");
  });

  it("uses the supply profile for the wanted plaza and paginates without repeats", async () => {
    const listings = new MemoryListingStore();
    const wanted = new MemoryWantedStore();
    const embeddings = new MemoryEmbeddingStore();
    const store = new MemoryRecommendationStore();
    await addListing(listings, embeddings, {
      id: "lst_supply",
      sellerId: "usr_viewer",
      vector: [1, 0],
    });
    await addWanted(wanted, embeddings, { id: "wnt_match", vector: [1, 0] });
    await addWanted(wanted, embeddings, { id: "wnt_other", vector: [0, 1] });
    await rebuildRecommendationProfile({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      model: MODEL,
      dimension: 2,
      now: NOW,
    });
    const first = await recommendFeed({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      plaza: "want",
      campusCode: "south",
      model: MODEL,
      dimension: 2,
      now: NOW,
      limit: 1,
    });
    expect(first).toMatchObject({ ranking: "personalized", items: [{ id: "wnt_match" }] });
    expect(first.nextCursor).toMatch(/^p:/);
    const second = await recommendFeed({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      plaza: "want",
      campusCode: "south",
      model: MODEL,
      dimension: 2,
      now: NOW,
      limit: 1,
      cursor: first.nextCursor ?? undefined,
    });
    expect(second.items[0]?.id).toBe("wnt_other");
  });

  it("penalizes candidates that resemble explicit negative feedback", async () => {
    const listings = new MemoryListingStore();
    const wanted = new MemoryWantedStore();
    const embeddings = new MemoryEmbeddingStore();
    const store = new MemoryRecommendationStore();
    await addListing(listings, embeddings, {
      id: "lst_negative_like",
      vector: [Math.SQRT1_2, Math.SQRT1_2],
    });
    await addListing(listings, embeddings, {
      id: "lst_negative_clear",
      vector: normalizeVector([0.65, -0.76]),
    });
    await store.upsertProfile({
      profileId: "usr_viewer",
      model: MODEL,
      dimension: 2,
      demandShortEmbedding: [1, 0],
      demandLongEmbedding: null,
      negativeEmbedding: [0, 1],
      supplyEmbedding: null,
      demandPriceP25: null,
      demandPriceMedian: 100,
      demandPriceP75: null,
      supplyPriceP25: null,
      supplyPriceMedian: null,
      supplyPriceP75: null,
      shortSourceCount: 1,
      longSourceCount: 0,
      negativeSourceCount: 1,
      supplySourceCount: 0,
      weightsVersion: RECOMMENDATION_WEIGHTS_VERSION,
      algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION,
      lastInteractionAt: NOW,
      computedAt: NOW,
    });
    const result = await recommendFeed({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_viewer",
      plaza: "sell",
      campusCode: "south",
      model: MODEL,
      dimension: 2,
      now: NOW,
    });
    expect(result.items[0]?.id).toBe("lst_negative_clear");
  });

  it("ranks 200 4096-dimensional candidates within the warm latency budget", async () => {
    const listings = new MemoryListingStore();
    const wanted = new MemoryWantedStore();
    const embeddings = new MemoryEmbeddingStore();
    const store = new MemoryRecommendationStore();
    const dimension = 4096;
    const demand = new Array<number>(dimension).fill(0);
    demand[0] = 1;
    for (let index = 0; index < 200; index += 1) {
      const vector = new Array<number>(dimension).fill(0);
      vector[index % 32] = 1;
      await addListing(listings, embeddings, {
        id: `lst_perf_${String(index).padStart(3, "0")}`,
        sellerId: `usr_seller_${index % 80}`,
        categoryId: `cat_${index % 20}`,
        publishedAt: NOW - index,
        vector,
      });
    }
    await store.upsertProfile({
      profileId: "usr_perf",
      model: MODEL,
      dimension,
      demandShortEmbedding: demand,
      demandLongEmbedding: null,
      negativeEmbedding: null,
      supplyEmbedding: null,
      demandPriceP25: null,
      demandPriceMedian: 100,
      demandPriceP75: null,
      supplyPriceP25: null,
      supplyPriceMedian: null,
      supplyPriceP75: null,
      shortSourceCount: 1,
      longSourceCount: 0,
      negativeSourceCount: 0,
      supplySourceCount: 0,
      weightsVersion: RECOMMENDATION_WEIGHTS_VERSION,
      algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION,
      lastInteractionAt: NOW,
      computedAt: NOW,
    });
    const started = performance.now();
    const result = await recommendFeed({
      store,
      listings,
      wanted,
      embeddings,
      profileId: "usr_perf",
      plaza: "sell",
      campusCode: "south",
      model: MODEL,
      dimension,
      now: NOW,
      limit: 20,
    });
    expect(performance.now() - started).toBeLessThan(1_500);
    expect(result.ranking).toBe("personalized");
    expect(result.items).toHaveLength(20);
    expect(Number(result.items[0]?.id.slice(-3)) % 32).toBe(0);
  });
});
