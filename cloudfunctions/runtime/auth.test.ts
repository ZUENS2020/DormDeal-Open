import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { uidFromTokenIntrospection, verifyCloudBaseAccessToken } from "./auth.js";

describe("cloudbase access token verification", () => {
  beforeEach(() => {
    process.env.CLOUDBASE_ENV_ID = "test-env";
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.CLOUDBASE_ENV_ID;
  });

  it("reads sub from introspect or user/me payloads", () => {
    expect(uidFromTokenIntrospection({ sub: "2097710310593818626" })).toBe("2097710310593818626");
    expect(uidFromTokenIntrospection({ user_id: "u1" })).toBe("u1");
    expect(uidFromTokenIntrospection({})).toBeNull();
  });

  it("rejects a bare numeric uid without calling Auth", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(verifyCloudBaseAccessToken("2097710310593818626")).resolves.toEqual({
      kind: "invalid",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts only a verified Auth sub", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ sub: "admin_ok", token_type: "Bearer" }),
      })),
    );
    await expect(verifyCloudBaseAccessToken("real-access-token")).resolves.toEqual({
      kind: "ok",
      uid: "admin_ok",
    });
  });

  it("treats Auth 400 malformed tokens as invalid", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: false,
        status: 400,
        json: async () => ({ error: "failed_precondition" }),
      })),
    );
    await expect(verifyCloudBaseAccessToken("fake-token")).resolves.toEqual({ kind: "invalid" });
  });

  it("treats an empty introspect body as invalid", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({}),
      })),
    );
    await expect(verifyCloudBaseAccessToken("forged-jwt")).resolves.toEqual({ kind: "invalid" });
  });
});
