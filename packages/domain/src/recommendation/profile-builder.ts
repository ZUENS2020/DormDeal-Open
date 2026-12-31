import {
  RECOMMENDATION_ALGORITHM_VERSION,
  RECOMMENDATION_WEIGHTS_VERSION,
} from "@dormdeal/contracts";

import type { EmbeddingStore } from "../embeddings.js";
import type { ListingStore } from "../listing.js";
import type { WantedStore } from "../wanted.js";
import { numericPrice, timeDecay, weightedQuantile, weightedVector } from "./math.js";
import {
  PROFILE_SOURCE_LIMIT,
  PROFILE_WINDOW_MS,
  type RecommendationProfile,
  type RecommendationStore,
} from "./model.js";
import { loadListings, loadWanted } from "./snapshots.js";

type VectorContribution = { vector: number[]; weight: number };

export async function rebuildRecommendationProfile(input: {
  store: RecommendationStore;
  listings: ListingStore;
  wanted: WantedStore;
  embeddings: EmbeddingStore;
  profileId: string;
  model: string;
  dimension: number;
  now: number;
}): Promise<RecommendationProfile | null> {
  if (!(await input.store.getPreference(input.profileId))) return null;
  const interactions = await input.store.listRecentInteractions(
    input.profileId,
    input.now - PROFILE_WINDOW_MS,
    PROFILE_SOURCE_LIMIT,
  );
  const activeWanted = await input.wanted.listByBuyer(input.profileId, 50, ["active"]);
  const activeListings = await input.listings.listBySeller(input.profileId, 50, ["active"]);
  const listingIds = interactions
    .filter((row) => row.targetType === "listing")
    .map((row) => row.targetId);
  const wantedIds = interactions
    .filter((row) => row.targetType === "wanted")
    .map((row) => row.targetId);
  const [listingSnapshots, wantedSnapshots] = await Promise.all([
    loadListings(input.listings, listingIds),
    loadWanted(input.wanted, wantedIds),
  ]);
  const listingById = new Map(listingSnapshots.map((row) => [row.listingId, row]));
  const wantedById = new Map(wantedSnapshots.map((row) => [row.wantedId, row]));
  const [listingVectors, wantedVectors, ownListingVectors] = await Promise.all([
    input.embeddings.getMany("listing_interest", [...new Set(listingIds)], input.model),
    input.embeddings.getMany("wanted_interest", [...new Set(wantedIds)], input.model),
    input.embeddings.getMany(
      "listing_interest",
      activeListings.map((row) => row.listingId),
      input.model,
    ),
  ]);

  const short: VectorContribution[] = [];
  const long: VectorContribution[] = [];
  const negative: VectorContribution[] = [];
  const supply: VectorContribution[] = [];
  const demandPrices: Array<{ value: number; weight: number }> = [];
  const supplyPrices: Array<{ value: number; weight: number }> = [];
  const viewWeights = new Map<string, number>();
  const handledFavoriteTargets = new Set<string>();

  const addPrice = (
    target: Array<{ value: number; weight: number }>,
    value: string | null,
    weight: number,
  ) => {
    const parsed = numericPrice(value);
    if (parsed) target.push({ value: parsed, weight });
  };

  for (const row of interactions) {
    if (row.action === "favorite" || row.action === "favorite_remove") {
      if (handledFavoriteTargets.has(row.targetId)) continue;
      handledFavoriteTargets.add(row.targetId);
      if (row.action === "favorite_remove") continue;
    }
    const age = input.now - row.createdAt;
    if (row.targetType === "listing") {
      const vector = listingVectors.get(row.targetId)?.embedding;
      const listing = listingById.get(row.targetId);
      if (!vector || vector.length !== input.dimension) continue;
      if (row.action === "view") {
        const current = viewWeights.get(row.targetId) ?? 0;
        viewWeights.set(row.targetId, Math.min(2.5, current + timeDecay(1, age, 3)));
      } else if (row.action === "search_click") {
        const weight = timeDecay(5, age, 7);
        short.push({ vector, weight });
        addPrice(demandPrices, listing?.price ?? null, weight);
      } else if (row.action === "favorite") {
        const weight = timeDecay(6, age, 30);
        short.push({ vector, weight });
        long.push({ vector, weight });
        addPrice(demandPrices, listing?.price ?? null, weight);
      } else if (row.action === "chat_open") {
        const weight = timeDecay(7, age, 14);
        short.push({ vector, weight });
        long.push({ vector, weight });
        addPrice(demandPrices, listing?.price ?? null, weight);
      } else if (row.action === "deal_reserved") {
        const weight = timeDecay(5, age, 60);
        long.push({ vector, weight });
        addPrice(demandPrices, listing?.price ?? null, weight);
      } else if (row.action === "deal_completed") {
        const weight = timeDecay(4, age, 90);
        long.push({ vector, weight });
        addPrice(demandPrices, listing?.price ?? null, weight);
      } else if (row.action === "hide") {
        negative.push({ vector, weight: timeDecay(8, age, 30) });
      }
    } else {
      const vector = wantedVectors.get(row.targetId)?.embedding;
      const wanted = wantedById.get(row.targetId);
      if (!vector || vector.length !== input.dimension) continue;
      if (row.action === "chat_open") {
        const weight = timeDecay(7, age, 14);
        supply.push({ vector, weight });
        addPrice(supplyPrices, wanted?.maxPrice ?? null, weight);
      } else if (row.action === "deal_reserved") {
        const weight = timeDecay(5, age, 60);
        supply.push({ vector, weight });
        addPrice(supplyPrices, wanted?.maxPrice ?? null, weight);
      } else if (row.action === "deal_completed") {
        const weight = timeDecay(4, age, 90);
        supply.push({ vector, weight });
        addPrice(supplyPrices, wanted?.maxPrice ?? null, weight);
      } else if (row.action === "hide") {
        negative.push({ vector, weight: timeDecay(8, age, 30) });
      }
    }
  }

  for (const [listingId, weight] of viewWeights) {
    const vector = listingVectors.get(listingId)?.embedding;
    if (!vector || vector.length !== input.dimension) continue;
    short.push({ vector, weight });
    addPrice(demandPrices, listingById.get(listingId)?.price ?? null, weight);
  }
  for (const listing of activeListings) {
    const vector = ownListingVectors.get(listing.listingId)?.embedding;
    if (!vector || vector.length !== input.dimension) continue;
    supply.push({ vector, weight: 10 });
    addPrice(supplyPrices, listing.price, 10);
  }
  for (const wanted of activeWanted) addPrice(demandPrices, wanted.maxPrice, 10);

  const profile: RecommendationProfile = {
    profileId: input.profileId,
    model: input.model,
    dimension: input.dimension,
    demandShortEmbedding: weightedVector(input.dimension, short),
    demandLongEmbedding: weightedVector(input.dimension, long),
    negativeEmbedding: weightedVector(input.dimension, negative),
    supplyEmbedding: weightedVector(input.dimension, supply),
    demandPriceP25: weightedQuantile(demandPrices, 0.25),
    demandPriceMedian: weightedQuantile(demandPrices, 0.5),
    demandPriceP75: weightedQuantile(demandPrices, 0.75),
    supplyPriceP25: weightedQuantile(supplyPrices, 0.25),
    supplyPriceMedian: weightedQuantile(supplyPrices, 0.5),
    supplyPriceP75: weightedQuantile(supplyPrices, 0.75),
    shortSourceCount: short.length,
    longSourceCount: long.length,
    negativeSourceCount: negative.length,
    supplySourceCount: supply.length,
    weightsVersion: RECOMMENDATION_WEIGHTS_VERSION,
    algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION,
    lastInteractionAt: interactions[0]?.createdAt ?? null,
    computedAt: input.now,
  };
  await input.store.upsertProfile(profile);
  return profile;
}
