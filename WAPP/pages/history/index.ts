import { resolveTempFileUrlMap } from "../../services/cloud-file";
import { ApiError } from "../../services/api/errors";
import { toRowProps } from "../../services/feed";
import { clearHistory, loadHistory } from "../../services/recommendation";

type HistoryItem = {
  id: string;
  title: string;
  price: string;
  location: string;
  image: string;
  availability: "active" | "unavailable";
  availabilityLabel: string;
  viewedLabel: string;
  lastViewedAt: number;
};

type HistoryGroup = { key: string; label: string; items: HistoryItem[] };

function dayKey(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
}

function dayLabel(timestamp: number): string {
  const date = new Date(timestamp);
  const today = new Date();
  const todayStart = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  const targetStart = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const delta = Math.round((todayStart - targetStart) / 86_400_000);
  if (delta === 0) return "今天";
  if (delta === 1) return "昨天";
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

function groupItems(items: HistoryItem[]): HistoryGroup[] {
  const groups = new Map<string, HistoryGroup>();
  for (const item of items) {
    const key = dayKey(item.lastViewedAt);
    const group = groups.get(key) ?? { key, label: dayLabel(item.lastViewedAt), items: [] };
    group.items.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

Page({
  data: {
    groups: [] as HistoryGroup[],
    loading: true,
    clearing: false,
    errorText: "",
    offline: false,
  },
  onShow() {
    void this.reload();
  },
  async reload() {
    this.setData({ loading: true, errorText: "", offline: false });
    try {
      const data = await loadHistory({ limit: 50 });
      const toItems = (images?: Map<string, string>) =>
        data.items.map((item) => {
          const row = toRowProps(
            {
              ...item,
              location: item.meetupNote || item.meetupSpotName || item.campusName,
            },
            images,
          );
          return {
            ...row,
            availability: item.availability,
            availabilityLabel: item.availability === "active" ? "仍在售" : "已不可用",
            viewedLabel:
              item.viewCount && item.viewCount > 1 ? `看过 ${item.viewCount} 次` : "看过",
            lastViewedAt: item.lastViewedAt ?? 0,
          };
        });
      this.setData({ groups: groupItems(toItems()), loading: false });
      const images = await resolveTempFileUrlMap(
        data.items.map((item) => item.coverPath),
        wx.cloud,
      );
      if (images.size) this.setData({ groups: groupItems(toItems(images)) });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({
        loading: false,
        groups: [],
        offline: failure.code === "OFFLINE" || failure.code === "NETWORK",
        errorText: failure.message,
      });
    }
  },
  onReload() {
    void this.reload();
  },
  onOpen(event: { detail?: { id?: string } }) {
    const id = String(event.detail?.id || "");
    let item: HistoryItem | undefined;
    for (const group of this.data.groups) {
      item = group.items.find((row) => row.id === id);
      if (item) break;
    }
    if (!item || item.availability !== "active") return;
    wx.navigateTo({
      url: `/pages/listing-detail/index?id=${encodeURIComponent(id)}&plaza=sell&source=history`,
    });
  },
  async onClear() {
    if (this.data.clearing || !this.data.groups.length) return;
    const confirmed = await new Promise<boolean>((resolve) => {
      wx.showModal({
        title: "清除全部足迹？",
        content: "这也会清除由浏览和搜索点击形成的推荐信号，收藏不会受到影响。",
        confirmText: "清除",
        confirmColor: "#BA1A1A",
        success: (result) => resolve(Boolean(result.confirm)),
        fail: () => resolve(false),
      });
    });
    if (!confirmed) return;
    this.setData({ clearing: true });
    try {
      await clearHistory();
      this.setData({ groups: [], clearing: false });
      wx.showToast({ title: "足迹已清除", icon: "none" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ clearing: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
});
