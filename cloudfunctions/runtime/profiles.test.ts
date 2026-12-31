import { describe, expect, it, vi } from "vitest";

vi.mock("./mysql.js", () => ({ execSql: vi.fn() }));

import { campusStatusFromRow, createMysqlProfileLookup } from "./profiles.js";

describe("profile persistence", () => {
  it("treats approved verification without a valid future expiry as expired", () => {
    const now = Date.parse("2026-09-13T12:00:00.000Z");

    expect(campusStatusFromRow("approved", null, now)).toBe("expired");
    expect(campusStatusFromRow("approved", "not-a-date", now)).toBe("expired");
    expect(campusStatusFromRow("approved", "2026-09-13T12:00:00.000Z", now)).toBe("expired");
    expect(campusStatusFromRow("approved", "2026-09-14T12:00:00.000Z", now)).toBe("verified");
    expect(campusStatusFromRow("revoked", "2026-09-14T12:00:00.000Z", now)).toBe("unverified");
  });

  it("migrates a previous HMAC mapping before reading the existing profile", async () => {
    let identityReads = 0;
    const runSql = vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes("FROM identity_hmac_keys")) {
        return params[0] === "v1" ? [{ secret_fingerprint: "a".repeat(64) }] : [];
      }
      if (sql.startsWith("INSERT INTO identity_hmac_keys")) return { affectedRows: 1 };
      if (sql.includes("FROM wechat_identities")) {
        identityReads += 1;
        return identityReads === 1
          ? []
          : [{ profile_id: "usr_blocked", openid_hmac_key_version: "v1" }];
      }
      if (sql.startsWith("UPDATE wechat_identities")) return { affectedRows: 1 };
      if (sql.includes("FROM profiles")) return [{ id: "usr_blocked", status: "blocked" }];
      if (sql.includes("FROM campus_verifications")) return [];
      return [];
    });
    const profiles = createMysqlProfileLookup(runSql);

    await expect(
      profiles.findByOpenidHmac?.({
        appid: "wx_test",
        openidHmac: "new-hmac",
        hmacKeyVersion: "v2",
        hmacKeyFingerprint: "b".repeat(64),
        previousOpenidHmac: "old-hmac",
        previousHmacKeyVersion: "v1",
        previousHmacKeyFingerprint: "a".repeat(64),
      }),
    ).resolves.toMatchObject({ profileId: "usr_blocked", accountStatus: "blocked" });

    expect(runSql).toHaveBeenCalledWith(expect.stringContaining("UPDATE wechat_identities"), [
      "new-hmac",
      "v2",
      "wx_test",
      "old-hmac",
      "usr_blocked",
    ]);
  });

  it("removes the losing profile when concurrent identity creation races", async () => {
    let identityReads = 0;
    const runSql = vi.fn(async (sql: string) => {
      if (sql.includes("FROM identity_hmac_keys")) return [];
      if (sql.startsWith("INSERT INTO identity_hmac_keys")) return { affectedRows: 1 };
      if (sql.includes("SELECT 1 AS found FROM wechat_identities")) return [];
      if (sql.includes("FROM wechat_identities")) {
        identityReads += 1;
        return identityReads === 1
          ? []
          : [{ profile_id: "usr_winner", openid_hmac_key_version: "v1" }];
      }
      if (sql.startsWith("INSERT INTO profiles")) return { affectedRows: 1 };
      if (sql.startsWith("INSERT INTO wechat_identities")) throw new Error("duplicate key");
      if (sql.startsWith("DELETE FROM profiles")) return { affectedRows: 1 };
      if (sql.includes("FROM profiles")) return [{ id: "usr_winner", status: "active" }];
      if (sql.includes("FROM campus_verifications")) return [];
      return [];
    });
    const profiles = createMysqlProfileLookup(runSql);

    await expect(
      profiles.findOrCreateByOpenidHmac({
        appid: "wx_test",
        openidHmac: "current-hmac",
        hmacKeyVersion: "v1",
        hmacKeyFingerprint: "a".repeat(64),
      }),
    ).resolves.toMatchObject({ profileId: "usr_winner", created: false });

    expect(runSql).toHaveBeenCalledWith(expect.stringContaining("DELETE FROM profiles"), [
      expect.stringMatching(/^usr_/),
      expect.stringMatching(/^usr_/),
    ]);
  });

  it("rejects a wrong previous key before looking up or creating a profile", async () => {
    const runSql = vi.fn(async (sql: string) => {
      if (sql.includes("FROM identity_hmac_keys")) {
        return [{ secret_fingerprint: "a".repeat(64) }];
      }
      return [];
    });
    const profiles = createMysqlProfileLookup(runSql);

    await expect(
      profiles.findOrCreateByOpenidHmac({
        appid: "wx_test",
        openidHmac: "new-hmac",
        hmacKeyVersion: "v2",
        hmacKeyFingerprint: "b".repeat(64),
        previousOpenidHmac: "old-hmac",
        previousHmacKeyVersion: "v1",
        previousHmacKeyFingerprint: "c".repeat(64),
      }),
    ).rejects.toThrow("identity_hmac_previous_key_mismatch");

    expect(runSql.mock.calls.some(([sql]) => sql.includes("INSERT INTO profiles"))).toBe(false);
  });

  it("does not create a new profile while older HMAC versions remain unconfigured", async () => {
    const runSql = vi.fn(async (sql: string) => {
      if (sql.includes("FROM identity_hmac_keys")) {
        return [{ secret_fingerprint: "b".repeat(64) }];
      }
      if (sql.includes("SELECT profile_id")) return [];
      if (sql.includes("SELECT 1 AS found")) return [{ found: 1 }];
      return [];
    });
    const profiles = createMysqlProfileLookup(runSql);

    await expect(
      profiles.findOrCreateByOpenidHmac({
        appid: "wx_test",
        openidHmac: "new-hmac",
        hmacKeyVersion: "v2",
        hmacKeyFingerprint: "b".repeat(64),
      }),
    ).rejects.toThrow("identity_hmac_rotation_incomplete");

    expect(runSql.mock.calls.some(([sql]) => sql.includes("INSERT INTO profiles"))).toBe(false);
  });

  it("also fails closed on read when an older HMAC version is unconfigured", async () => {
    const runSql = vi.fn(async (sql: string) => {
      if (sql.includes("FROM identity_hmac_keys")) {
        return [{ secret_fingerprint: "b".repeat(64) }];
      }
      if (sql.includes("SELECT profile_id")) return [];
      if (sql.includes("SELECT 1 AS found")) return [{ found: 1 }];
      return [];
    });
    const profiles = createMysqlProfileLookup(runSql);

    await expect(
      profiles.findByOpenidHmac?.({
        appid: "wx_test",
        openidHmac: "new-hmac",
        hmacKeyVersion: "v2",
        hmacKeyFingerprint: "b".repeat(64),
      }),
    ).rejects.toThrow("identity_hmac_rotation_incomplete");
  });
});
