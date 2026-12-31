import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const mocks = vi.hoisted(() => ({
  saveAvatar: vi.fn(),
  cacheAvatar: vi.fn(),
  resolveAvatar: vi.fn(),
  seedContext: vi.fn(),
  listThreads: vi.fn(),
  resolveUrls: vi.fn(),
}));
vi.mock("../utils/shell-page", () => ({ shellPage: () => ({ data: {} }) }));
vi.mock("../services/runtime", () => ({
  api: { request: vi.fn() },
  session: { getState: () => ({ status: "ready" }), refresh: vi.fn() },
}));
vi.mock("../stores/school-pref", () => ({ createSchoolPrefStore: () => ({ read: vi.fn() }) }));
vi.mock("../utils/wx-profile", () => ({
  cacheAvatarUrl: mocks.cacheAvatar,
  readCachedAvatarUrl: () => "old-avatar",
  resolveCurrentAvatarUrl: mocks.resolveAvatar,
  saveProfileAvatar: mocks.saveAvatar,
  saveProfileNickname: vi.fn(),
}));
vi.mock("../services/im-cache", () => ({
  getCachedThreads: () => null,
  seedContextFromThread: mocks.seedContext,
}));
vi.mock("../services/im-gateway", () => ({
  listChatThreads: mocks.listThreads,
  peerDisplayName: (name: string) => name,
  peerCampusLabel: () => "",
  peerFallbackLabel: () => "同学",
}));
vi.mock("../services/cloud-file", () => ({
  displayUrlFor: (path: string, urls?: Map<string, string>) => urls?.get(path) || path || "",
  resolveTempFileUrlMap: mocks.resolveUrls,
}));

type PageObject = {
  data: Record<string, unknown>;
  setData: (patch: Record<string, unknown>) => void;
  onOpenProfile: () => void;
  onChooseAvatar: (event: { detail: { avatarUrl: string } }) => Promise<void>;
  refreshAvatar: () => Promise<void>;
  onPeerAvatarError: (event: {
    currentTarget: { dataset: { id: string; avatar: string } };
  }) => void;
  onOpenPeer: (event: { currentTarget: { dataset: { id: string } } }) => void;
  onOpen: (event: { currentTarget: { dataset: { id: string } } }) => void;
  reload: (silent: boolean) => Promise<boolean>;
};
const id = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV";
let definition: PageObject;
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("wx", { showToast: vi.fn(), navigateTo: vi.fn(), cloud: {} });
  vi.stubGlobal("Page", (page: PageObject) => {
    definition = page;
    page.setData = function (patch) {
      Object.assign(this.data, patch);
    };
  });
  mocks.resolveUrls.mockResolvedValue(new Map());
});
afterEach(() => {
  vi.resetModules();
  vi.unstubAllGlobals();
});
async function me() {
  await import("../pages/me/index");
  definition.setData({ sessionStatus: "ready", profileId: id, avatarUrl: "old-avatar" });
  return definition;
}
async function messages() {
  await import("../pages/messages/index");
  return definition;
}

describe("personal profile entrypoints", () => {
  it("opens own public profile only for a ready session and valid id", async () => {
    const page = await me();
    page.onOpenProfile();
    expect(wx.navigateTo).toHaveBeenCalledWith({
      url: `/pages/user-profile/index?profileId=${id}`,
    });
    vi.mocked(wx.navigateTo).mockClear();
    page.setData({ profileId: "openid-secret" });
    page.onOpenProfile();
    expect(wx.navigateTo).not.toHaveBeenCalled();
    page.setData({ profileId: id, sessionStatus: "anonymous" });
    page.onOpenProfile();
    expect(wx.navigateTo).not.toHaveBeenCalled();
  });

  it.each(["false", "throw"])(
    "rolls back failed avatar preview (%s) without caching it",
    async (failure) => {
      const page = await me();
      if (failure === "false") mocks.saveAvatar.mockResolvedValue({ ok: false });
      else mocks.saveAvatar.mockRejectedValue(new Error("network"));
      await page.onChooseAvatar({ detail: { avatarUrl: "new-avatar" } });
      expect(page.data.avatarUrl).toBe("old-avatar");
      expect(page.data.avatarSaving).toBe(false);
      expect(mocks.cacheAvatar).not.toHaveBeenCalled();
    },
  );

  it("does not race repeated avatar choices or background refresh", async () => {
    const page = await me();
    let finish!: (value: { ok: boolean }) => void;
    mocks.saveAvatar.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const first = page.onChooseAvatar({ detail: { avatarUrl: "new-avatar" } });
    await page.onChooseAvatar({ detail: { avatarUrl: "other-avatar" } });
    await page.refreshAvatar();
    expect(mocks.saveAvatar).toHaveBeenCalledOnce();
    expect(mocks.resolveAvatar).not.toHaveBeenCalled();
    finish({ ok: true });
    await first;
    expect(page.data.avatarUrl).toBe("new-avatar");
    expect(mocks.cacheAvatar).toHaveBeenCalledWith("new-avatar");
  });

  it("ignores an older avatar refresh that finishes after a save", async () => {
    const page = await me();
    let finish!: (value: string) => void;
    mocks.resolveAvatar.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const refreshing = page.refreshAvatar();
    mocks.saveAvatar.mockResolvedValue({ ok: true });
    await page.onChooseAvatar({ detail: { avatarUrl: "new-avatar" } });
    finish("stale-avatar");
    await refreshing;
    expect(page.data.avatarUrl).toBe("new-avatar");
  });

  it("opens peer profile from trusted row while row still opens conversation", async () => {
    const page = await messages();
    const card = { peerUserId: id };
    page.setData({ threads: [{ contextId: "ctx-1", card }] });
    const event = { currentTarget: { dataset: { id: "ctx-1" } } };
    page.onOpenPeer(event);
    expect(wx.navigateTo).toHaveBeenLastCalledWith({
      url: `/pages/user-profile/index?profileId=${id}`,
    });
    page.onOpen(event);
    expect(wx.navigateTo).toHaveBeenLastCalledWith({ url: "/pages/chat/index?contextId=ctx-1" });
    expect(mocks.seedContext).toHaveBeenCalledWith(card);
    vi.mocked(wx.navigateTo).mockClear();
    page.onOpenPeer({ currentTarget: { dataset: { id: "unknown" } } });
    expect(wx.navigateTo).not.toHaveBeenCalled();
    page.setData({ threads: [{ contextId: "ctx-1", card: { peerUserId: "openid-secret" } }] });
    page.onOpenPeer(event);
    expect(wx.navigateTo).not.toHaveBeenCalled();
    const template = readFileSync(new URL("../pages/messages/index.wxml", import.meta.url), "utf8");
    expect(template).toContain('catchtap="onOpenPeer"');
  });

  it("keeps item cover separate from peer avatar and hides unverified school", async () => {
    const page = await messages();
    mocks.listThreads.mockResolvedValue({
      items: [
        {
          contextId: "ctx-1",
          peerUserId: id,
          peerNickname: "同学",
          peerCampusStatus: "expired",
          peerSchoolName: "不可公开学校",
          peerAvatarPath: "avatar-path",
          coverPath: "item-cover",
          listingTitle: "书",
          lastBody: "你好",
          myRole: "buyer",
          kind: "listing",
          locked: false,
        },
      ],
    });
    await page.reload(false);
    const rows = page.data.threads as { image: string; peerAvatar: string; peerMeta: string }[];
    expect(rows[0]).toMatchObject({ image: "item-cover", peerAvatar: "avatar-path", peerMeta: "" });
    expect(mocks.resolveUrls).toHaveBeenCalledWith(["item-cover", "avatar-path"], wx.cloud);
  });
  it("falls back only the failed peer avatar, ignoring obsolete image errors", async () => {
    const page = await messages();
    page.setData({
      threads: [
        { contextId: "a", peerAvatar: "new-avatar", peerInitial: "张" },
        { contextId: "b", peerAvatar: "other-avatar", peerInitial: "李" },
      ],
    });
    page.onPeerAvatarError({ currentTarget: { dataset: { id: "a", avatar: "old-avatar" } } });
    expect((page.data.threads as { peerAvatar: string }[])[0].peerAvatar).toBe("new-avatar");
    page.onPeerAvatarError({ currentTarget: { dataset: { id: "a", avatar: "new-avatar" } } });
    expect(page.data.threads).toEqual([
      { contextId: "a", peerAvatar: "", peerInitial: "张" },
      { contextId: "b", peerAvatar: "other-avatar", peerInitial: "李" },
    ]);
  });

  it("does not let a delayed image resolution restore an older thread list", async () => {
    const page = await messages();
    const row = (contextId: string) => ({
      contextId,
      peerUserId: id,
      peerNickname: "同学",
      peerCampusStatus: "verified",
      peerSchoolName: "学校",
      peerAvatarPath: "avatar-path",
      coverPath: "item-cover",
      listingTitle: contextId,
      lastBody: "你好",
      myRole: "buyer",
      kind: "listing",
      locked: false,
    });
    let finishOld!: (value: Map<string, string>) => void;
    mocks.resolveUrls.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishOld = resolve;
        }),
    );
    mocks.listThreads.mockResolvedValueOnce({ items: [row("old")] });
    await page.reload(false);
    mocks.listThreads.mockResolvedValueOnce({ items: [row("fresh")] });
    await page.reload(false);
    finishOld(new Map([["avatar-path", "old-url"]]));
    await Promise.resolve();
    expect((page.data.threads as { contextId: string }[]).map((item) => item.contextId)).toEqual([
      "fresh",
    ]);
  });
});
