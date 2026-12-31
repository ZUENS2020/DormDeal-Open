import type { WantedMineBucket } from "@dormdeal/contracts";
import { resolveTempFileUrlMap } from "../../services/cloud-file";
import { toRowProps } from "../../services/feed";
import { listMyWanted } from "../../services/wanted-gateway";
import { wantedStatusLabel } from "../../services/listing-gateway";
import { ApiError } from "../../services/api/errors";
import { session } from "../../services/runtime";
import { createAutoRefresh, finishPullDownRefresh } from "../../utils/auto-refresh";

type WantedItem = {
  id: string;
  title: string;
  price: string;
  location: string;
  statusLabel: string;
  image: string;
};

let refresher: ReturnType<typeof createAutoRefresh> | undefined;

Page({
  data: {
    tab: "open" as WantedMineBucket,
    counts: { open: 0, closed: 0 },
    items: [] as WantedItem[],
    loading: true,
    errorText: "",
    emptyTitle: "还没有求购",
    emptyDescription: "写一条预算和校区，广场里的人就能看到。",
  },
  onLoad() {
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
    const tab = String(event.currentTarget.dataset.id || "") as WantedMineBucket;
    if (tab !== "open" && tab !== "closed") return;
    if (tab === this.data.tab) return;
    this.setData({
      tab,
      items: [],
      loading: true,
      errorText: "",
      emptyTitle: tab === "open" ? "还没有求购" : "还没有结束的求购",
      emptyDescription: tab === "open" ? "写一条预算和校区，广场里的人就能看到。" : "关闭或过期的求购会出现在这里。",
    });
    void this.reload({ silent: false });
  },
  onReload() {
    void this.reload({ silent: false });
  },
  onEmptyAction() {
    if (this.data.tab !== "open") return;
    wx.navigateTo({ url: "/pages/wanted-editor/index" });
  },
  async reload(options?: { silent?: boolean; fresh?: boolean }) {
    const silent = Boolean(options?.silent && this.data.items.length);
    if (!silent) this.setData({ loading: true, errorText: "" });
    try {
      if (session.getState().status !== "ready") {
        throw new ApiError("UNAUTHENTICATED");
      }
      const data = await listMyWanted(this.data.tab, { fresh: options?.fresh });
      const toItems = (images?: Map<string, string>) =>
        data.items.map((item) => {
          const row = toRowProps(
            { ...item, title: item.title || "未命名求购", hint: wantedStatusLabel(item.status) },
            images,
          );
          return { ...row, statusLabel: row.hint };
        });
      this.setData({
        loading: false,
        errorText: "",
        counts: data.counts,
        items: toItems(),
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
    if (!id) return;
    wx.navigateTo({ url: `/pages/listing-detail/index?id=${id}&plaza=want` });
  },
});
