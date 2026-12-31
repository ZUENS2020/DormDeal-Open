import { ApiError, toApiError } from "../services/api/errors";

const PROFILE_ID = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
export const SESSION_STORAGE_KEY = "dd.session.v1";

export type SessionProfile = {
  profileId: string;
  role: string;
  accountStatus: string;
  campusStatus: string;
  schoolId: string | null;
  schoolName: string | null;
  nickname: string | null;
  avatarPath: string | null;
  featureFlags: { campusEnforced: boolean; aiExtract: boolean };
};

export interface SessionState {
  status: "anonymous" | "loading" | "ready" | "error";
  profile: SessionProfile | null;
  error: ApiError | null;
}

export type SessionCache = {
  read(): unknown;
  write(profile: SessionProfile): void;
  clear(): void;
};

const ROLES = new Set(["user", "reviewer", "moderator", "school_admin", "platform_admin"]);
const ACCOUNT = new Set(["active", "blocked", "deleted"]);
const CAMPUS = new Set(["unverified", "pending", "verified", "expired", "rejected"]);

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

export function projectSession(data: unknown): SessionProfile {
  if (!data || typeof data !== "object") throw new ApiError("INVALID_RESPONSE");
  const row = data as Record<string, unknown>;
  if (typeof row.profileId !== "string" || !PROFILE_ID.test(row.profileId)) {
    throw new ApiError("INVALID_RESPONSE");
  }
  if ("openid" in row || "identityHmacPrefix" in row) {
    // Keep going; those fields are dropped by the whitelist below.
  }
  const roleRaw = asString(row.role);
  const accountRaw = asString(row.accountStatus);
  const campusRaw = asString(row.campusStatus);
  const role = roleRaw && ROLES.has(roleRaw) ? roleRaw : "user";
  const accountStatus = accountRaw && ACCOUNT.has(accountRaw) ? accountRaw : "active";
  const campusStatus = campusRaw && CAMPUS.has(campusRaw) ? campusRaw : "unverified";
  const flags = row.featureFlags;
  const featureFlags =
    flags && typeof flags === "object"
      ? {
          campusEnforced: Boolean((flags as { campusEnforced?: unknown }).campusEnforced),
          aiExtract: Boolean((flags as { aiExtract?: unknown }).aiExtract),
        }
      : { campusEnforced: true, aiExtract: false };
  return {
    profileId: row.profileId,
    role,
    accountStatus,
    campusStatus,
    schoolId: asString(row.schoolId),
    schoolName: asString(row.schoolName),
    nickname: asString(row.nickname),
    avatarPath: asString(row.avatarPath),
    featureFlags,
  };
}

export function createMemorySessionCache(): SessionCache {
  let value: SessionProfile | null = null;
  return {
    read: () => value,
    write: (profile) => {
      value = { ...profile };
    },
    clear: () => {
      value = null;
    },
  };
}

export function createWxSessionCache(storage: {
  getStorageSync: (key: string) => unknown;
  setStorageSync: (key: string, value: unknown) => void;
  removeStorageSync: (key: string) => void;
}): SessionCache {
  return {
    read() {
      try {
        return storage.getStorageSync(SESSION_STORAGE_KEY);
      } catch {
        return null;
      }
    },
    write(profile) {
      storage.setStorageSync(SESSION_STORAGE_KEY, profile);
    },
    clear() {
      storage.removeStorageSync(SESSION_STORAGE_KEY);
    },
  };
}

export function createSessionStore(load: () => Promise<unknown>, cache?: SessionCache) {
  let restored: SessionProfile | null = null;
  if (cache) {
    try {
      const cached = cache.read();
      if (cached) restored = projectSession(cached);
    } catch {
      cache.clear();
    }
  }
  let state: SessionState = restored
    ? { status: "ready", profile: restored, error: null }
    : { status: "anonymous", profile: null, error: null };
  let epoch = 0;
  let pending: Promise<void> | undefined;
  const listeners = new Set<(state: SessionState) => void>();
  const snapshot = (): SessionState => ({
    ...state,
    profile: state.profile ? { ...state.profile, featureFlags: { ...state.profile.featureFlags } } : null,
  });
  function update(next: SessionState) {
    state = next;
    listeners.forEach((listener) => listener(snapshot()));
  }
  return {
    getState: snapshot,
    subscribe(listener: (state: SessionState) => void) {
      listeners.add(listener);
      listener(snapshot());
      return () => {
        listeners.delete(listener);
      };
    },
    clear() {
      epoch++;
      pending = undefined;
      cache?.clear();
      update({ status: "anonymous", profile: null, error: null });
    },
    refresh(): Promise<void> {
      if (pending) return pending;
      const current = ++epoch;
      update({ status: "loading", profile: state.profile, error: null });
      pending = Promise.resolve()
        .then(load)
        .then((data) => {
          if (current !== epoch) return;
          const profile = projectSession(data);
          cache?.write(profile);
          update({ status: "ready", profile, error: null });
        })
        .catch((error) => {
          if (current !== epoch) return;
          const failure = toApiError(error);
          if (failure.code === "UNAUTHENTICATED" || failure.code === "ACCOUNT_BLOCKED") {
            cache?.clear();
            update({ status: "error", profile: null, error: failure });
            return;
          }
          update({
            status: state.profile ? "ready" : "error",
            profile: state.profile,
            error: failure,
          });
        })
        .finally(() => {
          if (current === epoch) pending = undefined;
        });
      return pending;
    },
  };
}
