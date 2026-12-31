import { z } from "zod";

import { CampusStatusSchema } from "./session.js";

export const CampusIdsIntentSchema = z.enum(["bind", "unbind"]);
export type CampusIdsIntent = z.infer<typeof CampusIdsIntentSchema>;

export const CampusIdsStartInputSchema = z
  .object({
    intent: CampusIdsIntentSchema,
  })
  .strict();
export type CampusIdsStartInput = z.infer<typeof CampusIdsStartInputSchema>;

export const CampusIdsStartResultSchema = z
  .object({
    url: z.string().url(),
    expiresAt: z.string().min(1),
  })
  .strict();
export type CampusIdsStartResult = z.infer<typeof CampusIdsStartResultSchema>;

export const CampusVerificationGetInputSchema = z.object({}).strict();

export const CampusVerificationViewSchema = z
  .object({
    campusStatus: CampusStatusSchema,
    bound: z.boolean(),
    canUnbind: z.boolean(),
  })
  .strict();
export type CampusVerificationView = z.infer<typeof CampusVerificationViewSchema>;
