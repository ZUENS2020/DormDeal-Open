import { afterEach, describe, expect, it, vi } from "vitest";
import { createSessionStore, createMemorySessionCache } from "../stores/session";
import { createNetworkStore, type NetworkPlatform } from "../stores/network";
import { bootstrapFixture } from "../mocks/transport";
import { ApiError } from "../services/api/errors";
afterEach(() => vi.useRealTimers());

describe("session lifecycle", () => {
  it("whitelists SessionView and cannot be mutated through snapshots", async () => {
    const store = createSessionStore(async () => ({
      ...bootstrapFixture,
      openid: "raw",
      identityHmacPrefix: "derived",
      role: "admin",
    }));
    await store.refresh();
    expect(store.getState().profile).toMatchObject({
      profileId: bootstrapFixture.profileId,
      role: "user",
      campusStatus: "unverified",
      nickname: null,
    });
    expect(store.getState().profile).not.toHaveProperty("openid");
    store.getState().profile!.profileId = "modified";
    expect(store.getState().profile!.profileId).toBe(bootstrapFixture.profileId);
  });
  it("restores a cached SessionView without keeping openid", async () => {
    const cache = createMemorySessionCache();
    cache.write({ ...bootstrapFixture, nickname: "南校老鼠", avatarPath: null });
    const store = createSessionStore(async () => ({ ...bootstrapFixture, openid: "raw" }), cache);
    expect(store.getState().profile?.nickname).toBe("南校老鼠");
    await store.refresh();
    expect(store.getState().profile).not.toHaveProperty("openid");
    expect(store.getState().profile?.profileId).toBe(bootstrapFixture.profileId);
  });
  it("deduplicates refresh and prevents logout from being overwritten by a late response", async () => {
    let resolve!: (data: unknown) => void;
    const loader = vi.fn(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const store = createSessionStore(loader);
    const a = store.refresh();
    expect(store.refresh()).toBe(a);
    await Promise.resolve();
    store.clear();
    resolve(bootstrapFixture);
    await a;
    expect(store.getState().status).toBe("anonymous");
    expect(loader).toHaveBeenCalledTimes(1);
  });
  it("clears a stale profile on authentication failure", async () => {
    const loader = vi
      .fn()
      .mockResolvedValueOnce(bootstrapFixture)
      .mockRejectedValueOnce(new ApiError("UNAUTHENTICATED"));
    const store = createSessionStore(loader);
    await store.refresh();
    await store.refresh();
    expect(store.getState()).toMatchObject({
      status: "error",
      profile: null,
      error: { code: "UNAUTHENTICATED" },
    });
  });
  it.each([null, {}, { profileId: "openid_private" }, { profileId: 123 }])(
    "rejects invalid profile projections %j",
    async (payload) => {
      const store = createSessionStore(async () => payload);
      await store.refresh();
      expect(store.getState()).toMatchObject({
        status: "error",
        profile: null,
        error: { code: "INVALID_RESPONSE" },
      });
    },
  );
  it("unsubscribes cleanly", async () => {
    const store = createSessionStore(async () => bootstrapFixture);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    unsubscribe();
    await store.refresh();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("search history", () => {
  it("keeps newest unique queries at the front", async () => {
    const { createSearchHistoryStore } = await import("../stores/search-history");
    const memory = new Map<string, unknown>();
    const store = createSearchHistoryStore({
      getStorageSync: (key) => memory.get(key),
      setStorageSync: (key, data) => {
        memory.set(key, data);
      },
    });
    expect(store.read()).toEqual([]);
    store.push("高数");
    store.push("线代");
    store.push("高数");
    expect(store.read()).toEqual(["高数", "线代"]);
    expect(store.remove("线代")).toEqual(["高数"]);
    expect(store.clear()).toEqual([]);
  });
});

describe("school catalog cache", () => {
  it("falls back to the pilot seed when storage is empty", async () => {
    const { createSchoolCatalogStore } = await import("../stores/school-catalog");
    const { PILOT_SCHOOL_CATALOG } = await import("@dormdeal/contracts");
    const memory = new Map<string, unknown>();
    const store = createSchoolCatalogStore({
      getStorageSync: (key) => memory.get(key),
      setStorageSync: (key, data) => {
        memory.set(key, data);
      },
    });
    expect(store.read().schoolId).toBe(PILOT_SCHOOL_CATALOG.schoolId);
    store.write({ ...PILOT_SCHOOL_CATALOG, schoolShortName: "XD" });
    expect(store.read().schoolShortName).toBe("XD");
  });
});

describe("school catalog loader", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  it("returns the cached catalog without waiting for catalog.get", async () => {
    vi.stubGlobal("wx", {
      getStorageSync: () => undefined,
      setStorageSync: vi.fn(),
      getNetworkType: (options: { success?: (result: { networkType: string }) => void }) => {
        options.success?.({ networkType: "wifi" });
      },
      onNetworkStatusChange: vi.fn(),
      offNetworkStatusChange: vi.fn(),
    });
    const { loadSchoolCatalog } = await import("../services/catalog");
    const { PILOT_SCHOOL_CATALOG } = await import("@dormdeal/contracts");
    const started = Date.now();
    const catalog = await loadSchoolCatalog();
    expect(Date.now() - started).toBeLessThan(50);
    expect(catalog.schoolId).toBe(PILOT_SCHOOL_CATALOG.schoolId);
  });
});

describe("network lifecycle", () => {
  function setup() {
    let probe!: Parameters<NetworkPlatform["getNetworkType"]>[0];
    let change!: Parameters<NetworkPlatform["onNetworkStatusChange"]>[0];
    const platform: NetworkPlatform = {
      getNetworkType: vi.fn((options) => {
        probe = options;
      }),
      onNetworkStatusChange: vi.fn((callback) => {
        change = callback;
      }),
      offNetworkStatusChange: vi.fn(),
    };
    return {
      platform,
      store: createNetworkStore(platform),
      probe: () => probe,
      change: (online: boolean) => change({ isConnected: online }),
    };
  }
  it("does not let a late startup probe overwrite a newer network event", () => {
    const test = setup();
    test.store.start();
    test.change(false);
    test.probe().success({ networkType: "wifi" });
    expect(test.store.getState()).toBe("offline");
    test.change(true);
    expect(test.store.getState()).toBe("online");
    test.store.stop();
  });
  it("does not assume offline when the platform probe fails", () => {
    const test = setup();
    test.store.start();
    test.probe().fail();
    expect(test.store.getState()).toBe("unknown");
    test.store.stop();
  });
  it("settles a hanging platform probe and ignores a late callback", async () => {
    vi.useFakeTimers();
    const test = setup();
    const result = test.store.refresh();
    await vi.advanceTimersByTimeAsync(3001);
    await expect(result).resolves.toBe("unknown");
    test.probe().success({ networkType: "none" });
    expect(test.store.getState()).toBe("unknown");
  });
  it("handles a synchronous platform error without leaving retry stuck", async () => {
    const test = setup();
    vi.mocked(test.platform.getNetworkType).mockImplementation(() => {
      throw new Error("API unavailable");
    });
    await expect(test.store.refresh()).resolves.toBe("unknown");
  });
  it("starts once, detaches its own callback, and invalidates pending probes", () => {
    const test = setup();
    test.store.start();
    test.store.start();
    test.store.stop();
    test.probe().success({ networkType: "none" });
    expect(test.store.getState()).toBe("unknown");
    expect(test.platform.onNetworkStatusChange).toHaveBeenCalledTimes(1);
    expect(test.platform.offNetworkStatusChange).toHaveBeenCalledWith(
      vi.mocked(test.platform.onNetworkStatusChange).mock.calls[0][0],
    );
  });
});

describe("saved places", () => {
  it("keeps typed places per campus and dedupes by name", async () => {
    const storage = {
      data: {} as Record<string, unknown>,
      getStorageSync(key: string) {
        return this.data[key];
      },
      setStorageSync(key: string, value: unknown) {
        this.data[key] = value;
      },
    };
    const { createSavedPlaceStore } = await import("../stores/saved-places");
    const store = createSavedPlaceStore(storage);
    store.save("south", "海棠3号楼下");
    store.save("south", "海棠3号楼下");
    store.save("north", "竹园大厅");
    expect(store.list("south").map((item) => item.name)).toEqual(["海棠3号楼下"]);
    expect(store.list("north").map((item) => item.name)).toEqual(["竹园大厅"]);
  });
});
