import type { ListingMineBucket } from "@dormdeal/contracts";
import { resolveTempFileUrlMap } from "../../services/cloud-file";
import { toRowProps } from "../../services/feed";
import { listMine, listingStatusLabel, removeListing, isOpenDraftStatus } from "../../services/listing-gateway";
import { ApiError } from "../../services/api/errors";
import { createAutoRefresh, finishPullDownRefresh } from "../../utils/auto-refresh";

type InventoryItem = {
  id: string;
  title: string;
  price: string;
  location: string;
  statusLabel: string;
  image: string;
  version: number;
  canEdit: boolean;
  canRemove: boolean;
  canAppeal: boolean;
};

const TABS: Array<{ id: ListingMineBucket; label: string }> = [
  { id: "selling", label: "在售" },
  { id: "drafts", label: "草稿" },
  { id: "ended", label: "已结束" },
];

let refresher: ReturnType<typeof createAutoRefresh> | undefined;

function emptyCopy(tab: ListingMineBucket) {
  if (tab === "drafts") {
    return {
      emptyTitle: "没有未发完的草稿",
      emptyDescription: "中途退出的发布会留在这里，不会和在售帖混在一起。",
      emptyAction: "发布新闲置",
    };
  }
  if (tab === "ended") {
    return {
      emptyTitle: "还没有下架或卖出的帖",
      emptyDescription: "成交和下架之后会出现在这里。",
      emptyAction: "",
    };
  }
  return {
    emptyTitle: "还没有在售闲置",
    emptyDescription: "发布后会先出现在这里，也能从这里下架。",
    emptyAction: "发布新闲置",
  };
}

Page({
  data: {
    tab: "selling" as ListingMineBucket,
    tabs: TABS.map((item) => ({ ...item, count: 0 })),
    items: [] as InventoryItem[],
    loading: true,
    checking: false,
    pageState: "empty",
    errorText: "",
    emptyTitle: "",
    emptyDescription: "",
    emptyAction: "",
  },
  onLoad(options: Record<string, string | undefined>) {
    const tab = options.tab === "drafts" || options.tab === "ended" ? options.tab : "selling";
    this.setData({ tab, ...emptyCopy(tab) });
    refresher = createAutoRefresh(() => this.reload({ silent: this.data.items.length > 0 }));
  },
  onShow() {
    void refresher?.run(false);
    refresher?.start();
  },
  onHide() {
    refresher?.stop();
  },
  onUnload() {
    refresher?.stop();
    refresher = undefined;
  },
  onPullDownRefresh() {
    void finishPullDownRefresh(this.reload({ silent: true, fresh: true }));
  },
  onTab(event: WechatMiniprogram.TouchEvent) {
    const tab = String(event.currentTarget.dataset.id || "") as ListingMineBucket;
    if (tab !== "selling" && tab !== "drafts" && tab !== "ended") return;
    if (tab === this.data.tab) return;
    this.setData({ tab, items: [], loading: true, errorText: "", ...emptyCopy(tab) });
    void this.reload({ silent: false });
  },
  onReload() {
    void this.reload({ silent: false });
  },
  onEmptyAction() {
    if (!this.data.emptyAction) return;
    wx.navigateTo({ url: "/pages/listing-editor/index?fresh=1" });
  },
  async reload(options?: { silent?: boolean; fresh?: boolean }) {
    const silent = Boolean(options?.silent && this.data.items.length);
    if (!silent) this.setData({ loading: true, errorText: "" });
    try {
      const data = await listMine(this.data.tab, { fresh: options?.fresh });
      const toItems = (images?: Map<string, string>) =>
        data.items.map((item) => {
          const row = toRowProps(
            { ...item, title: item.title || "未命名闲置", hint: listingStatusLabel(item.status) },
            images,
          );
          return {
            ...row,
            statusLabel: row.hint,
            canEdit: isOpenDraftStatus(item.status),
            canRemove: item.status === "active" || item.status === "reserved" || item.status === "moderation_pending",
            canAppeal: item.status === "needs_edit" || item.status === "blocked",
          };
        });
      this.setData({
        loading: false,
        errorText: "",
        items: toItems(),
        tabs: TABS.map((item) => ({ ...item, count: data.counts[item.id] })),
        ...emptyCopy(this.data.tab),
      });
      const images = await resolveTempFileUrlMap(
        data.items.map((item) => item.coverFileID),
        wx.cloud,
      );
      if (images.size) this.setData({ items: toItems(images) });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      if (silent) {
        this.setData({ loading: false });
        return;
      }
      this.setData({
        loading: false,
        items: [],
        errorText: failure.code === "UNAUTHENTICATED" ? "微信身份未就绪，请重新进入小程序" : failure.message,
      });
    }
  },
  onOpen(event: { detail: { id: string } }) {
    const id = event.detail.id;
    const item = this.data.items.find((row) => row.id === id);
    if (!item) return;
    if (item.canEdit) {
      wx.navigateTo({ url: `/pages/listing-editor/index?listingId=${id}` });
      return;
    }
    wx.navigateTo({ url: `/pages/listing-detail/index?id=${id}&plaza=sell` });
  },
  onEdit(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id || "");
    if (!id) return;
    wx.navigateTo({ url: `/pages/listing-editor/index?listingId=${id}` });
  },
  onAppeal(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id || "");
    const version = Number(event.currentTarget.dataset.version || 0);
    if (!id || !version) return;
    wx.navigateTo({
      url: `/pages/appeal/index?listingId=${encodeURIComponent(id)}&version=${version}`,
    });
  },
  async onRemove(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id || "");
    const version = Number(event.currentTarget.dataset.version || 0);
    if (!id || !version) return;
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: "下架这条闲置？",
        content: "下架后广场里看不到，仍可在「已结束」里查看。",
        confirmText: "下架",
        success: (res) => resolve(Boolean(res.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    try {
      await removeListing(id, version);
      wx.showToast({ title: "已下架", icon: "none" });
      await this.reload({ silent: true });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
});
