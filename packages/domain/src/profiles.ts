import type { AccountStatus, ActorRole, CampusStatus } from "./policy.js";
import { PILOT_SCHOOL_ID, PILOT_SCHOOL_NAME } from "./catalog.js";

export type ProfileRecord = {
  profileId: string;
  nickname: string | null;
  /** Cloud object path under avatars/, null when never set. */
  avatarPath: string | null;
  accountStatus: AccountStatus;
  campusStatus: CampusStatus;
  role: ActorRole;
  schoolId: string | null;
  schoolName: string | null;
};

export type ProfileDirectory = {
  get(profileId: string): Promise<ProfileRecord | null>;
  updateNickname(profileId: string, nickname: string): Promise<ProfileRecord>;
  updateAvatar(profileId: string, avatarMediaId: string): Promise<ProfileRecord>;
  touchLastActive?(profileId: string, now: number): Promise<void>;
};

/** Spec §16.1: avatars/<profile_id>/avatar.<ext> — MVP always uses .jpg. */
export function avatarObjectPath(profileId: string): string {
  return `avatars/${profileId}/avatar.jpg`;
}

export class MemoryProfileDirectory implements ProfileDirectory {
  private readonly rows = new Map<string, ProfileRecord>();

  seed(record: Omit<ProfileRecord, "avatarPath"> & { avatarPath?: string | null }): void {
    this.rows.set(record.profileId, { ...record, avatarPath: record.avatarPath ?? null });
  }

  async get(profileId: string): Promise<ProfileRecord | null> {
    const row = this.rows.get(profileId);
    return row ? { ...row } : null;
  }

  async updateNickname(profileId: string, nickname: string): Promise<ProfileRecord> {
    const current = this.rows.get(profileId);
    if (!current) throw new Error("profile_not_found");
    const next = { ...current, nickname };
    this.rows.set(profileId, next);
    return { ...next };
  }

  async updateAvatar(profileId: string, avatarMediaId: string): Promise<ProfileRecord> {
    const current = this.rows.get(profileId);
    if (!current) throw new Error("profile_not_found");
    if (!avatarMediaId.trim()) throw new Error("avatar_media_id_required");
    const next = { ...current, avatarPath: avatarObjectPath(profileId) };
    this.rows.set(profileId, next);
    return { ...next };
  }
}

export function publicProfileView(record: ProfileRecord, isSelf: boolean) {
  const canShowSchool = isSelf || record.campusStatus === "verified";
  return {
    profileId: record.profileId,
    nickname: record.nickname,
    avatarPath: record.avatarPath,
    campusStatus: record.campusStatus,
    schoolId: canShowSchool ? (record.schoolId ?? PILOT_SCHOOL_ID) : null,
    schoolName: canShowSchool ? (record.schoolName ?? PILOT_SCHOOL_NAME) : null,
    isSelf,
  };
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export function normalizeNickname(raw: string): string | null {
  const nickname = raw.trim().replace(/\s+/g, " ");
  if (nickname.length < 1 || nickname.length > 32) return null;
  if (hasControlChars(nickname)) return null;
  return nickname;
}
