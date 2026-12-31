import { z } from "zod";

import { DraftMoneyInputSchema, MoneyTextSchema } from "./money.js";

export const LISTING_ID_PATTERN = /^lst_[0-9A-HJKMNP-TV-Z]{26}$/;
export const MEDIA_ID_PATTERN = /^med_[0-9A-HJKMNP-TV-Z]{26}$/;
export const UPLOAD_SESSION_ID_PATTERN = /^ups_[0-9A-HJKMNP-TV-Z]{26}$/;

export const LISTING_CONDITIONS = ["全新", "几乎全新", "九成新", "八成新", "能用"] as const;
export const LISTING_CAMPUS_CODES = ["south", "north"] as const;

export const ListingStatusSchema = z.enum([
  "draft",
  "ai_processing",
  "needs_edit",
  "awaiting_confirmation",
  "moderation_pending",
  "active",
  "reserved",
  "sold",
  "removed",
  "expired",
  "blocked",
]);

export const ListingFeedbackSchema = z.enum(["none", "needs_edit", "manual_review", "blocked"]);
export type ListingFeedback = z.infer<typeof ListingFeedbackSchema>;

export const ListingMediaKindSchema = z.enum(["image", "video"]);
export const MediaModerationStatusSchema = z.enum(["pending", "passed", "rejected"]);

export const ListingMediaViewSchema = z.object({
  mediaId: z.string().regex(MEDIA_ID_PATTERN),
  objectPath: z.string().min(1).max(512),
  kind: ListingMediaKindSchema,
  sortOrder: z.number().int().min(0).max(8),
  moderationStatus: MediaModerationStatusSchema,
});

export const ListingDraftViewSchema = z.object({
  listingId: z.string().regex(LISTING_ID_PATTERN),
  status: ListingStatusSchema,
  version: z.number().int().positive(),
  title: z.string(),
  description: z.string(),
  categoryId: z.string().nullable(),
  categoryName: z.string().nullable(),
  price: MoneyTextSchema,
  condition: z.enum(LISTING_CONDITIONS).nullable(),
  campusId: z.string().nullable(),
  campusCode: z.enum(LISTING_CAMPUS_CODES).nullable(),
  meetupSpotId: z
    .string()
    .regex(/^plc_[0-9A-Za-z_]{1,28}$/)
    .nullable(),
  meetupNote: z.string(),
  feedback: ListingFeedbackSchema,
  feedbackMessage: z.string().nullable(),
  media: z.array(ListingMediaViewSchema),
});

export type ListingDraftView = z.infer<typeof ListingDraftViewSchema>;

export const ListingDraftCreateInputSchema = z
  .object({
    title: z.string().max(80).optional(),
    description: z.string().max(2000).optional(),
    categoryId: z.string().min(1).max(32).optional(),
    price: DraftMoneyInputSchema,
    condition: z.enum(LISTING_CONDITIONS).optional(),
    campusCode: z.enum(LISTING_CAMPUS_CODES).nullable().optional(),
    meetupSpotId: z.null().optional(),
    meetupNote: z.string().max(80).optional(),
  })
  .strict();

export const ListingDraftGetInputSchema = z
  .object({
    listingId: z.string().regex(LISTING_ID_PATTERN),
  })
  .strict();

export const ListingDraftUpdateInputSchema = ListingDraftCreateInputSchema.extend({
  listingId: z.string().regex(LISTING_ID_PATTERN),
  expectedVersion: z.number().int().positive(),
  mediaOrder: z.array(z.string().regex(MEDIA_ID_PATTERN)).max(9).optional(),
}).strict();

export const MediaUploadSessionCreateInputSchema = z
  .object({
    listingId: z.string().regex(LISTING_ID_PATTERN),
    mime: z.enum(["image/jpeg", "image/png", "image/webp"]),
    byteSize: z
      .number()
      .int()
      .positive()
      .max(10 * 1024 * 1024),
  })
  .strict();

export const MediaUploadSessionViewSchema = z.object({
  sessionId: z.string().regex(UPLOAD_SESSION_ID_PATTERN),
  mediaId: z.string().regex(MEDIA_ID_PATTERN),
  cloudPath: z.string().min(1).max(512),
  expiresAt: z.number().int().positive(),
  maxBytes: z.number().int().positive(),
  mime: z.enum(["image/jpeg", "image/png", "image/webp"]),
});

export const MediaUploadCompleteInputSchema = z
  .object({
    sessionId: z.string().regex(UPLOAD_SESSION_ID_PATTERN),
    sha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  })
  .strict();

export const ListingPublishInputSchema = z
  .object({
    listingId: z.string().regex(LISTING_ID_PATTERN),
    expectedVersion: z.number().int().positive(),
  })
  .strict();

export const ListingGetInputSchema = z
  .object({
    listingId: z.string().regex(LISTING_ID_PATTERN),
  })
  .strict();

export const ListingSearchInputSchema = z
  .object({
    query: z.string().max(80).optional(),
    campusCode: z.enum(LISTING_CAMPUS_CODES).nullable().optional(),
    categoryId: z.string().min(1).max(32).optional(),
    cursor: z.string().max(80).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export const FeedCardSchema = z.object({
  id: z.string().min(1).max(32),
  title: z.string(),
  price: MoneyTextSchema,
  location: z.string(),
  coverFileID: z.string().nullable(),
  status: z.string().optional(),
  hint: z.string().optional(),
});

export type FeedCard = z.infer<typeof FeedCardSchema>;

export const PlazaCardSchema = z.object({
  id: z.string().min(1).max(32),
  title: z.string(),
  description: z.string(),
  price: MoneyTextSchema,
  categoryId: z.string().nullable(),
  categoryName: z.string().nullable(),
  campusCode: z.enum(LISTING_CAMPUS_CODES).nullable(),
  campusName: z.string().nullable(),
  meetupSpotId: z.string().nullable(),
  meetupSpotName: z.string().nullable(),
  meetupNote: z.string().nullable().default(null),
  coverPath: z.string().nullable(),
  publishedAt: z.number().int().nullable(),
  score: z.number().nullable(),
});

export type PlazaCard = z.infer<typeof PlazaCardSchema>;

export const ListingPublicViewSchema = PlazaCardSchema.extend({
  listingId: z.string().regex(LISTING_ID_PATTERN),
  ownerProfileId: z.string().min(1).max(32),
  condition: z.enum(LISTING_CONDITIONS).nullable(),
  status: ListingStatusSchema,
  version: z.number().int().positive(),
  media: z.array(ListingMediaViewSchema),
  isOwner: z.boolean(),
  isFavorited: z.boolean().default(false),
});

export type ListingPublicView = z.infer<typeof ListingPublicViewSchema>;

export const LISTING_MINE_BUCKETS = ["selling", "drafts", "ended"] as const;
export const ListingMineBucketSchema = z.enum(LISTING_MINE_BUCKETS);
export type ListingMineBucket = z.infer<typeof ListingMineBucketSchema>;

export const OwnerListingCardSchema = FeedCardSchema.extend({
  status: ListingStatusSchema,
  version: z.number().int().positive(),
});
export type OwnerListingCard = z.infer<typeof OwnerListingCardSchema>;

export const ListingMineInputSchema = z
  .object({
    bucket: ListingMineBucketSchema.optional(),
    limit: z.number().int().min(1).max(50).optional(),
    includeItems: z.boolean().optional(),
  })
  .strict();

export const ListingMineViewSchema = z.object({
  bucket: ListingMineBucketSchema,
  items: z.array(OwnerListingCardSchema),
  counts: z.object({
    selling: z.number().int().nonnegative(),
    drafts: z.number().int().nonnegative(),
    ended: z.number().int().nonnegative(),
  }),
});
export type ListingMineView = z.infer<typeof ListingMineViewSchema>;

export const ListingRemoveInputSchema = ListingPublishInputSchema;

export const PlazaSearchViewSchema = z.object({
  items: z.array(PlazaCardSchema),
  nextCursor: z.string().nullable(),
  ranking: z.enum(["semantic", "recency"]),
  model: z.string(),
  degradedReason: z.string().nullable(),
});

export type PlazaSearchView = z.infer<typeof PlazaSearchViewSchema>;

export const WantedSearchInputSchema = ListingSearchInputSchema;
