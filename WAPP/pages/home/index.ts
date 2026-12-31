import { shellPage } from "../../utils/shell-page";
import { getSchoolCatalog, refreshSchoolCatalog } from "../../services/catalog";
import { createSchoolPrefStore } from "../../stores/school-pref";
import { createPlazaStore, type Plaza } from "../../stores/plaza";
import { campusById, type PlazaCard, type SchoolCatalogView } from "@dormdeal/contracts";
import { session } from "../../services/runtime";
import { hideRecommendation, loadRecommendedFeed } from "../../services/recommendation";
import { displayUrlFor, resolveTempFileUrlMap } from "../../services/cloud-file";
import { asPriceText } from "../../services/listing-map";
import { createAutoRefresh, finishPullDownRefresh } from "../../utils/auto-refresh";
import {
  cacheAvatarUrl,
  readCachedAvatarUrl,
  saveProfileAvatar,
  saveProfileNickname,
  shouldPromptWxProfile,
  skipWxProfilePrompt,
} from "../../utils/wx-profile";

const shell = shellPage("home");
const pref = createSchoolPrefStore(wx);
const plazaStore = createPlazaStore(wx);
const feedCache: Record<Plaza, HomeTile[]> = { sell: [], want: [] };
const feedLoaded: Record<Plaza, boolean> = { sell: false, want: false };
const SKELETON_TILES = [1, 2, 3, 4];

type HomeTile = {
  id: string;
  title: string;
  price: number | string;
  originalPrice: string;
  locationLabel: string;
  hint: string;
  badge: string;
  image: string;
  tone: "books" | "digital" | "daily";
  reasons: string[];
  hiding: boolean;
};

const hiddenIds = new Set<string>();

let unsubscribeSession: (() => void) | undefined;
let refresher: ReturnType<typeof createAutoRefresh> | undefined;

function campusName(catalog: SchoolCatalogView, campusId: string) {
  return campusById(catalog, campusId)?.name === "北校区" ? "北校区" : "南校区";
}

function cardTone(category: string | null): HomeTile["tone"] {
  if ((category || "").includes("课") || (category || "").includes("教材")) return "books";
  if (
    (category || "").includes("数码") ||
    (category || "").includes("信通") ||
    (category || "").includes("实验")
  ) {
    return "digital";
  }
  return "daily";
}

function tilesFromCards(
  cards: Array<PlazaCard & { reasons?: string[] }>,
  images: Map<string, string>,
): HomeTile[] {
  return cards
    .filter((item) => !hiddenIds.has(item.id))
    .map((item) => {
      const note = (item.meetupNote || item.meetupSpotName || "").trim();
      const campus = (item.campusName || "").trim();
      return {
        id: item.id,
        title: item.title,
        price: asPriceText(item.price),
        originalPrice: "",
        locationLabel: note && campus ? `${campus} · ${note}` : note || campus || "",
        hint: "",
        badge: "",
        image: displayUrlFor(item.coverPath, images),
        tone: cardTone(item.categoryName),
        reasons: item.reasons ?? [],
        hiding: false,
      };
    });
}

function preferredCampusId(catalog: SchoolCatalogView) {
  const saved = pref.read();
  return catalog.campuses.some((item) => item.id === saved.campusId)
    ? saved.campusId
    : catalog.campuses[0]?.id || "cmp_xidian_south";
}

function homeChrome(catalog: SchoolCatalogView, campusId: string, plaza: Plaza) {
  return {
    campusId,
    plaza,
    locationLabel: campusById(catalog, campusId)?.name || campusName(catalog, campusId),
    schoolShortName: catalog.schoolShortName,
    searchPlaceholder:
      plaza === "want"
        ? "搜索求购：模电、实验箱、热水壶..."
        : "搜索在售闲置：模电、鼠标、充电宝...",
    emptyTitle: plaza === "want" ? "这一带暂时没有求购" : "这一带暂时没有在售闲置",
  };
}

Page({
  ...shell,
  data: {
    ...shell.data,
    ...homeChrome(getSchoolCatalog(), "cmp_xidian_south", plazaStore.read()),
    feed: [] as HomeTile[],
    skeletonTiles: SKELETON_TILES,
    verified: false,
    searching: true,
    searchPressed: false,
    feedError: false,
    rankingLabel: "为你推荐",
    rankingHint: "根据你的求购与近期关注排序",
    needWxProfile: false,
    wxProfileBusy: false,
    wxAvatarUrl: "",
    wxNicknameDraft: "",
  },
  onLoad() {
    shell.onLoad?.call(this);
    refresher = createAutoRefresh(() => {
      const plaza: Plaza = this.data.plaza === "want" ? "want" : "sell";
      return this.refreshFeed({ silent: feedCache[plaza].length > 0 });
    });
    unsubscribeSession = session.subscribe((state) => {
      this.setData({
        verified: state.profile?.campusStatus === "verified",
        needWxProfile: shouldPromptWxProfile(),
      });
      if (state.status === "ready") void refresher?.run(true);
      else if (state.status === "error") this.setData({ searching: false });
    });
  },
  onUnload() {
    refresher?.stop();
    refresher = undefined;
    unsubscribeSession?.();
    unsubscribeSession = undefined;
    shell.onUnload?.call(this);
  },
  onShow() {
    shell.onShow?.call(this);
    this.paint(getSchoolCatalog());
    void refreshSchoolCatalog().then((catalog) => this.paint(catalog));
    void refresher?.run(false);
    refresher?.start();
    const needWxProfile = shouldPromptWxProfile();
    this.setData({
      needWxProfile,
      wxAvatarUrl: needWxProfile ? readCachedAvatarUrl() : this.data.wxAvatarUrl,
    });
  },
  noop() {},
  onSkipWxProfile() {
    skipWxProfilePrompt();
    this.setData({ needWxProfile: false });
  },
  async onChooseWxAvatar(event: WechatMiniprogram.CustomEvent<{ avatarUrl?: string }>) {
    const localPath = String(event.detail?.avatarUrl || "").trim();
    if (!localPath) return;
    cacheAvatarUrl(localPath);
    this.setData({ wxAvatarUrl: localPath });
    try {
      const result = await saveProfileAvatar(localPath);
      if (!result.ok) {
        wx.showToast({ title: "头像上传失败，请重试", icon: "none" });
      }
    } catch {
      wx.showToast({ title: "头像上传失败，请重试", icon: "none" });
    }
  },
  onWxNicknameBlur(event: { detail: { value: string } }) {
    this.setData({ wxNicknameDraft: event.detail.value || "" });
  },
  async onSubmitWxProfile(event: { detail: { value?: { nickname?: string } } }) {
    if (this.data.wxProfileBusy) return;
    const nickname = String(event.detail?.value?.nickname ?? this.data.wxNicknameDraft ?? "").trim();
    if (!nickname) {
      wx.showToast({ title: "请填写或选用微信昵称", icon: "none" });
      return;
    }
    this.setData({ wxProfileBusy: true });
    try {
      const result = await saveProfileNickname(nickname);
      if (result.ok) {
        this.setData({ needWxProfile: false, wxNicknameDraft: result.nickname || nickname });
        wx.showToast({ title: "昵称已保存", icon: "success" });
        return;
      }
      wx.showToast({ title: "昵称无效，请换一个", icon: "none" });
    } catch {
      wx.showToast({ title: "保存失败，请稍后重试", icon: "none" });
    } finally {
      this.setData({ wxProfileBusy: false, needWxProfile: shouldPromptWxProfile() });
    }
  },
  onHide() {
    refresher?.stop();
    const dial = this.selectComponent("#plaza-fab") as { close?: () => void } | null;
    dial?.close?.();
  },
  onPullDownRefresh() {
    void finishPullDownRefresh(refresher?.run(true) ?? Promise.resolve());
  },
  paint(catalog: SchoolCatalogView) {
    const campusId = preferredCampusId(catalog);
    const plaza = plazaStore.read();
    const feed = feedCache[plaza];
    const verified = session.getState().profile?.campusStatus === "verified";
    this.setData({
      ...homeChrome(catalog, campusId, plaza),
      verified,
      feed,
      searching: feed.length === 0 && !feedLoaded[plaza],
      feedError: false,
    });
  },
  async refreshFeed(options?: { silent?: boolean }) {
    if (session.getState().status !== "ready") return false;
    const catalog = getSchoolCatalog();
    const plaza: Plaza = this.data.plaza === "want" ? "want" : "sell";
    const campus = campusName(catalog, this.data.campusId);
    const silent = options?.silent ?? feedCache[plaza].length > 0;
    if (!silent) this.setData({ searching: true });
    try {
      const result = await loadRecommendedFeed({
        plaza,
        campusCode: campus === "北校区" ? "north" : "south",
      });
      const feed = tilesFromCards(result.items, new Map());
      feedCache[plaza] = feed;
      feedLoaded[plaza] = true;
      if (this.data.plaza !== plaza) return true;
      const degradedCopy: Record<string, string> = {
        personalization_disabled: "个性化已关闭，当前按最新发布",
        cold_start: "多浏览或收藏几条后，推荐会更贴合",
        embedding_unavailable: "推荐服务暂时降级，当前按最新发布",
        embedding_index_warming: "推荐索引正在准备，当前按最新发布",
        profile_stale: "偏好画像正在更新，当前按最新发布",
      };
      this.setData({
        feed,
        searching: false,
        feedError: false,
        rankingLabel: result.ranking === "personalized" ? "为你推荐" : "最新发布",
        rankingHint:
          (result.degradedReason && degradedCopy[result.degradedReason]) ||
          "根据你的求购与近期关注排序",
      });
      const images = await resolveTempFileUrlMap(
        result.items.map((item) => item.coverPath),
        wx.cloud,
      );
      if (!images.size || this.data.plaza !== plaza) return true;
      const painted = tilesFromCards(result.items, images);
      feedCache[plaza] = painted;
      this.setData({ feed: painted });
    } catch {
      feedLoaded[plaza] = true;
      if (this.data.plaza === plaza) this.setData({ searching: false, feedError: true });
    }
    return true;
  },
  onPlaza(event: WechatMiniprogram.TouchEvent) {
    const plaza = String(event.currentTarget.dataset.plaza || "sell") === "want" ? "want" : "sell";
    if (plaza === this.data.plaza) return;
    plazaStore.write(plaza);
    const catalog = getSchoolCatalog();
    const feed = feedCache[plaza];
    this.setData({
      ...homeChrome(catalog, this.data.campusId, plaza),
      feed,
      searching: feed.length === 0 && !feedLoaded[plaza],
    });
    void refresher?.run(true);
  },
  onOpenSearch() {
    this.setData({ searchPressed: true });
    const plaza = this.data.plaza === "want" ? "want" : "sell";
    wx.navigateTo({
      url: `/pages/search/index?plaza=${plaza}`,
      complete: () => this.setData({ searchPressed: false }),
    });
  },
  onOpenSettings() {
    wx.switchTab({ url: "/pages/me/index" });
  },
  onOpenCard(event: { detail?: { id?: string } }) {
    const id = String(event.detail?.id || "");
    if (!id) return;
    const plaza = this.data.plaza === "want" ? "want" : "sell";
    wx.navigateTo({
      url: `/pages/listing-detail/index?id=${encodeURIComponent(id)}&plaza=${plaza}&source=feed`,
    });
  },
  async onHideCard(event: { detail?: { id?: string } }) {
    const id = String(event.detail?.id || "");
    if (!id) return;
    const plaza: Plaza = this.data.plaza === "want" ? "want" : "sell";
    const previous = [...this.data.feed] as HomeTile[];
    hiddenIds.add(id);
    const next = previous.filter((item) => item.id !== id);
    feedCache[plaza] = next;
    this.setData({ feed: next });
    try {
      await hideRecommendation(plaza, id);
      wx.showToast({ title: "已减少类似内容", icon: "none" });
    } catch {
      hiddenIds.delete(id);
      feedCache[plaza] = previous;
      if (this.data.plaza === plaza) this.setData({ feed: previous });
      wx.showToast({ title: "操作失败，请重试", icon: "none" });
    }
  },
  onFeedRetry() {
    void this.refreshFeed({ silent: false });
  },
  onFabSell() {
    wx.navigateTo({ url: "/pages/listing-editor/index?fresh=1" });
  },
  onFabWant() {
    wx.navigateTo({ url: "/pages/wanted-editor/index" });
  },
});
