import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  apiRequest: vi.fn(),
  sessionRefresh: vi.fn(),
  sessionGetState: vi.fn(() => ({
    status: "ready",
    profile: { profileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV", avatarPath: null },
  })),
  uploadToCloud: vi.fn(),
  resolveTempFileUrlMap: vi.fn(),
}));

vi.mock("../services/runtime", () => ({
  api: { request: mocks.apiRequest },
  session: {
    getState: mocks.sessionGetState,
    refresh: mocks.sessionRefresh,
  },
}));

vi.mock("../services/cloud-file", () => ({
  uploadToCloud: mocks.uploadToCloud,
  resolveTempFileUrlMap: mocks.resolveTempFileUrlMap,
  displayUrlFor: (path: string, urls?: Map<string, string>) => urls?.get(path) || `cloud://${path}`,
}));

const storage = new Map<string, unknown>();

beforeEach(() => {
  storage.clear();
  mocks.apiRequest.mockReset();
  mocks.sessionRefresh.mockReset();
  mocks.uploadToCloud.mockReset();
  mocks.resolveTempFileUrlMap.mockReset();
  mocks.sessionGetState.mockReturnValue({
    status: "ready",
    profile: { profileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV", avatarPath: null },
  });
  vi.stubGlobal("wx", {
    cloud: {},
    getStorageSync: (key: string) => storage.get(key),
    setStorageSync: (key: string, value: unknown) => storage.set(key, value),
    removeStorageSync: (key: string) => storage.delete(key),
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("wx profile avatar cache", () => {
  it("removes a legacy persisted avatar URL instead of rendering it", async () => {
    storage.set("dd.wxProfile.avatar.v1", "wxfile://stale/avatar.jpg");
    const profile = await import("../utils/wx-profile");

    expect(profile.readCachedAvatarUrl()).toBe("");
    expect(storage.has("dd.wxProfile.avatar.v1")).toBe(false);
  });

  it("does not reuse a one-session wxfile URL after an app restart", async () => {
    let profile = await import("../utils/wx-profile");
    profile.cacheAvatarUrl("wxfile://tmp/avatar.jpg");
    expect(profile.readCachedAvatarUrl()).toBe("wxfile://tmp/avatar.jpg");

    vi.resetModules();
    profile = await import("../utils/wx-profile");
    expect(profile.readCachedAvatarUrl()).toBe("");
  });

  it("resolves the persisted avatarPath to a fresh display URL after an app restart", async () => {
    const avatarPath = "avatars/usr_01ARZ3NDEKTSV4RRFFQ69G5FAV/avatar.jpg";
    storage.set("dd.wxProfile.avatar.v1", "https://stale.example/avatar.jpg");
    mocks.sessionGetState.mockReturnValue({
      status: "ready",
      profile: { profileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV", avatarPath },
    });
    mocks.resolveTempFileUrlMap.mockResolvedValue(
      new Map([[avatarPath, "https://temporary.example/avatar.jpg"]]),
    );
    const profile = await import("../utils/wx-profile");

    await expect(profile.resolveCurrentAvatarUrl()).resolves.toBe(
      "https://temporary.example/avatar.jpg",
    );
    expect(profile.readCachedAvatarUrl()).toBe("");
    expect(storage.has("dd.wxProfile.avatar.v1")).toBe(false);
  });

  it("reports success only after profile.update returns the expected cloud path", async () => {
    const avatarPath = "avatars/usr_01ARZ3NDEKTSV4RRFFQ69G5FAV/avatar.jpg";
    mocks.uploadToCloud.mockResolvedValue({ fileID: "cloud://avatar" });
    mocks.apiRequest.mockResolvedValue({ avatarPath });
    mocks.sessionRefresh.mockResolvedValue(undefined);
    const profile = await import("../utils/wx-profile");

    await expect(profile.saveProfileAvatar("wxfile://tmp/avatar.jpg")).resolves.toEqual({
      ok: true,
      avatarPath,
    });
    expect(mocks.sessionRefresh).toHaveBeenCalledOnce();
    expect(profile.readCachedAvatarUrl()).toBe("wxfile://tmp/avatar.jpg");
  });

  it("does not report success when profile.update did not persist avatarPath", async () => {
    mocks.uploadToCloud.mockResolvedValue({ fileID: "cloud://avatar" });
    mocks.apiRequest.mockResolvedValue({ avatarPath: null });
    const profile = await import("../utils/wx-profile");

    await expect(profile.saveProfileAvatar("wxfile://tmp/avatar.jpg")).rejects.toThrow(
      "avatar_not_persisted",
    );
    expect(profile.readCachedAvatarUrl()).toBe("");
  });
});
