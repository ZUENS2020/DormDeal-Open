import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  load: vi.fn(),
  wait: vi.fn(),
  state: vi.fn(),
  refresh: vi.fn(),
}));
vi.mock("../services/profile-gateway", () => ({ loadProfileOverview: mocks.load }));
vi.mock("../services/runtime", () => ({
  session: { getState: mocks.state, refresh: mocks.refresh },
}));
vi.mock("../utils/wait-session", () => ({
  waitForSessionReady: mocks.wait,
  sessionWaitErrorMessage: () => "登录超时，请下拉重试",
}));
vi.mock("../services/cloud-file", () => ({
  displayUrlFor: (path: string) => path,
  resolveTempFileUrlMap: async () => new Map(),
}));
const id = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const snapshot = (extra: Record<string, unknown> = {}) => ({
  profile: {
    profileId: id,
    nickname: "同学",
    avatarPath: null,
    campusStatus: "unverified",
    schoolName: "我的学校",
    isSelf: false,
  },
  listings: [],
  wanted: [],
  listingsNextOffset: null,
  wantedNextOffset: null,
  ...extra,
});
type Definition = {
  data: Record<string, unknown>;
  requestGeneration: number;
  disposed: boolean;
  onLoad(options: Record<string, string>): Promise<void>;
  reload(): Promise<void>;
  onLoadMore(): Promise<void>;
  onUnload(): void;
  onAvatarError(): void;
  onOpen(event: {
    detail: { id: string };
    currentTarget: { dataset: Record<string, string> };
  }): void;
  setData(value: Record<string, unknown>): void;
};
let page: Definition;
beforeEach(async () => {
  vi.resetModules();
  mocks.load.mockReset().mockResolvedValue(snapshot());
  mocks.wait.mockReset().mockResolvedValue("ready");
  mocks.state.mockReset().mockReturnValue({ status: "ready", error: null });
  mocks.refresh.mockReset().mockResolvedValue(undefined);
  vi.stubGlobal("wx", {
    cloud: {},
    showToast: vi.fn(),
    navigateTo: vi.fn(),
    stopPullDownRefresh: vi.fn(),
  });
  vi.stubGlobal("Page", (definition: Definition) => {
    page = definition;
    page.data = structuredClone(definition.data);
    page.setData = (value) => Object.assign(page.data, value);
  });
  await import("../pages/user-profile/index");
});
afterEach(() => vi.unstubAllGlobals());
describe("public profile page", () => {
  it("rejects invalid profile IDs without service access", async () => {
    await page.onLoad({ profileId: "openid-secret" });
    expect(page.data.errorText).toBe("用户不存在");
    expect(mocks.load).not.toHaveBeenCalled();
  });
  it("hides other unverified schools while showing own school", async () => {
    await page.onLoad({ profileId: id });
    expect(page.data.schoolName).toBe("");
    const own = snapshot();
    own.profile.isSelf = true;
    mocks.load.mockResolvedValue(own);
    await page.reload();
    expect(page.data.schoolName).toBe("我的学校");
  });
  it("recovers failed bootstrap on retry", async () => {
    mocks.wait.mockResolvedValueOnce("timeout");
    await page.onLoad({ profileId: id });
    expect(page.data.errorText).toContain("登录超时");
    mocks.state.mockReturnValue({ status: "error" });
    await page.reload();
    expect(mocks.refresh).toHaveBeenCalledOnce();
    expect(page.data.errorText).toBe("");
    expect(mocks.load).toHaveBeenCalledOnce();
  });
  it("bounds retry waiting even when refresh has not settled", async () => {
    page.data.profileId = id;
    mocks.state.mockReturnValue({ status: "error" });
    mocks.refresh.mockImplementation(() => new Promise(() => {}));
    mocks.wait.mockResolvedValue("timeout");
    await page.reload();
    expect(mocks.wait).toHaveBeenCalledOnce();
    expect(page.data.loading).toBe(false);
    expect(page.data.errorText).toContain("登录超时");
  });
  it("ignores obsolete reload responses", async () => {
    page.data.profileId = id;
    let resolveOld!: (value: ReturnType<typeof snapshot>) => void;
    mocks.load.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
    );
    const old = page.reload();
    await vi.waitFor(() => expect(mocks.load).toHaveBeenCalledOnce());
    const latest = snapshot();
    latest.profile.nickname = "新资料";
    mocks.load.mockResolvedValueOnce(latest);
    await page.reload();
    resolveOld(snapshot());
    await old;
    expect(page.data.nickname).toBe("新资料");
  });
  it("ignores page responses superseded by refresh", async () => {
    await page.onLoad({ profileId: id });
    page.data.listingsNextOffset = 30;
    let resolve!: (value: ReturnType<typeof snapshot>) => void;
    mocks.load.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const more = page.onLoadMore();
    await page.reload();
    resolve(snapshot({ listings: [{ id: "stale", title: "旧物品" }] }));
    await more;
    expect(page.data.listings).toEqual([]);
    expect(page.data.loadingMore).toBe(false);
  });
  it("pages tabs independently and deduplicates overlapping cards", async () => {
    await page.onLoad({ profileId: id });
    page.data.tab = "wanted";
    page.data.wanted = [{ id: "wanted1", title: "已有" }];
    page.data.wantedNextOffset = 30;
    mocks.load.mockResolvedValue(
      snapshot({
        wanted: [
          { id: "wanted1", title: "已有" },
          { id: "wanted2", title: "新增" },
        ],
      }),
    );
    await page.onLoadMore();
    expect(mocks.load).toHaveBeenLastCalledWith(id, {
      listingsOffset: 0,
      wantedOffset: 30,
      limit: 30,
    });
    expect((page.data.wanted as { id: string }[]).map((x) => x.id)).toEqual(["wanted1", "wanted2"]);
    expect(page.data.listings).toEqual([]);
    page.onOpen({ detail: { id: "wanted2" }, currentTarget: { dataset: {} } });
    expect(wx.navigateTo).toHaveBeenCalledWith({
      url: "/pages/listing-detail/index?id=wanted2&plaza=want",
    });
  });
  it("preserves rows and retry on pagination errors", async () => {
    await page.onLoad({ profileId: id });
    page.data.listings = [{ id: "keep" }];
    page.data.listingsNextOffset = 30;
    mocks.load.mockRejectedValueOnce(new Error("offline"));
    await page.onLoadMore();
    expect(page.data.listings).toEqual([{ id: "keep" }]);
    expect(page.data.loadingMore).toBe(false);
    expect(wx.showToast).toHaveBeenCalled();
  });
  it("ignores unloaded pages and handles broken avatar URLs", async () => {
    page.data.avatarUrl = "expired";
    page.onAvatarError();
    expect(page.data.avatarUrl).toBe("");
    page.data.profileId = id;
    let resolve!: (value: ReturnType<typeof snapshot>) => void;
    mocks.load.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const pending = page.reload();
    await vi.waitFor(() => expect(mocks.load).toHaveBeenCalledOnce());
    page.onUnload();
    resolve(snapshot());
    await pending;
    expect(page.data.profile).toBeNull();
  });
});
