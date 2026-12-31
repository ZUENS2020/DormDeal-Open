import {
  isAdminRole,
  PILOT_SCHOOL_ID,
  PILOT_SCHOOL_NAME,
  type ActorSnapshot,
  type AdminAccountLookup,
  type AdminAccountRecord,
  type CampusStatus,
  type OpenidHmacLookup,
  type ProfileDirectory,
  type ProfileLookup,
  type ProfileRecord,
} from "@dormdeal/domain";
import { newId } from "@dormdeal/shared";

import { execSql } from "./mysql.js";
import { sqlField, sqlRows } from "./sql-result.js";

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function timestamp(value: unknown): number | null {
  if (value instanceof Date) {
    const result = value.getTime();
    return Number.isFinite(result) ? result : null;
  }
  if (typeof value !== "string" && typeof value !== "number") return null;
  const result = typeof value === "number" ? value : Date.parse(value);
  return Number.isFinite(result) ? result : null;
}

export function campusStatusFromRow(
  status: string,
  expiresAt: unknown,
  now = Date.now(),
): CampusStatus {
  if (status === "pending") return "pending";
  if (status === "rejected") return "rejected";
  if (status === "expired") return "expired";
  if (status === "revoked") return "unverified";
  if (status === "approved") {
    const expiresAtMs = timestamp(expiresAt);
    return expiresAtMs !== null && expiresAtMs > now ? "verified" : "expired";
  }
  return "unverified";
}

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

async function campusStatusFor(runSql: SqlExecutor, profileId: string): Promise<CampusStatus> {
  const rows = sqlRows(
    await runSql(
      "SELECT status, expires_at FROM campus_verifications WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 1",
      [profileId],
    ),
  );
  if (rows.length === 0) return "unverified";
  return campusStatusFromRow(asText(sqlField(rows[0], "status")), sqlField(rows[0], "expires_at"));
}

async function actorFromProfile(
  runSql: SqlExecutor,
  profileId: string,
  created: boolean,
): Promise<ActorSnapshot & { created: boolean }> {
  const rows = sqlRows(
    await runSql(
      "SELECT id, status, nickname, avatar_media_id FROM profiles WHERE id = ? LIMIT 1",
      [profileId],
    ),
  );
  if (rows.length === 0) throw new Error("profile_not_found");
  const status = asText(sqlField(rows[0] ?? {}, "status"));
  if (status !== "active" && status !== "blocked" && status !== "deleted") {
    throw new Error("profile_status_invalid");
  }
  const nickname = asText(sqlField(rows[0] ?? {}, "nickname")) || null;
  const avatarMediaId = asText(sqlField(rows[0] ?? {}, "avatar_media_id")) || null;
  return {
    profileId,
    created,
    accountStatus: status,
    campusStatus: await campusStatusFor(runSql, profileId),
    role: "user",
    nickname,
    avatarPath: avatarMediaId ? `avatars/${profileId}/avatar.jpg` : null,
    schoolId: PILOT_SCHOOL_ID,
    schoolName: PILOT_SCHOOL_NAME,
  };
}

type IdentityRow = {
  profileId: string;
  hmacKeyVersion: string;
};

async function hmacKeyFingerprint(runSql: SqlExecutor, keyVersion: string): Promise<string | null> {
  const rows = sqlRows(
    await runSql(
      "SELECT secret_fingerprint FROM identity_hmac_keys WHERE key_version = ? LIMIT 1",
      [keyVersion],
    ),
  );
  const fingerprint = asText(sqlField(rows[0] ?? {}, "secret_fingerprint"));
  return fingerprint || null;
}

async function registerCurrentHmacKey(
  runSql: SqlExecutor,
  keyVersion: string,
  fingerprint: string,
): Promise<void> {
  try {
    await runSql(
      "INSERT INTO identity_hmac_keys (key_version, secret_fingerprint, _openid) VALUES (?, ?, '')",
      [keyVersion, fingerprint],
    );
  } catch {
    const racedFingerprint = await hmacKeyFingerprint(runSql, keyVersion);
    if (racedFingerprint === fingerprint) return;
    throw new Error("identity_hmac_key_registration_failed");
  }
}

async function verifyHmacKeyConfiguration(
  runSql: SqlExecutor,
  input: OpenidHmacLookup,
): Promise<void> {
  const previousOpenidHmac = input.previousOpenidHmac;
  const previousKeyVersion = input.previousHmacKeyVersion;
  const previousKeyFingerprint = input.previousHmacKeyFingerprint;
  const previousFields = [previousOpenidHmac, previousKeyVersion, previousKeyFingerprint];
  const configuredPreviousFields = previousFields.filter(Boolean).length;
  if (configuredPreviousFields > 0) {
    if (!previousOpenidHmac || !previousKeyVersion || !previousKeyFingerprint) {
      throw new Error("identity_hmac_previous_key_invalid");
    }
    const previousFingerprint = await hmacKeyFingerprint(runSql, previousKeyVersion);
    if (previousFingerprint !== previousKeyFingerprint) {
      throw new Error("identity_hmac_previous_key_mismatch");
    }
  }

  const currentFingerprint = await hmacKeyFingerprint(runSql, input.hmacKeyVersion);
  if (currentFingerprint && currentFingerprint !== input.hmacKeyFingerprint) {
    throw new Error("identity_hmac_current_key_mismatch");
  }
  if (!currentFingerprint) {
    await registerCurrentHmacKey(runSql, input.hmacKeyVersion, input.hmacKeyFingerprint);
  }
}

async function findIdentity(
  runSql: SqlExecutor,
  appid: string,
  openidHmac: string,
): Promise<IdentityRow | null> {
  const rows = sqlRows(
    await runSql(
      "SELECT profile_id, openid_hmac_key_version FROM wechat_identities WHERE appid = ? AND openid_hmac = ? LIMIT 1",
      [appid, openidHmac],
    ),
  );
  const profileId = asText(sqlField(rows[0] ?? {}, "profile_id"));
  if (!profileId) return null;
  return {
    profileId,
    hmacKeyVersion: asText(sqlField(rows[0] ?? {}, "openid_hmac_key_version")),
  };
}

async function migrateIdentityHmac(
  runSql: SqlExecutor,
  input: OpenidHmacLookup,
  previousOpenidHmac: string,
  profileId: string,
): Promise<void> {
  try {
    await runSql(
      "UPDATE wechat_identities SET openid_hmac = ?, openid_hmac_key_version = ? WHERE appid = ? AND openid_hmac = ? AND profile_id = ?",
      [input.openidHmac, input.hmacKeyVersion, input.appid, previousOpenidHmac, profileId],
    );
  } catch {
    const current = await findIdentity(runSql, input.appid, input.openidHmac);
    if (current?.profileId === profileId) return;
    throw new Error("identity_hmac_migration_failed");
  }
}

async function findAndRotateIdentity(
  runSql: SqlExecutor,
  input: OpenidHmacLookup,
): Promise<string | null> {
  const current = await findIdentity(runSql, input.appid, input.openidHmac);
  if (current) {
    if (current.hmacKeyVersion !== input.hmacKeyVersion) {
      await migrateIdentityHmac(runSql, input, input.openidHmac, current.profileId);
    }
    return current.profileId;
  }

  if (!input.previousOpenidHmac || !input.previousHmacKeyVersion) return null;
  const previous = await findIdentity(runSql, input.appid, input.previousOpenidHmac);
  if (!previous) return null;
  await migrateIdentityHmac(runSql, input, input.previousOpenidHmac, previous.profileId);
  return previous.profileId;
}

async function deleteUnlinkedProfile(runSql: SqlExecutor, profileId: string): Promise<void> {
  await runSql(
    "DELETE FROM profiles WHERE id = ? AND NOT EXISTS (SELECT 1 FROM wechat_identities WHERE profile_id = ?)",
    [profileId, profileId],
  );
}

async function hasOtherIdentityKeyVersion(
  runSql: SqlExecutor,
  hmacKeyVersion: string,
): Promise<boolean> {
  const rows = sqlRows(
    await runSql(
      "SELECT 1 AS found FROM wechat_identities WHERE openid_hmac_key_version <> ? LIMIT 1",
      [hmacKeyVersion],
    ),
  );
  return rows.length > 0;
}

async function assertRotationCompleteForUnknownIdentity(
  runSql: SqlExecutor,
  input: OpenidHmacLookup,
): Promise<void> {
  if (
    !input.previousHmacKeyVersion &&
    (await hasOtherIdentityKeyVersion(runSql, input.hmacKeyVersion))
  ) {
    throw new Error("identity_hmac_rotation_incomplete");
  }
}

export function createMysqlProfileLookup(runSql: SqlExecutor = execSql): ProfileLookup {
  return {
    findByOpenidHmac: async (input) => {
      await verifyHmacKeyConfiguration(runSql, input);
      const profileId = await findAndRotateIdentity(runSql, input);
      if (!profileId) {
        await assertRotationCompleteForUnknownIdentity(runSql, input);
        return null;
      }
      return actorFromProfile(runSql, profileId, false);
    },
    findOrCreateByOpenidHmac: async (input) => {
      await verifyHmacKeyConfiguration(runSql, input);
      const existingId = await findAndRotateIdentity(runSql, input);
      if (existingId) return actorFromProfile(runSql, existingId, false);

      await assertRotationCompleteForUnknownIdentity(runSql, input);

      const profileId = newId("usr_");
      const identityId = newId("wid_");
      await runSql("INSERT INTO profiles (id, status, _openid) VALUES (?, 'active', '')", [
        profileId,
      ]);
      try {
        await runSql(
          "INSERT INTO wechat_identities (id, profile_id, appid, openid_hmac, openid_hmac_key_version, _openid) VALUES (?, ?, ?, ?, ?, '')",
          [identityId, profileId, input.appid, input.openidHmac, input.hmacKeyVersion],
        );
      } catch {
        await deleteUnlinkedProfile(runSql, profileId);
        const racedId = await findAndRotateIdentity(runSql, input);
        if (!racedId) throw new Error("identity_create_failed");
        return actorFromProfile(runSql, racedId, false);
      }
      return actorFromProfile(runSql, profileId, true);
    },
  };
}

function toProfileRecord(actor: ActorSnapshot): ProfileRecord {
  return {
    profileId: actor.profileId,
    nickname: actor.nickname ?? null,
    avatarPath: actor.avatarPath ?? null,
    accountStatus: actor.accountStatus,
    campusStatus: actor.campusStatus,
    role: actor.role,
    schoolId: actor.schoolId ?? PILOT_SCHOOL_ID,
    schoolName: actor.schoolName ?? PILOT_SCHOOL_NAME,
  };
}

export function createMysqlProfileDirectory(runSql: SqlExecutor = execSql): ProfileDirectory {
  return {
    get: async (profileId) => {
      try {
        return toProfileRecord(await actorFromProfile(runSql, profileId, false));
      } catch {
        return null;
      }
    },
    updateNickname: async (profileId, nickname) => {
      await runSql("UPDATE profiles SET nickname = ? WHERE id = ? AND status = 'active'", [
        nickname,
        profileId,
      ]);
      return toProfileRecord(await actorFromProfile(runSql, profileId, false));
    },
    updateAvatar: async (profileId, avatarMediaId) => {
      await runSql(
        "UPDATE profiles SET avatar_media_id = ? WHERE id = ? AND status = 'active'",
        [avatarMediaId, profileId],
      );
      return toProfileRecord(await actorFromProfile(runSql, profileId, false));
    },
    touchLastActive: async (profileId, _now) => {
      await runSql("UPDATE profiles SET last_active_at = CURRENT_TIMESTAMP(3) WHERE id = ?", [
        profileId,
      ]);
    },
  };
}

export function createMysqlAdminLookup(): AdminAccountLookup {
  return {
    findByAuthUid: async (authUid: string) => {
      const rows = sqlRows(
        await execSql(
          "SELECT auth_uid, profile_id, role, school_id, status FROM admin_accounts WHERE auth_uid = ? LIMIT 1",
          [authUid],
        ),
      );
      if (rows.length === 0) return null;
      const role = asText(sqlField(rows[0], "role"));
      if (!isAdminRole(role)) return null;
      const status = asText(sqlField(rows[0], "status")) === "disabled" ? "disabled" : "active";
      const profileId = asText(sqlField(rows[0], "profile_id"));
      const schoolId = asText(sqlField(rows[0], "school_id"));
      const record: AdminAccountRecord = {
        authUid: asText(sqlField(rows[0], "auth_uid")) || authUid,
        profileId: profileId || null,
        role,
        schoolId: schoolId || null,
        status,
      };
      return record;
    },
  };
}
