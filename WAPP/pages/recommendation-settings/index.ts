import { ApiError } from "../../services/api/errors";
import {
  getRecommendationPreference,
  setRecommendationPreference,
} from "../../services/recommendation";

Page({
  data: {
    enabled: true,
    loading: true,
    saving: false,
    errorText: "",
    offline: false,
  },
  onLoad() {
    void this.load();
  },
  async load() {
    this.setData({ loading: true, errorText: "", offline: false });
    try {
      const preference = await getRecommendationPreference();
      this.setData({ enabled: preference.enabled, loading: false });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({
        loading: false,
        offline: failure.code === "OFFLINE" || failure.code === "NETWORK",
        errorText: failure.message,
      });
    }
  },
  onReload() {
    void this.load();
  },
  async onToggle(event: { detail: { value: boolean } }) {
    if (this.data.saving) return;
    const previous = this.data.enabled;
    const enabled = Boolean(event.detail.value);
    this.setData({ enabled, saving: true });
    try {
      const result = await setRecommendationPreference(enabled);
      this.setData({ enabled: result.enabled, saving: false });
      wx.showToast({ title: result.enabled ? "个性化推荐已开启" : "已改为最新发布", icon: "none" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ enabled: previous, saving: false });
      wx.showToast({ title: failure.message, icon: "none" });
    }
  },
});
