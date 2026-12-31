import {
  packEmbedding,
  unpackEmbedding,
  type FavoriteRecord,
  type RecommendationAction,
  type RecommendationInteraction,
  type RecommendationProfile,
  type RecommendationTargetType,
  type ViewHistoryRecord,
} from "@dormdeal/domain";

import { asText, sqlField } from "./sql-result.js";

export function asInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return fallback;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function asTime(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

export function datetime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 23).replace("T", " ");
}

function parseJson(value: unknown): unknown {
  if (value && typeof value === "object") return value;
  if (typeof value !== "string" || !value.trim()) return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function asMetadata(value: unknown): Record<string, unknown> | null {
  const parsed = parseJson(value);
  return parsed && typeof parsed === "object" && !Array.isArray(parsed)
    ? (parsed as Record<string, unknown>)
    : null;
}

function parseVector(value: unknown): number[] | null {
  const parsed = parseJson(value);
  if (Array.isArray(parsed)) {
    const values = parsed.filter(
      (item): item is number => typeof item === "number" && Number.isFinite(item),
    );
    return values.length ? values : null;
  }
  if (typeof parsed === "string" && parsed) {
    const values = unpackEmbedding(parsed);
    return values.length ? values : null;
  }
  if (typeof value === "string" && value) {
    const values = unpackEmbedding(value);
    return values.length ? values : null;
  }
  return null;
}

export function packedVector(value: number[] | null): string | null {
  return value ? JSON.stringify(packEmbedding(value)) : null;
}

export function interactionFromRow(row: Record<string, unknown>): RecommendationInteraction {
  return {
    id: asText(sqlField(row, "id")),
    profileId: asText(sqlField(row, "profile_id")),
    targetType: asText(sqlField(row, "target_type")) as RecommendationTargetType,
    targetId: asText(sqlField(row, "target_id")),
    action: asText(sqlField(row, "action")) as RecommendationAction,
    metadata: asMetadata(sqlField(row, "metadata")),
    createdAt: asTime(sqlField(row, "created_at")),
  };
}

export function profileFromRow(row: Record<string, unknown>): RecommendationProfile {
  return {
    profileId: asText(sqlField(row, "profile_id")),
    model: asText(sqlField(row, "model")),
    dimension: asInt(sqlField(row, "dimension")),
    demandShortEmbedding: parseVector(sqlField(row, "demand_short_embedding")),
    demandLongEmbedding: parseVector(sqlField(row, "demand_long_embedding")),
    negativeEmbedding: parseVector(sqlField(row, "negative_embedding")),
    supplyEmbedding: parseVector(sqlField(row, "supply_embedding")),
    demandPriceP25: asNumber(sqlField(row, "demand_price_p25")),
    demandPriceMedian: asNumber(sqlField(row, "demand_price_median")),
    demandPriceP75: asNumber(sqlField(row, "demand_price_p75")),
    supplyPriceP25: asNumber(sqlField(row, "supply_price_p25")),
    supplyPriceMedian: asNumber(sqlField(row, "supply_price_median")),
    supplyPriceP75: asNumber(sqlField(row, "supply_price_p75")),
    shortSourceCount: asInt(sqlField(row, "short_source_count")),
    longSourceCount: asInt(sqlField(row, "long_source_count")),
    negativeSourceCount: asInt(sqlField(row, "negative_source_count")),
    supplySourceCount: asInt(sqlField(row, "supply_source_count")),
    weightsVersion: asText(sqlField(row, "weights_version")),
    algorithmVersion: asText(sqlField(row, "algorithm_version")),
    lastInteractionAt: sqlField(row, "last_interaction_at")
      ? asTime(sqlField(row, "last_interaction_at"))
      : null,
    computedAt: asTime(sqlField(row, "computed_at")),
  };
}

export function favoriteFromRow(row: Record<string, unknown>): FavoriteRecord {
  return {
    profileId: asText(sqlField(row, "profile_id")),
    listingId: asText(sqlField(row, "listing_id")),
    createdAt: asTime(sqlField(row, "created_at")),
  };
}

export function historyFromRow(row: Record<string, unknown>): ViewHistoryRecord {
  return {
    profileId: asText(sqlField(row, "profile_id")),
    listingId: asText(sqlField(row, "listing_id")),
    lastViewedAt: asTime(sqlField(row, "last_viewed_at")),
    viewCount: Math.max(1, asInt(sqlField(row, "view_count"), 1)),
  };
}
