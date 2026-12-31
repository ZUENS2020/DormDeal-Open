import { api, session } from "../services/runtime";
import { displayUrlFor, resolveTempFileUrlMap, uploadToCloud } from "../services/cloud-file";

const SKIP_KEY = "dd.wxProfile.skip.v1";
const AVATAR_KEY = "dd.wxProfile.avatar.v1";
let volatileAvatarUrl = "";

export function shouldPromptWxProfile(): boolean {
  const state = session.getState();
  if (state.status !== "ready") return false;
  if (state.profile?.nickname?.trim()) return false;
  try {
    if (wx.getStorageSync(SKIP_KEY) === "1") return false;
  } catch {
    /* ignore */
  }
  return true;
}

export function skipWxProfilePrompt(): void {
  try {
    wx.setStorageSync(SKIP_KEY, "1");
  } catch {
    /* ignore */
  }
}

export function readCachedAvatarUrl(): string {
  if (volatileAvatarUrl) return volatileAvatarUrl;
  try {
    // Legacy builds persisted chooseAvatar's wxfile:// URL. It is scoped to one
    // app session and becomes a broken image after restart, so migrate it away.
    const value = wx.getStorageSync(AVATAR_KEY);
    if (value) wx.removeStorageSync(AVATAR_KEY);
    return "";
  } catch {
    return "";
  }
}

export function cacheAvatarUrl(url: string): void {
  volatileAvatarUrl = url.trim();
  try {
    // CloudBase temp URLs also expire. Persist avatarPath in the profile and
    // resolve a fresh URL after restart instead of persisting display URLs.
    wx.removeStorageSync(AVATAR_KEY);
  } catch {
    /* ignore */
  }
}

export async function resolveCurrentAvatarUrl(): Promise<string> {
  const cached = readCachedAvatarUrl();
  if (cached) return cached;
  const avatarPath = session.getState().profile?.avatarPath?.trim() || "";
  if (!avatarPath || !wx.cloud) return "";
  const urls = await resolveTempFileUrlMap([avatarPath], wx.cloud);
  return displayUrlFor(avatarPath, urls);
}

export function avatarObjectPath(profileId: string): string {
  return `avatars/${profileId}/avatar.jpg`;
}

export function normalizeWxNickname(raw: string): string | null {
  const nickname = raw.trim().replace(/\s+/g, " ");
  if (nickname.length < 1 || nickname.length > 32) return null;
  return nickname;
}

/** Persist nickname chosen via type="nickname" / form submit (WeChat current API). */
export async function saveProfileNickname(raw: string): Promise<{
  ok: boolean;
  nickname?: string;
  reason?: string;
}> {
  const nickname = normalizeWxNickname(raw);
  if (!nickname) return { ok: false, reason: "empty" };

  await api.request(
    "profile.update",
    { nickname },
    {
      decode: (rawValue) => {
        if (!rawValue || typeof rawValue !== "object" || !("nickname" in rawValue)) {
          throw new Error("invalid_profile");
        }
        return rawValue as { nickname: string | null };
      },
    },
  );
  await session.refresh();
  try {
    wx.removeStorageSync(SKIP_KEY);
  } catch {
    /* ignore */
  }
  return { ok: true, nickname };
}

/** Upload WeChat chooseAvatar temp file to CloudBase, then mark profiles.avatar_media_id. */
export async function saveProfileAvatar(localPath: string): Promise<{
  ok: boolean;
  avatarPath?: string;
  reason?: string;
}> {
  const profileId = session.getState().profile?.profileId?.trim();
  if (!profileId) return { ok: false, reason: "no_session" };
  const cloudPath = avatarObjectPath(profileId);
  if (!wx.cloud) return { ok: false, reason: "no_cloud" };

  await uploadToCloud(wx.cloud, { cloudPath, filePath: localPath });
  const updated = await api.request(
    "profile.update",
    { setAvatar: true },
    {
      decode: (rawValue) => {
        if (!rawValue || typeof rawValue !== "object" || !("avatarPath" in rawValue)) {
          throw new Error("invalid_profile");
        }
        return rawValue as { avatarPath: string | null };
      },
    },
  );
  if (updated.avatarPath?.trim() !== cloudPath) {
    throw new Error("avatar_not_persisted");
  }
  await session.refresh();
  cacheAvatarUrl(localPath);
  return { ok: true, avatarPath: updated.avatarPath };
}
