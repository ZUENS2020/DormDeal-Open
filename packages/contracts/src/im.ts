import { z } from "zod";

import { LISTING_ID_PATTERN, ListingStatusSchema } from "./listing.js";
import { WANTED_ID_PATTERN, WantedStatusSchema } from "./wanted.js";
import { MoneyTextSchema } from "./money.js";
import { CampusStatusSchema } from "./session.js";

export const IM_CONTEXT_ID_PATTERN = /^imc_[0-9A-HJKMNP-TV-Z]{26}$/;
export const CHAT_MESSAGE_ID_PATTERN = /^msg_[0-9A-HJKMNP-TV-Z]{26}$/;
export const CLIENT_MESSAGE_ID_PATTERN = /^cmsg_[0-9A-HJKMNP-TV-Z]{26}$/;
export const DEAL_ID_PATTERN = /^deal_[0-9A-HJKMNP-TV-Z]{26}$/;

export const ImRoleSchema = z.enum(["buyer", "seller"]);
export type ImRole = z.infer<typeof ImRoleSchema>;

export const ChatMessageKindSchema = z.enum(["text", "image", "file"]);
export type ChatMessageKind = z.infer<typeof ChatMessageKindSchema>;

export const ImUserSigIssueInputSchema = z.object({}).strict();

export const ImUserSigViewSchema = z.object({
  imEnabled: z.boolean(),
  userId: z.string().min(1).max(32),
  sdkAppId: z.number().int().positive().nullable(),
  userSig: z.string().min(1).max(4096).nullable(),
  expireAt: z.number().int().nonnegative().nullable(),
});
export type ImUserSigView = z.infer<typeof ImUserSigViewSchema>;

export const ImKindSchema = z.enum(["listing", "wanted"]);
export type ImKind = z.infer<typeof ImKindSchema>;

export const ImContextOpenInputSchema = z
  .object({
    listingId: z.string().regex(LISTING_ID_PATTERN).optional(),
    wantedId: z.string().regex(WANTED_ID_PATTERN).optional(),
  })
  .strict()
  .refine((value) => Boolean(value.listingId) !== Boolean(value.wantedId));

export const ImThreadListInputSchema = z
  .object({
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export const ImMessageListInputSchema = z
  .object({
    contextId: z.string().regex(IM_CONTEXT_ID_PATTERN),
    before: z.string().regex(CHAT_MESSAGE_ID_PATTERN).optional(),
    limit: z.number().int().min(1).max(50).optional(),
  })
  .strict();

export const ImMessageSendInputSchema = z
  .object({
    contextId: z.string().regex(IM_CONTEXT_ID_PATTERN),
    clientMessageId: z.string().regex(CLIENT_MESSAGE_ID_PATTERN),
    kind: ChatMessageKindSchema.optional(),
    /** Text body, image caption, or file display name. */
    body: z.string().trim().max(500).optional(),
    mediaPath: z.string().trim().min(1).max(512).optional(),
    mediaName: z.string().trim().min(1).max(128).optional(),
    mediaBytes: z.number().int().positive().max(20 * 1024 * 1024).optional(),
    mime: z.string().trim().min(1).max(64).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const kind = value.kind ?? "text";
    if (kind === "text") {
      if (!value.body || !value.body.trim()) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "body_required", path: ["body"] });
      }
      return;
    }
    if (!value.mediaPath) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "media_required", path: ["mediaPath"] });
    }
  });

export const DealGetInputSchema = z
  .object({
    contextId: z.string().regex(IM_CONTEXT_ID_PATTERN),
  })
  .strict();

export const DealTransitionInputSchema = z
  .object({
    contextId: z.string().regex(IM_CONTEXT_ID_PATTERN),
    to: z.enum(["confirm", "cancel"]),
  })
  .strict();

export const ChatMessageViewSchema = z.object({
  messageId: z.string().regex(CHAT_MESSAGE_ID_PATTERN),
  contextId: z.string().regex(IM_CONTEXT_ID_PATTERN),
  clientMessageId: z.string().min(1).max(36),
  senderId: z.string().min(1).max(32),
  mine: z.boolean(),
  kind: ChatMessageKindSchema,
  body: z.string(),
  mediaPath: z.string().nullable(),
  mediaName: z.string().nullable(),
  mediaBytes: z.number().int().nonnegative().nullable(),
  mime: z.string().nullable(),
  createdAt: z.number().int().nonnegative(),
});
export type ChatMessageView = z.infer<typeof ChatMessageViewSchema>;

export const ImSubjectStatusSchema = z.union([ListingStatusSchema, WantedStatusSchema]);

export const ImContextViewSchema = z.object({
  contextId: z.string().regex(IM_CONTEXT_ID_PATTERN),
  kind: ImKindSchema,
  listingId: z.string().regex(LISTING_ID_PATTERN).nullable(),
  wantedId: z.string().regex(WANTED_ID_PATTERN).nullable(),
  listingTitle: z.string(),
  listingStatus: ImSubjectStatusSchema,
  listingPrice: MoneyTextSchema,
  coverPath: z.string().nullable(),
  peerNickname: z.string().nullable(),
  peerAvatarPath: z.string().nullable(),
  peerCampusStatus: CampusStatusSchema.nullable(),
  peerSchoolName: z.string().min(1).max(128).nullable(),
  peerUserId: z.string().min(1).max(32),
  myRole: ImRoleSchema,
  buyerConfirmed: z.boolean(),
  sellerConfirmed: z.boolean(),
  iConfirmed: z.boolean(),
  peerConfirmed: z.boolean(),
  locked: z.boolean(),
  canConfirm: z.boolean(),
  canCancel: z.boolean(),
  confirmHint: z.string(),
  dealId: z.string().regex(DEAL_ID_PATTERN).nullable(),
});
export type ImContextView = z.infer<typeof ImContextViewSchema>;

export const ImThreadCardSchema = z.object({
  contextId: z.string().regex(IM_CONTEXT_ID_PATTERN),
  kind: ImKindSchema,
  listingId: z.string().regex(LISTING_ID_PATTERN).nullable(),
  wantedId: z.string().regex(WANTED_ID_PATTERN).nullable(),
  listingTitle: z.string(),
  listingStatus: ImSubjectStatusSchema,
  coverPath: z.string().nullable(),
  peerNickname: z.string().nullable(),
  peerAvatarPath: z.string().nullable(),
  peerCampusStatus: CampusStatusSchema.nullable(),
  peerSchoolName: z.string().min(1).max(128).nullable(),
  lastBody: z.string(),
  lastAt: z.number().int().nonnegative(),
  myRole: ImRoleSchema,
  peerUserId: z.string().min(1).max(32),
  locked: z.boolean(),
});
export type ImThreadCard = z.infer<typeof ImThreadCardSchema>;

export const ImThreadListViewSchema = z.object({
  items: z.array(ImThreadCardSchema),
});
export type ImThreadListView = z.infer<typeof ImThreadListViewSchema>;

export const ImMessageListViewSchema = z.object({
  context: ImContextViewSchema,
  items: z.array(ChatMessageViewSchema),
});
export type ImMessageListView = z.infer<typeof ImMessageListViewSchema>;

export function chatPreviewBody(input: {
  kind: ChatMessageKind;
  body: string;
  mediaName?: string | null;
}): string {
  if (input.kind === "image") return input.body.trim() || "[图片]";
  if (input.kind === "file") return input.body.trim() || `[文件] ${input.mediaName || "附件"}`;
  return input.body;
}
