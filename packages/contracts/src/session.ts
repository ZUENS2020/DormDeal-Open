import { z } from "zod";
import { PlazaCardSchema } from "./listing.js";

export const PROFILE_ID_PATTERN = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;

export const AccountStatusSchema = z.enum(["active", "blocked", "deleted"]);
export const CampusStatusSchema = z.enum([
  "unverified",
  "pending",
  "verified",
  "expired",
  "rejected",
]);
export const ActorRoleSchema = z.enum([
  "user",
  "reviewer",
  "moderator",
  "school_admin",
  "platform_admin",
]);

export const SessionViewSchema = z.object({
  profileId: z.string().regex(PROFILE_ID_PATTERN),
  created: z.boolean().optional(),
  role: ActorRoleSchema,
  accountStatus: AccountStatusSchema,
  campusStatus: CampusStatusSchema,
  schoolId: z.string().min(1).nullable(),
  schoolName: z.string().min(1).nullable(),
  nickname: z.string().min(1).max(32).nullable(),
  avatarPath: z.string().min(1).max(256).nullable(),
  featureFlags: z.object({
    campusEnforced: z.boolean(),
    aiExtract: z.boolean(),
  }),
});

export type SessionView = z.infer<typeof SessionViewSchema>;

export const ProfileGetInputSchema = z
  .object({
    profileId: z.string().regex(PROFILE_ID_PATTERN).optional(),
  })
  .strict();

export const ProfileUpdateInputSchema = z
  .object({
    nickname: z.string().min(1).max(32).optional(),
    /** Client uploaded to avatars/<profileId>/avatar.jpg; BFF marks profiles.avatar_media_id. */
    setAvatar: z.boolean().optional(),
  })
  .strict()
  .refine((value) => Boolean(value.nickname?.trim()) || value.setAvatar === true, {
    message: "nickname_or_avatar_required",
  });

export const ProfileViewSchema = z.object({
  profileId: z.string().regex(PROFILE_ID_PATTERN),
  nickname: z.string().min(1).max(32).nullable(),
  avatarPath: z.string().min(1).max(256).nullable(),
  campusStatus: CampusStatusSchema,
  schoolId: z.string().min(1).nullable(),
  schoolName: z.string().min(1).nullable(),
  isSelf: z.boolean(),
});

export type ProfileView = z.infer<typeof ProfileViewSchema>;

export const ProfileOverviewGetInputSchema = z
  .object({
    profileId: z.string().regex(PROFILE_ID_PATTERN),
    limit: z.number().int().min(1).max(30).optional(),
    listingsOffset: z.number().int().min(0).max(1000).optional(),
    wantedOffset: z.number().int().min(0).max(1000).optional(),
  })
  .strict();

export const ProfileOverviewViewSchema = z.object({
  profile: ProfileViewSchema,
  listings: z.array(PlazaCardSchema),
  wanted: z.array(PlazaCardSchema),
  listingsNextOffset: z.number().int().min(1).nullable(),
  wantedNextOffset: z.number().int().min(1).nullable(),
});

export type ProfileOverviewView = z.infer<typeof ProfileOverviewViewSchema>;
