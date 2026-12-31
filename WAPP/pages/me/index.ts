import { shellPage } from "../../utils/shell-page";
import { api, session } from "../../services/runtime";
import { profileOverviewRoute } from "../../services/profile-gateway";
import { ApiError } from "../../services/api/errors";
import { getSchoolCatalog, loadSchoolCatalog, refreshSchoolCatalog } from "../../services/catalog";
import { createSchoolPrefStore } from "../../stores/school-pref";
import { loadMeSnapshot } from "../../services/listing-gateway";
import { createAutoRefresh, finishPullDownRefresh } from "../../utils/auto-refresh";
import { PILOT_SCHOOL_CATALOG, campusById, type SchoolCatalogView } from "@dormdeal/contracts";
import {
  cacheAvatarUrl,
  readCachedAvatarUrl,
  resolveCurrentAvatarUrl,
  saveProfileAvatar,
  saveProfileNickname,
} from "../../utils/wx-profile";

const shell = shellPage("me");
const pref = createSchoolPrefStore(wx);
let unsubscribe: (() => void) | undefined;
let refresher: ReturnType<typeof createAutoRefresh> | undefined;
const campusLabel: Record<string, string> = {
  unverified: "未认证",
  pending: "审核中",
  verified: "已认证",
  expired: "已过期",
  rejected: "未通过",
};

Page({
  ...shell,
  onNotificationSettings() {
    wx.navigateTo({ url: "/pages/notification-settings/index" });
  },
  data: {
    ...shell.data,
    sessionStatus: "anonymous",
    nickname: "",
    nicknameDraft: "",
    avatarUrl: "",
    avatarSaving: false,
    campus: "未认证",
    schoolName: PILOT_SCHOOL_CATALOG.schoolName,
    schoolShortName: PILOT_SCHOOL_CATALOG.schoolShortName,
    campuses: [] as { id: string; name: string }[],
    campusId: "cmp_xidian_south",
    locationLabel: "未选择校区",
    profileId: "",
    editing: false,
    saving: false,
    cloudHint: "正在连接校园身份",
    campusActionTitle: "去校园 IDS 认证",
    campusAuthHint: "请用微信内置浏览器打开链接，不要用小程序网页打开学校登录页。",
    campusStarting: false,
    verified: false,
    stats: { selling: 0, drafts: 0, wanted: 0, saved: 0, history: 0 },
  },
  onLoad() {
    shell.onLoad?.call(this);
    refresher = createAutoRefresh(async () => {
      this.paintLocation(getSchoolCatalog());
      void loadSchoolCatalog().then((catalog) => this.paintLocation(catalog));
      if (session.getState().status !== "ready") return false;
      await this.refreshInventory(false);
    });
    unsubscribe = session.subscribe((state) => {
      const profile = state.profile;
      const hint =
        state.error?.code === "UNAUTHENTICATED"
          ? "微信身份未就绪，请重新进入小程序"
          : state.status === "ready"
            ? profile?.schoolName || PILOT_SCHOOL_CATALOG.schoolName
            : state.error?.message || "正在恢复会话";
      const verified = profile?.campusStatus === "verified";
      const schoolShortName = profile?.schoolName
        ? this.data.schoolShortName
        : PILOT_SCHOOL_CATALOG.schoolShortName;
      const next = {
        sessionStatus: state.status,
        nickname: profile?.nickname || "",
        campus: campusLabel[profile?.campusStatus || "unverified"] || "未认证",
        schoolName: profile?.schoolName || PILOT_SCHOOL_CATALOG.schoolName,
        profileId: profile?.profileId || "",
        cloudHint: hint,
        verified,
        campusActionTitle: verified
          ? `${schoolShortName}已认证 · 解绑`
          : `去${schoolShortName} IDS 认证`,
        campusAuthHint: verified
          ? "解绑需再次登录 IDS。广场不展示学号、工号或姓名。"
          : "请用微信内置浏览器打开链接，不要用小程序网页打开学校登录页。",
      };
      if (
        this.data.sessionStatus !== next.sessionStatus ||
        this.data.nickname !== next.nickname ||
        this.data.campus !== next.campus ||
        this.data.schoolName !== next.schoolName ||
        this.data.profileId !== next.profileId ||
        this.data.cloudHint !== next.cloudHint ||
        this.data.verified !== next.verified ||
        this.data.campusActionTitle !== next.campusActionTitle ||
        this.data.campusAuthHint !== next.campusAuthHint
      ) {
        this.setData(next);
      }
      if (state.status === "ready") {
        void refresher?.run(true);
        void this.refreshAvatar();
      }
    });
    void session.refresh();
  },
  onShow() {
    shell.onShow?.call(this);
    this.paintLocation(getSchoolCatalog());
    if (!this.data.avatarSaving) this.setData({ avatarUrl: readCachedAvatarUrl() });
    void this.refreshAvatar();
    void refresher?.run(false);
    refresher?.start();
  },
  async refreshAvatar() {
    if (this.data.avatarSaving) return;
    const previousAvatar = this.data.avatarUrl;
    const avatarUrl = await resolveCurrentAvatarUrl();
    if (
      !this.data.avatarSaving &&
      this.data.avatarUrl === previousAvatar &&
      avatarUrl !== previousAvatar
    ) {
      this.setData({ avatarUrl });
    }
  },
  onHide() {
    refresher?.stop();
  },
  onPullDownRefresh() {
    void finishPullDownRefresh(
      (async () => {
        this.paintLocation(await refreshSchoolCatalog());
        if (session.getState().status === "ready") await this.refreshInventory(true);
      })(),
    );
  },
  async refreshInventory(fresh = false) {
    try {
      const snapshot = await loadMeSnapshot({ fresh });
      const stats = {
        selling: snapshot.listings.selling,
        drafts: snapshot.listings.drafts,
        wanted: snapshot.wanted.open,
        saved: snapshot.favorites,
        history: snapshot.history,
      };
      if (
        stats.selling === this.data.stats.selling &&
        stats.drafts === this.data.stats.drafts &&
        stats.wanted === this.data.stats.wanted &&
        stats.saved === this.data.stats.saved &&
        stats.history === this.data.stats.history
      ) {
        return;
      }
      this.setData({ stats });
    } catch {
      /* keep last counts so a failed refresh does not blank the ledger */
    }
  },
  paintLocation(catalog: SchoolCatalogView) {
    const saved = pref.read();
    const campusId = catalog.campuses.some((item) => item.id === saved.campusId)
      ? saved.campusId
      : catalog.campuses[0]?.id || "";
    const campus = campusById(catalog, campusId);
    const next = {
      campuses: catalog.campuses.map((item) => ({ id: item.id, name: item.name })),
      campusId,
      schoolShortName: catalog.schoolShortName,
      schoolName: catalog.schoolName,
      locationLabel: campus?.name || "未选择校区",
    };
    if (
      this.data.campusId === next.campusId &&
      this.data.campuses.length === next.campuses.length &&
      this.data.schoolShortName === next.schoolShortName &&
      this.data.schoolName === next.schoolName &&
      this.data.locationLabel === next.locationLabel
    ) {
      return;
    }
    this.setData(next);
  },
  onUnload() {
    refresher?.stop();
    refresher = undefined;
    unsubscribe?.();
    unsubscribe = undefined;
    shell.onUnload?.call(this);
  },
  onCampus(event: WechatMiniprogram.TouchEvent) {
    const campusId = String(event.currentTarget.dataset.id || "");
    if (!campusId || campusId === this.data.campusId) return;
    pref.write({ campusId, buildingGroupId: null });
    this.paintLocation(getSchoolCatalog());
  },
  onOpenProfile() {
    const url = profileOverviewRoute(this.data.profileId);
    if (this.data.sessionStatus !== "ready" || !url) {
      wx.showToast({ title: "请先登录", icon: "none" });
      return;
    }
    wx.navigateTo({ url });
  },
  onOpenSelling() {
    wx.navigateTo({ url: "/pages/my-listings/index?tab=selling" });
  },
  onOpenDrafts() {
    wx.navigateTo({ url: "/pages/my-listings/index?tab=drafts" });
  },
  onOpenWanted() {
    wx.navigateTo({ url: "/pages/my-wanted/index" });
  },
  onOpenFavorites() {
    wx.navigateTo({ url: "/pages/favorites/index" });
  },
  onOpenHistory() {
    wx.navigateTo({ url: "/pages/history/index" });
  },
  onOpenRecommendationSettings() {
    wx.navigateTo({ url: "/pages/recommendation-settings/index" });
  },
  onPublishNew() {
    wx.navigateTo({ url: "/pages/listing-editor/index?fresh=1" });
  },
  onWantedNew() {
    wx.navigateTo({ url: "/pages/wanted-editor/index" });
  },
  onEditNickname() {
    this.setData({ editing: true, nicknameDraft: this.data.nickname });
  },
  async onChooseAvatar(event: WechatMiniprogram.CustomEvent<{ avatarUrl?: string }>) {
    const localPath = String(event.detail?.avatarUrl || "").trim();
    if (!localPath || this.data.avatarSaving) return;
    if (this.data.sessionStatus !== "ready") {
      wx.showToast({ title: "请先登录", icon: "none" });
      return;
    }
    const previousAvatar = this.data.avatarUrl;
    this.setData({ avatarUrl: localPath, avatarSaving: true });
    try {
      const result = await saveProfileAvatar(localPath);
      if (!result.ok) throw new Error("avatar_save_failed");
      cacheAvatarUrl(localPath);
      wx.showToast({ title: "头像已更新", icon: "success" });
    } catch {
      this.setData({ avatarUrl: previousAvatar });
      wx.showToast({ title: "头像上传失败，请重试", icon: "none" });
    } finally {
      this.setData({ avatarSaving: false });
    }
  },
  onNicknameInput(event: { detail: { value: string } }) {
    this.setData({ nicknameDraft: event.detail.value });
  },
  onCancelEdit() {
    this.setData({ editing: false });
  },
  async onSaveNicknameForm(event: { detail: { value?: { nickname?: string } } }) {
    if (this.data.saving) return;
    const nickname = String(event.detail?.value?.nickname ?? this.data.nicknameDraft ?? "").trim();
    if (!nickname) {
      wx.showToast({ title: "请填写昵称", icon: "none" });
      return;
    }
    this.setData({ saving: true, nicknameDraft: nickname });
    try {
      const result = await saveProfileNickname(nickname);
      if (!result.ok) {
        wx.showToast({ title: "请填写昵称", icon: "none" });
        return;
      }
      this.setData({ nickname: result.nickname || nickname, editing: false });
      wx.showToast({ title: "昵称已保存", icon: "success" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      wx.showToast({
        title: failure.code === "NOT_IMPLEMENTED" ? "云能力尚未接通" : failure.message,
        icon: "none",
      });
    } finally {
      this.setData({ saving: false });
    }
  },
  async onCampusAuth() {
    if (this.data.campusStarting) return;
    if (this.data.sessionStatus !== "ready") {
      wx.showToast({ title: "请先登录", icon: "none" });
      return;
    }
    this.setData({ campusStarting: true });
    try {
      const data = await api.request(
        "campus.ids.start",
        { intent: this.data.verified ? "unbind" : "bind" },
        {
          decode: (value) => {
            if (
              !value ||
              typeof value !== "object" ||
              !("url" in value) ||
              typeof value.url !== "string"
            ) {
              throw new ApiError("INVALID_RESPONSE");
            }
            return value as { url: string; expiresAt: string };
          },
        },
      );
      await new Promise<void>((resolve, reject) => {
        wx.setClipboardData({
          data: data.url,
          success: () => resolve(),
          fail: () => reject(new ApiError("NETWORK")),
        });
      });
      wx.showModal({
        title: this.data.verified ? "解绑需再登 IDS" : `去${this.data.schoolShortName} IDS 认证`,
        content:
          "链接已复制。请到微信内置浏览器或系统浏览器粘贴打开。不要用小程序网页打开学校登录页。",
        showCancel: false,
      });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      const title =
        failure.code === "NOT_IMPLEMENTED" || failure.code === "INTERNAL"
          ? "认证服务尚未接通"
          : failure.message;
      wx.showToast({ title, icon: "none" });
    } finally {
      this.setData({ campusStarting: false });
    }
  },
});
