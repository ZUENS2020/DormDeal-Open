import type { NotificationItem, NotificationTarget } from "@dormdeal/contracts";

import { ApiError } from "../../services/api/errors";
import {
  listNotifications,
  readAllNotifications,
  readNotification,
} from "../../services/notification-gateway";
import { session } from "../../services/runtime";
import { waitForSessionReady } from "../../utils/wait-session";

type Row = NotificationItem & { timeLabel: string; unread: boolean };

function timeLabel(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const hm = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  return sameDay ? hm : `${date.getMonth() + 1}月${date.getDate()}日 ${hm}`;
}

function rowOf(item: NotificationItem): Row {
  return { ...item, timeLabel: timeLabel(item.createdAt), unread: item.readAt === null };
}

function openTarget(target: NotificationTarget): void {
  const id = target.id ? encodeURIComponent(target.id) : "";
  if (target.type === "deal" && id) wx.navigateTo({ url: `/pages/deal/index?dealId=${id}` });
  else if (target.type === "chat" && id)
    wx.navigateTo({ url: `/pages/chat/index?contextId=${id}` });
  else if (target.type === "listing" && id)
    wx.navigateTo({ url: `/pages/listing-detail/index?id=${id}&plaza=sell` });
  else if (target.type === "wanted" && id)
    wx.navigateTo({ url: `/pages/listing-detail/index?id=${id}&plaza=want` });
  else if (target.type === "profile" && id)
    wx.navigateTo({ url: `/pages/user-profile/index?profileId=${id}` });
  else if (target.type === "appeal" && id)
    wx.navigateTo({ url: `/pages/appeal/index?listingId=${id}` });
  else if (target.type === "verification") wx.switchTab({ url: "/pages/me/index" });
}

Page({
  data: {
    loading: true,
    loadingMore: false,
    errorText: "",
    items: [] as Row[],
    nextCursor: null as string | null,
    unreadCount: 0,
    readingAll: false,
  },
  onSettings() {
    wx.navigateTo({ url: "/pages/notification-settings/index" });
  },
  async onLoad() {
    const outcome = await waitForSessionReady(session);
    if (outcome !== "ready") {
      this.setData({ loading: false, errorText: "暂时无法读取通知" });
      return;
    }
    await this.reload();
  },
  onPullDownRefresh() {
    void this.reload().finally(() => wx.stopPullDownRefresh());
  },
  onReachBottom() {
    if (this.data.nextCursor && !this.data.loadingMore) void this.loadMore();
  },
  onReload() {
    void this.reload();
  },
  async reload() {
    this.setData({ loading: true, errorText: "" });
    try {
      const data = await listNotifications({ limit: 20 });
      this.setData({
        loading: false,
        items: data.items.map(rowOf),
        nextCursor: data.nextCursor,
        unreadCount: data.unreadCount,
      });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ loading: false, errorText: failure.message });
    }
  },
  async loadMore() {
    const cursor = this.data.nextCursor;
    if (!cursor) return;
    this.setData({ loadingMore: true });
    try {
      const data = await listNotifications({ cursor, limit: 20 });
      const seen = new Set((this.data.items as Row[]).map((item) => item.notificationId));
      this.setData({
        items: [
          ...(this.data.items as Row[]),
          ...data.items.filter((item) => !seen.has(item.notificationId)).map(rowOf),
        ],
        nextCursor: data.nextCursor,
        unreadCount: data.unreadCount,
      });
    } catch {
      wx.showToast({ title: "加载更多失败", icon: "none" });
    } finally {
      this.setData({ loadingMore: false });
    }
  },
  async onReadAll() {
    if (this.data.readingAll || this.data.unreadCount === 0) return;
    this.setData({ readingAll: true });
    try {
      const result = await readAllNotifications();
      const readAt = new Date().toISOString();
      this.setData({
        unreadCount: result.unreadCount,
        items: (this.data.items as Row[]).map((item) =>
          item.unread ? { ...item, unread: false, readAt } : item,
        ),
      });
    } catch {
      wx.showToast({ title: "操作失败，请重试", icon: "none" });
    } finally {
      this.setData({ readingAll: false });
    }
  },
  async onOpen(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id || "");
    const item = (this.data.items as Row[]).find((row) => row.notificationId === id);
    if (!item) return;
    if (item.unread) {
      try {
        const result = await readNotification(item.notificationId);
        this.setData({
          unreadCount: result.unreadCount,
          items: (this.data.items as Row[]).map((row) =>
            row.notificationId === id
              ? { ...row, unread: false, readAt: new Date().toISOString() }
              : row,
          ),
        });
      } catch {
        wx.showToast({ title: "标记已读失败", icon: "none" });
        return;
      }
    }
    openTarget(item.target);
  },
});
