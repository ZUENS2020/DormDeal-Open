import { describe, expect, it } from "vitest";

import {
  crockfordUlid,
  decryptUtf8Aes256Gcm,
  encryptUtf8Aes256Gcm,
  newId,
  parseAes256GcmKey,
} from "./crypto.js";

const ULID = /^[0-9A-HJKMNP-TV-Z]{26}$/;

describe("crockford ids", () => {
  it("emits 26-char Crockford ULIDs", () => {
    expect(crockfordUlid()).toMatch(ULID);
  });

  it("matches the mini program profileId shape", () => {
    expect(newId("usr_")).toMatch(/^usr_[0-9A-HJKMNP-TV-Z]{26}$/);
  });

  it("rejects prefixes that would overflow VARCHAR(32)", () => {
    expect(() => newId("toolongprefix_")).toThrow("id_prefix_too_long");
  });
});

describe("aes-256-gcm", () => {
  it("round-trips utf8 names", () => {
    const key = parseAes256GcmKey(Buffer.alloc(32, 7).toString("base64"));
    const cipher = encryptUtf8Aes256Gcm(key, "张三");
    expect(cipher.startsWith("v1:")).toBe(true);
    expect(decryptUtf8Aes256Gcm(key, cipher)).toBe("张三");
  });
});
