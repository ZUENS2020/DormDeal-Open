import { shellPage } from "../../utils/shell-page";
import { ApiError } from "../../services/api/errors";
import { displayUrlFor, resolveTempFileUrlMap } from "../../services/cloud-file";
import { getCachedThreads, seedContextFromThread } from "../../services/im-cache";
import {
  listChatThreads,
  peerCampusLabel,
  peerDisplayName,
  peerFallbackLabel,
} from "../../services/im-gateway";
import type { ImThreadCard, ImThreadListView } from "@dormdeal/contracts";
import { session } from "../../services/runtime";
import { createAutoRefresh, finishPullDownRefresh } from "../../utils/auto-refresh";
import { sessionWaitErrorMessage, waitForSessionReady } from "../../utils/wait-session";
import { profileOverviewRoute } from "../../services/profile-gateway";
import { listNotifications } from "../../services/notification-gateway";

const shell = shellPage("messages");

type ThreadRow = {
  contextId: string;
  listingTitle: string;
  peerNickname: string | null;
  peerName: string;
  peerAvatar: string;
  peerInitial: string;
  peerCampus: string;
  peerMeta: string;
  peerFallback: string;
  lastBody: string;
  myRole: "buyer" | "seller";
  locked: boolean;
  image: string;
  coverPath: string | null;
  card: ImThreadCard;
};

let refresher: ReturnType<typeof createAutoRefresh> | undefined;
let bootGeneration = 0;
let threadsGeneration = 0;

function toRows(data: ImThreadListView, images?: Map<string, string>): ThreadRow[] {
  return data.items.map((item: ImThreadCard) => {
    const peerName = peerDisplayName(item.peerNickname, item.kind, item.myRole, item.peerUserId);
    return {
      contextId: item.contextId,
      listingTitle: item.listingTitle,
      peerNickname: item.peerNickname,
      peerName,
      peerAvatar: item.peerAvatarPath ? displayUrlFor(item.peerAvatarPath, images) : "",
      peerInitial: Array.from(peerName)[0] || "同",
      peerCampus: peerCampusLabel(item.peerCampusStatus),
      peerMeta: item.peerCampusStatus === "verified" ? item.peerSchoolName?.trim() || "" : "",
      peerFallback: peerFallbackLabel(item.kind, item.myRole),
      lastBody: item.lastBody,
      myRole: item.myRole,
      locked: item.locked,
      coverPath: item.coverPath,
      image: displayUrlFor(item.coverPath, images),
      card: item,
    };
  });
}

Page({
  ...shell,
  data: {
    ...shell.data,
    loading: true,
    errorText: "",
    threads: [] as ThreadRow[],
    notificationUnread: 0,
  },
  onLoad() {
    shell.onLoad.call(this);
    const cached = getCachedThreads();
    if (cached?.items.length) {
      this.setData({ loading: false, threads: toRows(cached) });
    }
    refresher = createAutoRefresh(() => this.reload(true));
    void this.boot();
  },
  async boot() {
    const generation = ++bootGeneration;
    const outcome = await waitForSessionReady(session);
    if (generation !== bootGeneration) return;
    if (outcome !== "ready") {
      this.setData({
        loading: false,
        errorText: sessionWaitErrorMessage(outcome, session.getState().error?.message),
      });
      return;
    }
    void refresher?.run(true);
  },
  onShow() {
    shell.onShow.call(this);
    refresher?.start();
    if (session.getState().status === "ready") {
      void refresher?.run(false);
      void this.refreshNotificationUnread();
    } else {
      void this.boot();
    }
  },
  async refreshNotificationUnread() {
    try {
      const data = await listNotifications({ limit: 1 });
      if (data.unreadCount !== this.data.notificationUnread) {
        this.setData({ notificationUnread: data.unreadCount });
      }
    } catch {
      /* keep the inbox usable when the optional unread projection is unavailable */
    }
  },
  onOpenNotifications() {
    wx.navigateTo({ url: "/pages/notifications/index" });
  },
  onHide() {
    refresher?.stop();
  },
  onUnload() {
    shell.onUnload.call(this);
    bootGeneration += 1;
    threadsGeneration += 1;
    refresher?.stop();
    refresher = undefined;
  },
  onPullDownRefresh() {
    void finishPullDownRefresh(
      (async () => {
        if (session.getState().status !== "ready") {
          void session.refresh();
          await this.boot();
          return;
        }
        await this.reload(true);
      })(),
    );
  },
  onReload() {
    if (session.getState().status !== "ready") {
      void session.refresh();
      void this.boot();
      return;
    }
    void refresher?.run(true);
  },
  async reload(silent: boolean) {
    const generation = ++threadsGeneration;
    if (session.getState().status !== "ready") {
      // Never leave the inbox stuck on "正在读取会话".
      if (!this.data.threads.length) {
        this.setData({
          loading: false,
          errorText: this.data.errorText || "请先完成登录",
        });
      }
      return false;
    }
    const cached = getCachedThreads();
    if (!silent) {
      if (cached?.items.length)
        this.setData({ loading: false, errorText: "", threads: toRows(cached) });
      else this.setData({ loading: true, errorText: "" });
    }
    try {
      // The durable BFF already carries the latest preview. Keep the heavyweight
      // TIM SDK scoped to an opened chat instead of loading it for the inbox.
      const data = await listChatThreads({ fresh: true });
      if (generation !== threadsGeneration) return false;
      this.setData({ loading: false, errorText: "", threads: toRows(data) });
      void this.enrichImages(data, generation);
      return true;
    } catch (error) {
      if (generation !== threadsGeneration) return false;
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      if (silent && this.data.threads.length) return false;
      this.setData({
        loading: false,
        errorText: failure.message,
        threads: silent ? this.data.threads : [],
      });
      return false;
    }
  },
  async enrichImages(data: ImThreadListView, generation = threadsGeneration) {
    try {
      const images = await resolveTempFileUrlMap(
        data.items.reduce<(string | null)[]>((paths, item: ImThreadCard) => {
          paths.push(item.coverPath, item.peerAvatarPath);
          return paths;
        }, []),
        wx.cloud,
      );
      if (generation === threadsGeneration && images.size) {
        this.setData({ threads: toRows(data, images) });
      }
    } catch {
      /* cover previews are optional */
    }
  },
  onPeerAvatarError(event: WechatMiniprogram.CustomEvent) {
    const id = String(event.currentTarget.dataset.id || "");
    const failedAvatar = String(event.currentTarget.dataset.avatar || "");
    this.setData({
      threads: (this.data.threads as ThreadRow[]).map((row) =>
        row.contextId === id && row.peerAvatar === failedAvatar
          ? { ...row, peerAvatar: "" }
          : row,
      ),
    });
  },
  onOpenPeer(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id || "");
    const row = (this.data.threads as ThreadRow[]).find((item) => item.contextId === id);
    const url = profileOverviewRoute(row?.card.peerUserId);
    if (url) wx.navigateTo({ url });
  },
  onOpen(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id || "");
    if (!id) return;
    const row = (this.data.threads as ThreadRow[]).find((item) => item.contextId === id);
    if (row?.card) seedContextFromThread(row.card);
    wx.navigateTo({ url: `/pages/chat/index?contextId=${id}` });
  },
});
