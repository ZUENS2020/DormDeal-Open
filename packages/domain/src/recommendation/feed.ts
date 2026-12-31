import {
  RECOMMENDATION_ALGORITHM_VERSION,
  RECOMMENDATION_WEIGHTS_VERSION,
  cosineSimilarity,
  type FeedRecommendView,
} from "@dormdeal/contracts";

import { campusByCode, PILOT_SCHOOL_ID } from "../catalog.js";
import { listingToCard, wantedToCard, type EmbeddingStore } from "../embeddings.js";
import type { ListingSnapshot, ListingStore } from "../listing.js";
import type { WantedSnapshot, WantedStore } from "../wanted.js";
import { diversifyTopTwenty, type RankedCandidate } from "./diversification.js";
import { numericPrice, priceFit, stableExploration } from "./math.js";
import {
  HIDE_WINDOW_MS,
  PROFILE_STALE_MS,
  RECOMMENDATION_CANDIDATE_LIMIT,
  type RecommendationProfile,
  type RecommendationStore,
} from "./model.js";
import {
  demandSemantic,
  freshness,
  listingQuality,
  recommendationReasons,
  wantedMaxSimilarity,
  wantedQuality,
} from "./scoring.js";

function personalizedCursor(position: number, id: string): string {
  return `p:${position}:${id}`;
}

function recencyCursor(at: number, id: string): string {
  return `r:${at}:${id}`;
}

function cursorParts(
  cursor: string | undefined,
): { mode: "p" | "r"; value: number; id: string } | null {
  if (!cursor) return null;
  const first = cursor.indexOf(":");
  const last = cursor.lastIndexOf(":");
  if (first !== 1 || last <= first) return null;
  const mode = cursor.slice(0, first);
  const value = Number(cursor.slice(first + 1, last));
  const id = cursor.slice(last + 1);
  if ((mode !== "p" && mode !== "r") || !Number.isFinite(value) || !id) return null;
  return { mode, value, id };
}

function afterPersonalizedCursor<T>(
  rows: RankedCandidate<T>[],
  cursor?: string,
): RankedCandidate<T>[] {
  const parsed = cursorParts(cursor);
  if (!parsed || parsed.mode !== "p") return rows;
  const exact = rows.findIndex((row) => row.id === parsed.id);
  const position = exact >= 0 ? exact : Math.trunc(parsed.value);
  return rows.slice(Math.max(0, position + 1));
}

function recencyFeed(
  input: {
    plaza: "sell" | "want";
    listings: ListingSnapshot[];
    wanted: WantedSnapshot[];
    cursor?: string;
    limit: number;
    model: string;
  },
  degradedReason: FeedRecommendView["degradedReason"],
): FeedRecommendView {
  const rows =
    input.plaza === "sell"
      ? input.listings.map((item) => ({
          id: item.listingId,
          at: item.publishedAt ?? 0,
          card: { ...listingToCard(item, null), reasons: [] },
        }))
      : input.wanted.map((item) => ({
          id: item.wantedId,
          at: item.updatedAt,
          card: { ...wantedToCard(item, null), reasons: [] },
        }));
  rows.sort((a, b) => b.at - a.at || b.id.localeCompare(a.id));
  const parsed = cursorParts(input.cursor);
  const after =
    parsed?.mode === "r"
      ? rows.filter(
          (row) => row.at < parsed.value || (row.at === parsed.value && row.id < parsed.id),
        )
      : rows;
  const page = after.slice(0, input.limit + 1);
  const visible = page.slice(0, input.limit);
  const last = page.length > input.limit ? visible[visible.length - 1] : undefined;
  return {
    items: visible.map((row) => row.card),
    nextCursor: last ? recencyCursor(last.at, last.id) : null,
    ranking: "recency",
    algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION,
    model: input.model,
    degradedReason,
  };
}

export async function recommendFeed(input: {
  store: RecommendationStore;
  listings: ListingStore;
  wanted: WantedStore;
  embeddings: EmbeddingStore;
  profileId: string;
  plaza: "sell" | "want";
  campusCode: "south" | "north";
  categoryId?: string;
  cursor?: string;
  limit?: number;
  model: string;
  dimension: number;
  now: number;
}): Promise<FeedRecommendView> {
  const limit = input.limit ?? 20;
  const campusId = campusByCode(input.campusCode)?.id ?? null;
  const [candidates, hidden, enabled] = await Promise.all([
    input.plaza === "sell"
      ? input.listings.listActiveForSearch({
          schoolId: PILOT_SCHOOL_ID,
          campusId,
          categoryId: input.categoryId ?? null,
          limit: RECOMMENDATION_CANDIDATE_LIMIT,
        })
      : input.wanted.listActiveForSearch({
          schoolId: PILOT_SCHOOL_ID,
          campusId,
          categoryId: input.categoryId ?? null,
          limit: RECOMMENDATION_CANDIDATE_LIMIT,
        }),
    input.store.hiddenTargetIds(
      input.profileId,
      input.plaza === "sell" ? "listing" : "wanted",
      input.now - HIDE_WINDOW_MS,
    ),
    input.store.getPreference(input.profileId),
  ]);
  const listings =
    input.plaza === "sell"
      ? (candidates as ListingSnapshot[]).filter(
          (row) => row.sellerId !== input.profileId && !hidden.has(row.listingId),
        )
      : [];
  const wanted =
    input.plaza === "want"
      ? (candidates as WantedSnapshot[]).filter(
          (row) => row.buyerId !== input.profileId && !hidden.has(row.wantedId),
        )
      : [];
  const fallback = (reason: FeedRecommendView["degradedReason"]) =>
    recencyFeed(
      {
        plaza: input.plaza,
        listings,
        wanted,
        cursor: input.cursor,
        limit,
        model: input.model,
      },
      reason,
    );
  if (!enabled) return fallback("personalization_disabled");

  let profile: RecommendationProfile | null;
  let activeWanted: WantedSnapshot[];
  try {
    [profile, activeWanted] = await Promise.all([
      input.store.getProfile(input.profileId, input.model),
      input.wanted.listByBuyer(input.profileId, 50, ["active"]),
    ]);
  } catch {
    return fallback("embedding_unavailable");
  }
  if (
    profile &&
    (profile.algorithmVersion !== RECOMMENDATION_ALGORITHM_VERSION ||
      profile.weightsVersion !== RECOMMENDATION_WEIGHTS_VERSION ||
      profile.dimension !== input.dimension ||
      input.now - profile.computedAt > PROFILE_STALE_MS)
  ) {
    return fallback("profile_stale");
  }

  if (input.plaza === "sell") {
    const hasProfileDemand = Boolean(profile?.demandShortEmbedding || profile?.demandLongEmbedding);
    if (!hasProfileDemand && activeWanted.length === 0) return fallback("cold_start");
    try {
      const [candidateVectors, wantedVectorsById] = await Promise.all([
        input.embeddings.getMany(
          "listing_interest",
          listings.map((row) => row.listingId),
          input.model,
        ),
        input.embeddings.getMany(
          "wanted_interest",
          activeWanted.map((row) => row.wantedId),
          input.model,
        ),
      ]);
      if (candidateVectors.size < listings.length || wantedVectorsById.size < activeWanted.length) {
        return fallback("embedding_index_warming");
      }
      const wantedVectors = activeWanted.flatMap((row) => {
        const vector = wantedVectorsById.get(row.wantedId)?.embedding;
        return vector?.length === input.dimension ? [vector] : [];
      });
      const ranked = listings
        .flatMap((item): RankedCandidate<ListingSnapshot>[] => {
          const vector = candidateVectors.get(item.listingId)?.embedding;
          if (!vector || vector.length !== input.dimension) return [];
          const wantedSimilarity = wantedMaxSimilarity(vector, wantedVectors);
          const shortSimilarity = profile?.demandShortEmbedding
            ? Math.max(0, cosineSimilarity(vector, profile.demandShortEmbedding))
            : null;
          const longSimilarity = profile?.demandLongEmbedding
            ? Math.max(0, cosineSimilarity(vector, profile.demandLongEmbedding))
            : null;
          const semantic = demandSemantic({
            candidate: vector,
            wantedVectors,
            short: profile?.demandShortEmbedding ?? null,
            long: profile?.demandLongEmbedding ?? null,
          });
          if (semantic === null) return [];
          const fresh = freshness(item.publishedAt, input.now);
          const price = priceFit(numericPrice(item.price), profile?.demandPriceMedian ?? null);
          const negative = profile?.negativeEmbedding
            ? Math.max(0, cosineSimilarity(vector, profile.negativeEmbedding))
            : 0;
          const exploration = stableExploration({
            profileId: input.profileId,
            itemId: item.listingId,
            now: input.now,
          });
          const score =
            0.7 * semantic +
            0.12 * fresh +
            0.08 * price +
            0.05 * listingQuality(item) +
            0.05 * exploration -
            0.15 * negative;
          return [
            {
              item,
              id: item.listingId,
              ownerId: item.sellerId,
              categoryId: item.categoryId,
              score,
              reasons: recommendationReasons({
                plaza: "sell",
                wantedSimilarity,
                shortSimilarity,
                longSimilarity,
                supplySimilarity: null,
                price,
                fresh,
              }),
            },
          ];
        })
        .sort((a, b) => b.score - a.score || b.id.localeCompare(a.id));
      const diverse = diversifyTopTwenty(ranked);
      const after = afterPersonalizedCursor(diverse, input.cursor);
      const page = after.slice(0, limit + 1);
      const visible = page.slice(0, limit);
      const last = page.length > limit ? visible[visible.length - 1] : undefined;
      return {
        items: visible.map((row) => ({
          ...listingToCard(row.item, Number(row.score.toFixed(6))),
          reasons: row.reasons,
        })),
        nextCursor: last
          ? personalizedCursor(
              diverse.findIndex((row) => row.id === last.id),
              last.id,
            )
          : null,
        ranking: "personalized",
        algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION,
        model: input.model,
        degradedReason: null,
      };
    } catch {
      return fallback("embedding_unavailable");
    }
  }

  if (!profile?.supplyEmbedding) return fallback("cold_start");
  try {
    const candidateVectors = await input.embeddings.getMany(
      "wanted_interest",
      wanted.map((row) => row.wantedId),
      input.model,
    );
    if (candidateVectors.size < wanted.length) return fallback("embedding_index_warming");
    const ranked = wanted
      .flatMap((item): RankedCandidate<WantedSnapshot>[] => {
        const vector = candidateVectors.get(item.wantedId)?.embedding;
        if (!vector || vector.length !== input.dimension) return [];
        const semantic = Math.max(0, cosineSimilarity(vector, profile.supplyEmbedding ?? []));
        const fresh = freshness(item.updatedAt, input.now);
        const price = priceFit(numericPrice(item.maxPrice), profile.supplyPriceMedian);
        const negative = profile.negativeEmbedding
          ? Math.max(0, cosineSimilarity(vector, profile.negativeEmbedding))
          : 0;
        const exploration = stableExploration({
          profileId: input.profileId,
          itemId: item.wantedId,
          now: input.now,
        });
        const score =
          0.7 * semantic +
          0.12 * fresh +
          0.08 * price +
          0.05 * wantedQuality(item) +
          0.05 * exploration -
          0.15 * negative;
        return [
          {
            item,
            id: item.wantedId,
            ownerId: item.buyerId,
            categoryId: item.categoryId,
            score,
            reasons: recommendationReasons({
              plaza: "want",
              wantedSimilarity: null,
              shortSimilarity: null,
              longSimilarity: null,
              supplySimilarity: semantic,
              price,
              fresh,
            }),
          },
        ];
      })
      .sort((a, b) => b.score - a.score || b.id.localeCompare(a.id));
    const diverse = diversifyTopTwenty(ranked);
    const after = afterPersonalizedCursor(diverse, input.cursor);
    const page = after.slice(0, limit + 1);
    const visible = page.slice(0, limit);
    const last = page.length > limit ? visible[visible.length - 1] : undefined;
    return {
      items: visible.map((row) => ({
        ...wantedToCard(row.item, Number(row.score.toFixed(6))),
        reasons: row.reasons,
      })),
      nextCursor: last
        ? personalizedCursor(
            diverse.findIndex((row) => row.id === last.id),
            last.id,
          )
        : null,
      ranking: "personalized",
      algorithmVersion: RECOMMENDATION_ALGORITHM_VERSION,
      model: input.model,
      degradedReason: null,
    };
  } catch {
    return fallback("embedding_unavailable");
  }
}
