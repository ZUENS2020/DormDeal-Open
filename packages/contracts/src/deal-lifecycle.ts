import { z } from "zod";
import { DEAL_ID_PATTERN, IM_CONTEXT_ID_PATTERN } from "./im.js";
import { MoneyTextSchema } from "./money.js";

export const DealLifecycleStatusSchema = z.enum([
  "proposed",
  "accepted",
  "reserved",
  "payment_held",
  "meeting",
  "completed",
  "cancelled",
  "disputed",
  "refunded",
  "expired",
]);
export const DealDetailInputSchema = z
  .object({
    contextId: z.string().regex(IM_CONTEXT_ID_PATTERN).optional(),
    dealId: z.string().regex(DEAL_ID_PATTERN).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.contextId) !== Boolean(value.dealId));
export const DealCommandInputSchema = z
  .object({
    contextId: z.string().regex(IM_CONTEXT_ID_PATTERN).optional(),
    dealId: z.string().regex(DEAL_ID_PATTERN),
    expectedVersion: z.number().int().positive(),
    command: z.enum(["schedule", "complete", "cancel", "dispute"]),
    meetingTime: z.string().datetime({ offset: true }).optional(),
    meetingPlace: z.string().trim().min(1).max(120).optional(),
    reason: z.string().trim().min(8).max(200).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.command === "schedule" && (!value.meetingTime || !value.meetingPlace)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "meeting_required",
        path: ["meetingTime"],
      });
    }
    if ((value.command === "cancel" || value.command === "dispute") && !value.reason) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "reason_required", path: ["reason"] });
    }
  });
export type DealCommandInput = z.infer<typeof DealCommandInputSchema>;
export const DealTimelineItemSchema = z.object({
  eventId: z.string(),
  actorId: z.string(),
  type: z.string(),
  fromStatus: z.string().nullable(),
  toStatus: z.string().nullable(),
  reason: z.string().nullable(),
  createdAt: z.number().int().nonnegative(),
});
export const DealDetailViewSchema = z.object({
  dealId: z.string().regex(DEAL_ID_PATTERN),
  listingId: z.string(),
  status: DealLifecycleStatusSchema,
  version: z.number().int().positive(),
  agreedPrice: MoneyTextSchema,
  myRole: z.enum(["buyer", "seller"]),
  meetingTime: z.number().int().nonnegative().nullable(),
  meetingPlace: z.string().nullable(),
  buyerCompleted: z.boolean(),
  sellerCompleted: z.boolean(),
  expiresAt: z.number().int().nonnegative().nullable(),
  timeline: z.array(DealTimelineItemSchema),
});
export type DealDetailView = z.infer<typeof DealDetailViewSchema>;
export type DealLifecycleStatus = z.infer<typeof DealLifecycleStatusSchema>;

export const DealCaseItemSchema = z.object({
  dealId: z.string(),
  listingId: z.string(),
  title: z.string(),
  buyerId: z.string(),
  sellerId: z.string(),
  agreedPrice: MoneyTextSchema,
  version: z.number().int().positive(),
  updatedAt: z.string(),
});
export type DealCaseItem = z.infer<typeof DealCaseItemSchema>;
