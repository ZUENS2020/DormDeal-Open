import { z } from "zod";
export const SubscriptionKindSchema = z.enum(["message", "deal", "match", "moderation", "appeal"]);
export type SubscriptionKind = z.infer<typeof SubscriptionKindSchema>;
export const SubscriptionUpdateInputSchema = z
  .object({
    kind: SubscriptionKindSchema,
    templateId: z.string().min(1).max(128),
    status: z.enum(["accept", "reject", "ban", "disabled"]),
  })
  .strict();
export type SubscriptionUpdateInput = z.infer<typeof SubscriptionUpdateInputSchema>;
export const SubscriptionViewSchema = z.object({
  configured: z.boolean(),
  items: z.array(
    z.object({
      kind: SubscriptionKindSchema,
      templateId: z.string(),
      status: z.enum(["unknown", "accept", "reject", "ban", "disabled", "consumed"]),
      updatedAt: z.number().nonnegative().nullable(),
    }),
  ),
});
export type SubscriptionView = z.infer<typeof SubscriptionViewSchema>;

export const SubscriptionTemplateSchema = z
  .object({
    kind: SubscriptionKindSchema,
    templateId: z.string().min(1).max(128),
    fields: z.record(
      z.string().regex(/^(thing|time|date|phrase)\d+$/),
      z.enum(["title", "time", "hint"]),
    ),
  })
  .strict();
export const SubscriptionTemplateListSchema = z.array(SubscriptionTemplateSchema).max(5);
export const SubscriptionStateSchema = z.enum(["developer", "trial", "formal"]);
export type SubscriptionTemplate = z.infer<typeof SubscriptionTemplateSchema>;
