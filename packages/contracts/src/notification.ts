import { z } from "zod";

export const NotificationKindSchema = z.enum([
  "message",
  "match",
  "offer",
  "deal",
  "verification",
  "moderation",
  "appeal",
  "system",
]);

export const NotificationTargetSchema = z.object({
  type: z.enum(["deal", "chat", "listing", "wanted", "profile", "appeal", "verification", "none"]),
  id: z.string().min(1).max(64).nullable(),
});

export const NotificationItemSchema = z.object({
  notificationId: z.string().min(1).max(32),
  kind: NotificationKindSchema,
  title: z.string().min(1).max(80),
  body: z.string().min(1).max(240),
  count: z.number().int().positive(),
  target: NotificationTargetSchema,
  readAt: z.string().datetime().nullable(),
  createdAt: z.string().datetime(),
});

export const NotificationListInputSchema = z
  .object({
    cursor: z.string().min(1).max(32).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export const NotificationListViewSchema = z.object({
  items: z.array(NotificationItemSchema),
  nextCursor: z.string().min(1).max(32).nullable(),
  unreadCount: z.number().int().nonnegative(),
});

export const NotificationReadInputSchema = z.union([
  z.object({ notificationId: z.string().min(1).max(32) }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);

export const NotificationReadViewSchema = z.object({
  updated: z.number().int().nonnegative(),
  unreadCount: z.number().int().nonnegative(),
});

export type NotificationKind = z.infer<typeof NotificationKindSchema>;
export type NotificationTarget = z.infer<typeof NotificationTargetSchema>;
export type NotificationItem = z.infer<typeof NotificationItemSchema>;
export type NotificationListView = z.infer<typeof NotificationListViewSchema>;
