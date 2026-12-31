import { resolveTempFileUrlMap } from "../../services/cloud-file";
import { ApiError } from "../../services/api/errors";
import { toRowProps } from "../../services/feed";
import { loadFavorites, setFavorite } from "../../services/recommendation";

type FavoriteItem = {
  id: string;
  title: string;
  price: string;
  location: string;
  image: string;
  availability: "active" | "unavailable";
  availabilityLabel: string;
  removing: boolean;
};

Page({
  data: {
    items: [] as FavoriteItem[],
    loading: true,
    errorText: "",
    offline: false,
  },
  onShow() {
    void this.reload();
  },
  async reload() {
    this.setData({ loading: true, errorText: "", offline: false });
    try {
      const data = await loadFavorites({ limit: 50 });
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
            removing: false,
          };
        });
      this.setData({ items: toItems(), loading: false });
      const images = await resolveTempFileUrlMap(
        data.items.map((item) => item.coverPath),
        wx.cloud,
      );
      if (images.size) this.setData({ items: toItems(images) });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({
        loading: false,
        items: [],
        offline: failure.code === "OFFLINE" || failure.code === "NETWORK",
        errorText: failure.message,
      });
    }
  },
  onReload() {
    void this.reload();
  },
  onHome() {
    wx.switchTab({ url: "/pages/home/index" });
  },
  onOpen(event: { detail?: { id?: string } }) {
    const id = String(event.detail?.id || "");
    const item = this.data.items.find((row) => row.id === id);
    if (!item || item.availability !== "active") return;
    wx.navigateTo({
      url: `/pages/listing-detail/index?id=${encodeURIComponent(id)}&plaza=sell&source=favorite`,
    });
  },
  async onRemove(event: WechatMiniprogram.TouchEvent) {
    const id = String(event.currentTarget.dataset.id || "");
    const current = this.data.items.find((item) => item.id === id);
    if (!current || current.removing) return;
    const previous = [...this.data.items] as FavoriteItem[];
    this.setData({ items: previous.filter((item) => item.id !== id) });
    try {
      await setFavorite(id, false);
      wx.showToast({ title: "已取消收藏", icon: "none" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ items: previous });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
});
