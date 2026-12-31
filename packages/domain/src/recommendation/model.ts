export const DAY_MS = 86_400_000;
export const PROFILE_WINDOW_MS = 90 * DAY_MS;
export const HIDE_WINDOW_MS = 30 * DAY_MS;
export const PROFILE_STALE_MS = 36 * 60 * 60 * 1_000;
export const RECOMMENDATION_CANDIDATE_LIMIT = 200;
export const PROFILE_SOURCE_LIMIT = 200;

export type RecommendationTargetType = "listing" | "wanted";
export type RecommendationAction =
  | "view"
  | "search_click"
  | "favorite"
  | "favorite_remove"
  | "chat_open"
  | "deal_reserved"
  | "deal_completed"
  | "hide";

export type RecommendationInteraction = {
  id: string;
  profileId: string;
  targetType: RecommendationTargetType;
  targetId: string;
  action: RecommendationAction;
  metadata: Record<string, unknown> | null;
  createdAt: number;
};

export type FavoriteRecord = {
  profileId: string;
  listingId: string;
  createdAt: number;
};

export type ViewHistoryRecord = {
  profileId: string;
  listingId: string;
  lastViewedAt: number;
  viewCount: number;
};

export type RecommendationProfile = {
  profileId: string;
  model: string;
  dimension: number;
  demandShortEmbedding: number[] | null;
  demandLongEmbedding: number[] | null;
  negativeEmbedding: number[] | null;
  supplyEmbedding: number[] | null;
  demandPriceP25: number | null;
  demandPriceMedian: number | null;
  demandPriceP75: number | null;
  supplyPriceP25: number | null;
  supplyPriceMedian: number | null;
  supplyPriceP75: number | null;
  shortSourceCount: number;
  longSourceCount: number;
  negativeSourceCount: number;
  supplySourceCount: number;
  weightsVersion: string;
  algorithmVersion: string;
  lastInteractionAt: number | null;
  computedAt: number;
};

export type RecommendationStore = {
  getPreference(profileId: string): Promise<boolean>;
  setPreference(profileId: string, enabled: boolean, now: number): Promise<void>;
  isFavorite(profileId: string, listingId: string): Promise<boolean>;
  setFavorite(
    profileId: string,
    listingId: string,
    favorited: boolean,
    now: number,
  ): Promise<boolean>;
  listFavorites(profileId: string, limit: number): Promise<FavoriteRecord[]>;
  countFavorites(profileId: string): Promise<number>;
  upsertHistory(profileId: string, listingId: string, now: number): Promise<void>;
  listHistory(profileId: string, limit: number): Promise<ViewHistoryRecord[]>;
  countHistory(profileId: string): Promise<number>;
  clearHistoryAndImplicitInteractions(profileId: string): Promise<void>;
  appendInteraction(interaction: RecommendationInteraction): Promise<void>;
  listRecentInteractions(
    profileId: string,
    since: number,
    limit: number,
  ): Promise<RecommendationInteraction[]>;
  hiddenTargetIds(
    profileId: string,
    targetType: RecommendationTargetType,
    since: number,
  ): Promise<Set<string>>;
  getProfile(profileId: string, model: string): Promise<RecommendationProfile | null>;
  upsertProfile(profile: RecommendationProfile): Promise<void>;
  listProfilesNeedingRebuild(model: string, limit: number): Promise<string[]>;
  enqueueProfileDirty(profileId: string, reason: string): Promise<void>;
};

export type RecommendationResult<T> =
  { ok: true; data: T } | { ok: false; code: "RESOURCE_NOT_FOUND" | "FORBIDDEN" | "INVALID_STATE" };
