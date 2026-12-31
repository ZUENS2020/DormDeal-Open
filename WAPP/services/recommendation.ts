import {
  FavoriteListViewSchema,
  FavoriteSetViewSchema,
  FeedRecommendViewSchema,
  HistoryListViewSchema,
  RecommendationPreferenceViewSchema,
  type FavoriteListView,
  type FeedRecommendView,
  type HistoryListView,
  type RecommendationPreferenceView,
} from "@dormdeal/contracts";

import { invalidateFeedCache } from "./feed";
import { api } from "./runtime";

export type RecommendationPlaza = "sell" | "want";

export async function loadRecommendedFeed(input: {
  plaza: RecommendationPlaza;
  campusCode: "south" | "north";
  categoryId?: string;
  cursor?: string;
  limit?: number;
}): Promise<FeedRecommendView> {
  return api.request("feed.recommend", input, {
    decode: (data) => FeedRecommendViewSchema.parse(data),
  });
}

export async function recordListingView(input: {
  listingId: string;
  source: "feed" | "search" | "favorite" | "history" | "match" | "direct";
  query?: string;
}): Promise<void> {
  await api.request("interaction.view", input, {
    decode: (data) => {
      if (!data || typeof data !== "object" || !("recorded" in data)) {
        throw new Error("invalid_view_response");
      }
      return data;
    },
  });
}

export async function setFavorite(listingId: string, favorited: boolean): Promise<boolean> {
  const result = await api.request(
    "favorite.set",
    { listingId, favorited },
    { decode: (data) => FavoriteSetViewSchema.parse(data) },
  );
  invalidateFeedCache();
  return result.favorited;
}

export async function loadFavorites(input?: {
  cursor?: string;
  limit?: number;
}): Promise<FavoriteListView> {
  return api.request("favorite.list", input ?? {}, {
    decode: (data) => FavoriteListViewSchema.parse(data),
  });
}

export async function loadHistory(input?: {
  cursor?: string;
  limit?: number;
}): Promise<HistoryListView> {
  return api.request("history.list", input ?? {}, {
    decode: (data) => HistoryListViewSchema.parse(data),
  });
}

export async function clearHistory(): Promise<void> {
  await api.request(
    "history.clear",
    {},
    {
      decode: (data) => {
        if (!data || typeof data !== "object" || data["cleared" as keyof typeof data] !== true) {
          throw new Error("invalid_history_clear_response");
        }
        return data;
      },
    },
  );
  invalidateFeedCache();
}

export async function hideRecommendation(
  plaza: RecommendationPlaza,
  targetId: string,
): Promise<void> {
  await api.request(
    "recommendation.hide",
    { plaza, targetId },
    {
      decode: (data) => {
        if (!data || typeof data !== "object" || data["hidden" as keyof typeof data] !== true) {
          throw new Error("invalid_hide_response");
        }
        return data;
      },
    },
  );
  invalidateFeedCache();
}

export async function getRecommendationPreference(): Promise<RecommendationPreferenceView> {
  return api.request(
    "recommendation.preference.get",
    {},
    {
      decode: (data) => RecommendationPreferenceViewSchema.parse(data),
    },
  );
}

export async function setRecommendationPreference(
  enabled: boolean,
): Promise<RecommendationPreferenceView> {
  const result = await api.request(
    "recommendation.preference.set",
    { enabled },
    {
      decode: (data) => RecommendationPreferenceViewSchema.parse(data),
    },
  );
  invalidateFeedCache();
  return result;
}
