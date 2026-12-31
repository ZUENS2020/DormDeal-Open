import { z } from "zod";

import { FeedCardSchema, LISTING_CAMPUS_CODES, MEDIA_ID_PATTERN } from "./listing.js";
import { DraftMoneyInputSchema, MoneyTextSchema } from "./money.js";

export const WANTED_ID_PATTERN = /^wnt_[0-9A-HJKMNP-TV-Z]{26}$/;

export const WantedStatusSchema = z.enum([
  "draft",
  "parsing",
  "needs_edit",
  "awaiting_confirmation",
  "active",
  "reserved",
  "fulfilled",
  "cancelled",
  "expired",
  "blocked",
]);

export const WantedMediaViewSchema = z.object({
  mediaId: z.string().regex(MEDIA_ID_PATTERN),
  objectPath: z.string().min(1).max(512),
  sortOrder: z.number().int().min(0).max(8),
});

export const WantedViewSchema = z.object({
  wantedId: z.string().regex(WANTED_ID_PATTERN),
  ownerProfileId: z.string().min(1).max(32),
  status: WantedStatusSchema,
  version: z.number().int().positive(),
  title: z.string(),
  description: z.string(),
  categoryId: z.string().nullable(),
  categoryName: z.string().nullable(),
  maxPrice: MoneyTextSchema,
  campusId: z.string().nullable(),
  campusCode: z.enum(LISTING_CAMPUS_CODES).nullable(),
  meetupSpotId: z.string().regex(/^plc_[0-9A-Za-z_]{1,28}$/).nullable(),
  meetupNote: z.string(),
  media: z.array(WantedMediaViewSchema),
  isOwner: z.boolean(),
});

export type WantedView = z.infer<typeof WantedViewSchema>;

export const WantedCreateInputSchema = z
  .object({
    title: z.string().min(1).max(80),
    description: z.string().max(2000).optional(),
    categoryId: z.string().min(1).max(32).optional(),
    maxPrice: DraftMoneyInputSchema,
    campusCode: z.enum(LISTING_CAMPUS_CODES).nullable().optional(),
    meetupSpotId: z.null().optional(),
    meetupNote: z.string().max(80).optional(),
  })
  .strict();

export const WantedGetInputSchema = z
  .object({
    wantedId: z.string().regex(WANTED_ID_PATTERN),
  })
  .strict();

export const WANTED_MINE_BUCKETS = ["open", "closed"] as const;
export const WantedMineBucketSchema = z.enum(WANTED_MINE_BUCKETS);
export type WantedMineBucket = z.infer<typeof WantedMineBucketSchema>;

export const WantedMineInputSchema = z
  .object({
    bucket: WantedMineBucketSchema.optional(),
    limit: z.number().int().min(1).max(50).optional(),
    includeItems: z.boolean().optional(),
  })
  .strict();

export const OwnerWantedCardSchema = FeedCardSchema.extend({
  status: WantedStatusSchema,
  version: z.number().int().positive(),
});
export type OwnerWantedCard = z.infer<typeof OwnerWantedCardSchema>;

export const WantedMineViewSchema = z.object({
  bucket: WantedMineBucketSchema,
  items: z.array(OwnerWantedCardSchema),
  counts: z.object({
    open: z.number().int().nonnegative(),
    closed: z.number().int().nonnegative(),
  }),
});
export type WantedMineView = z.infer<typeof WantedMineViewSchema>;

export const WantedMediaAttachInputSchema = z
  .object({
    wantedId: z.string().regex(WANTED_ID_PATTERN),
    objectPaths: z.array(z.string().min(1).max(512)).min(1).max(6),
  })
  .strict();
