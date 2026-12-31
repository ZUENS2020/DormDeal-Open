import { z } from "zod";

export const MeSnapshotInputSchema = z.object({}).strict();

export const MeSnapshotViewSchema = z.object({
  listings: z.object({
    selling: z.number().int().nonnegative(),
    drafts: z.number().int().nonnegative(),
    ended: z.number().int().nonnegative(),
  }),
  wanted: z.object({
    open: z.number().int().nonnegative(),
    closed: z.number().int().nonnegative(),
  }),
  favorites: z.number().int().nonnegative().default(0),
  history: z.number().int().nonnegative().default(0),
});

export type MeSnapshotView = z.infer<typeof MeSnapshotViewSchema>;
