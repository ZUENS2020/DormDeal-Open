import { z } from "zod";

export const LISTING_APPEAL_REASONS = ["misjudged", "already_fixed", "other"] as const;

export const ListingAppealCreateInputSchema = z
  .object({
    listingId: z.string().min(1).max(32),
    reason: z.enum(LISTING_APPEAL_REASONS),
    detail: z.string().trim().min(1).max(500),
    expectedVersion: z.number().int().positive(),
  })
  .strict();

export type ListingAppealCreateInput = z.infer<typeof ListingAppealCreateInputSchema>;

export const ListingAppealCreateResultSchema = z.object({
  appealId: z.string().min(1).max(32),
  status: z.literal("pending"),
  listingStatus: z.literal("moderation_pending"),
  deduplicated: z.boolean(),
});

export type ListingAppealCreateResult = z.infer<typeof ListingAppealCreateResultSchema>;
