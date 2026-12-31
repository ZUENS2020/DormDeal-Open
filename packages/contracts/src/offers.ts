import { z } from "zod";

import { LISTING_ID_PATTERN } from "./listing.js";
import { DEAL_ID_PATTERN, ImRoleSchema } from "./im.js";
import { coerceMoneyText, MoneyTextSchema } from "./money.js";

export const OFFER_ID_PATTERN = /^off_[0-9A-HJKMNP-TV-Z]{26}$/;

export const OfferStatusSchema = z.enum([
  "proposed",
  "countered",
  "accepted",
  "rejected",
  "withdrawn",
  "expired",
]);
export type OfferStatus = z.infer<typeof OfferStatusSchema>;

/** Statuses in which an offer can still be accepted, countered, rejected, or withdrawn. */
export const LIVE_OFFER_STATUSES = ["proposed", "countered"] as const;
export type LiveOfferStatus = (typeof LIVE_OFFER_STATUSES)[number];

/**
 * Write-side offer amount: canonical positive decimal text (yuan).
 * Accepts numbers / DECIMAL-like objects and normalizes them like DraftMoneyInputSchema.
 */
export const OfferAmountSchema = z.preprocess(
  (value) => {
    if (value === undefined || value === null) return value;
    return coerceMoneyText(value) ?? value;
  },
  z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/, "amount_must_be_decimal")
    .refine((amount) => /[1-9]/.test(amount), "amount_must_be_positive"),
);
export type OfferAmount = z.infer<typeof OfferAmountSchema>;

export const OfferCreateInputSchema = z
  .object({
    listingId: z.string().regex(LISTING_ID_PATTERN),
    amount: OfferAmountSchema,
  })
  .strict();
export type OfferCreateInput = z.infer<typeof OfferCreateInputSchema>;

export const OfferCounterInputSchema = z
  .object({
    offerId: z.string().regex(OFFER_ID_PATTERN),
    amount: OfferAmountSchema,
    expectedVersion: z.number().int().positive(),
  })
  .strict();
export type OfferCounterInput = z.infer<typeof OfferCounterInputSchema>;

export const OfferRespondInputSchema = z
  .object({
    offerId: z.string().regex(OFFER_ID_PATTERN),
    decision: z.enum(["accept", "reject"]),
    expectedVersion: z.number().int().positive(),
    /** Required for accept: optimistic lock on the listing being reserved. */
    expectedListingVersion: z.number().int().positive().optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.decision === "accept" && value.expectedListingVersion === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "expectedListingVersion_required_for_accept",
        path: ["expectedListingVersion"],
      });
    }
  });
export type OfferRespondInput = z.infer<typeof OfferRespondInputSchema>;

export const OfferWithdrawInputSchema = z
  .object({
    offerId: z.string().regex(OFFER_ID_PATTERN),
    expectedVersion: z.number().int().positive(),
  })
  .strict();
export type OfferWithdrawInput = z.infer<typeof OfferWithdrawInputSchema>;

export const OfferListInputSchema = z
  .object({
    listingId: z.string().regex(LISTING_ID_PATTERN),
  })
  .strict();
export type OfferListInput = z.infer<typeof OfferListInputSchema>;

export const OfferViewSchema = z.object({
  offerId: z.string().regex(OFFER_ID_PATTERN),
  listingId: z.string().regex(LISTING_ID_PATTERN),
  buyerId: z.string().min(1).max(32),
  sellerId: z.string().min(1).max(32),
  amount: MoneyTextSchema,
  status: OfferStatusSchema,
  /** Whose number the current amount is: "buyer" while proposed, "seller" while countered. */
  amountFrom: ImRoleSchema,
  version: z.number().int().positive(),
  expiresAt: z.number().int().nonnegative().nullable(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  mine: z.boolean(),
  /** Set when this offer was accepted and produced a deal. */
  dealId: z.string().regex(DEAL_ID_PATTERN).nullable(),
});
export type OfferView = z.infer<typeof OfferViewSchema>;

export const OfferListViewSchema = z.array(OfferViewSchema);
export type OfferListView = z.infer<typeof OfferListViewSchema>;
