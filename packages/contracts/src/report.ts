import { z } from "zod";

export const REPORT_TARGET_TYPES = ["listing", "wanted", "user"] as const;
export const REPORT_REASONS = [
  "spam",
  "fraud",
  "prohibited",
  "harassment",
  "fake",
  "other",
] as const;

export const ReportCreateInputSchema = z.object({
  targetType: z.enum(REPORT_TARGET_TYPES),
  targetId: z.string().min(1).max(32),
  reason: z.enum(REPORT_REASONS),
  detail: z.string().trim().max(500).optional(),
});

export type ReportCreateInput = z.infer<typeof ReportCreateInputSchema>;

export const ReportCreateResultSchema = z.object({
  reportId: z.string().min(1).max(32),
  status: z.literal("pending"),
  deduplicated: z.boolean(),
});

export type ReportCreateResult = z.infer<typeof ReportCreateResultSchema>;
