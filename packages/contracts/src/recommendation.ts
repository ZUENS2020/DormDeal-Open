import { z } from "zod";

import { LISTING_CAMPUS_CODES, LISTING_ID_PATTERN, PlazaCardSchema } from "./listing.js";
import { WANTED_ID_PATTERN } from "./wanted.js";

export const RECOMMENDATION_ALGORITHM_VERSION = "rec-v1" as const;
export const RECOMMENDATION_WEIGHTS_VERSION = "rec-weights-v1" as const;

export const FeedRecommendInputSchema = z
  .object({
    plaza: z.enum(["sell", "want"]),
    campusCode: z.enum(LISTING_CAMPUS_CODES),
    categoryId: z.string().min(1).max(32).optional(),
    cursor: z.string().max(256).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export const RecommendationDegradedReasonSchema = z.enum([
  "personalization_disabled",
  "cold_start",
  "embedding_unavailable",
  "embedding_index_warming",
  "profile_stale",
]);

export const RecommendedPlazaCardSchema = PlazaCardSchema.extend({
  reasons: z.array(z.string().min(1).max(32)).max(3),
});

export const FeedRecommendViewSchema = z.object({
  items: z.array(RecommendedPlazaCardSchema),
  nextCursor: z.string().nullable(),
  ranking: z.enum(["personalized", "recency"]),
  algorithmVersion: z.literal(RECOMMENDATION_ALGORITHM_VERSION),
  model: z.string(),
  degradedReason: RecommendationDegradedReasonSchema.nullable(),
});
export type FeedRecommendView = z.infer<typeof FeedRecommendViewSchema>;

export const InteractionViewInputSchema = z
  .object({
    listingId: z.string().regex(LISTING_ID_PATTERN),
    source: z.enum(["feed", "search", "favorite", "history", "match", "direct"]),
    query: z.string().trim().max(80).optional(),
  })
  .strict();

export const RecommendationHideInputSchema = z
  .object({
    plaza: z.enum(["sell", "want"]),
    targetId: z.string().min(1).max(32),
  })
  .strict()
  .superRefine((value, ctx) => {
    const pattern = value.plaza === "sell" ? LISTING_ID_PATTERN : WANTED_ID_PATTERN;
    if (!pattern.test(value.targetId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "target_id_invalid",
        path: ["targetId"],
      });
    }
  });

export const RecommendationPreferenceGetInputSchema = z.object({}).strict();
export const RecommendationPreferenceSetInputSchema = z.object({ enabled: z.boolean() }).strict();
export const RecommendationPreferenceViewSchema = z.object({ enabled: z.boolean() });
export type RecommendationPreferenceView = z.infer<typeof RecommendationPreferenceViewSchema>;

export const FavoriteSetInputSchema = z
  .object({
    listingId: z.string().regex(LISTING_ID_PATTERN),
    favorited: z.boolean(),
  })
  .strict();
export const FavoriteSetViewSchema = z.object({ favorited: z.boolean() });

export const FavoriteListInputSchema = z
  .object({
    cursor: z.string().max(80).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export const HistoryListInputSchema = FavoriteListInputSchema;
export const HistoryClearInputSchema = z.object({}).strict();

export const EngagementListingCardSchema = PlazaCardSchema.extend({
  availability: z.enum(["active", "unavailable"]),
  favoritedAt: z.number().int().nonnegative().optional(),
  lastViewedAt: z.number().int().nonnegative().optional(),
  viewCount: z.number().int().positive().optional(),
});
export type EngagementListingCard = z.infer<typeof EngagementListingCardSchema>;

export const FavoriteListViewSchema = z.object({
  items: z.array(EngagementListingCardSchema),
  nextCursor: z.string().nullable(),
});
export type FavoriteListView = z.infer<typeof FavoriteListViewSchema>;

export const HistoryListViewSchema = FavoriteListViewSchema;
export type HistoryListView = z.infer<typeof HistoryListViewSchema>;
