import { PROFILE_ID_PATTERN, type PlazaCard, type ProfileView } from "@dormdeal/contracts";

import { displayUrlFor, resolveTempFileUrlMap } from "../../services/cloud-file";
import { loadProfileOverview } from "../../services/profile-gateway";
import { session } from "../../services/runtime";
import { sessionWaitErrorMessage, waitForSessionReady } from "../../utils/wait-session";

type ProfileTab = "listings" | "wanted";

function initialOf(name: string): string {
  return Array.from(name.trim() || "同")[0] || "同";
}

function locationOf(card: PlazaCard): string {
  return card.meetupNote || card.meetupSpotName || card.campusName || "";
}

function paintCards(items: PlazaCard[], urls: Map<string, string>) {
  return items.map((item) => ({
    id: item.id,
    title: item.title,
    price: item.price,
    location: locationOf(item),
    image: item.coverPath ? displayUrlFor(item.coverPath, urls) : "",
  }));
}

Page({
  requestGeneration: 0,
  disposed: false,
  data: {
    profileId: "",
    loading: true,
    errorText: "",
    tab: "listings" as ProfileTab,
    profile: null as ProfileView | null,
    nickname: "校园同学",
    initial: "同",
    avatarUrl: "",
    campusLabel: "未认证",
    schoolName: "",
    listings: [] as ReturnType<typeof paintCards>,
    wanted: [] as ReturnType<typeof paintCards>,
    listingsNextOffset: null as number | null,
    wantedNextOffset: null as number | null,
    loadingMore: false,
  },
  async onLoad(options: Record<string, string | undefined>) {
    const profileId = options.profileId?.trim() ?? "";
    if (!PROFILE_ID_PATTERN.test(profileId)) {
      this.setData({ loading: false, errorText: "用户不存在" });
      return;
    }
    this.disposed = false;
    this.setData({ profileId });
    await this.reload();
  },
  onUnload() {
    this.disposed = true;
    this.requestGeneration += 1;
  },
  onAvatarError() {
    this.setData({ avatarUrl: "" });
  },
  onPullDownRefresh() {
    void this.reload().finally(() => wx.stopPullDownRefresh());
  },
  onReload() {
    void this.reload();
  },
  async reload() {
    const profileId = this.data.profileId;
    if (!profileId) return;
    const generation = ++this.requestGeneration;
    this.setData({ loading: true, loadingMore: false, errorText: "" });
    try {
      if (session.getState().status === "error") void session.refresh();
      const outcome = await waitForSessionReady(session);
      if (this.disposed || generation !== this.requestGeneration) return;
      if (outcome !== "ready") {
        this.setData({
          loading: false,
          errorText: sessionWaitErrorMessage(outcome, session.getState().error?.message),
        });
        return;
      }
      const data = await loadProfileOverview(profileId, {
        listingsOffset: 0,
        wantedOffset: 0,
        limit: 30,
      });
      const paths = [
        data.profile.avatarPath,
        ...data.listings.map((item) => item.coverPath),
        ...data.wanted.map((item) => item.coverPath),
      ];
      const urls = await resolveTempFileUrlMap(paths, wx.cloud);
      if (this.disposed || generation !== this.requestGeneration) return;
      const nickname = data.profile.nickname?.trim() || "校园同学";
      this.setData({
        loading: false,
        profile: data.profile,
        nickname,
        initial: initialOf(nickname),
        avatarUrl: data.profile.avatarPath ? urls.get(data.profile.avatarPath) || "" : "",
        campusLabel:
          data.profile.campusStatus === "verified"
            ? "校园认证"
            : data.profile.campusStatus === "pending"
              ? "认证中"
              : "未认证",
        schoolName:
          data.profile.isSelf || data.profile.campusStatus === "verified"
            ? data.profile.schoolName || ""
            : "",
        listings: paintCards(data.listings, urls),
        wanted: paintCards(data.wanted, urls),
        listingsNextOffset: data.listingsNextOffset,
        wantedNextOffset: data.wantedNextOffset,
      });
    } catch {
      if (this.disposed || generation !== this.requestGeneration) return;
      this.setData({ loading: false, errorText: "暂时无法读取用户资料" });
    }
  },
  async onLoadMore() {
    if (this.data.loading || this.data.loadingMore || this.disposed) return;
    const profileId = this.data.profileId;
    const tab = this.data.tab;
    const offset = tab === "listings" ? this.data.listingsNextOffset : this.data.wantedNextOffset;
    if (!profileId || offset === null) return;
    const generation = this.requestGeneration;
    this.setData({ loadingMore: true });
    try {
      const data = await loadProfileOverview(profileId, {
        listingsOffset: tab === "listings" ? offset : 0,
        wantedOffset: tab === "wanted" ? offset : 0,
        limit: 30,
      });
      const items = tab === "listings" ? data.listings : data.wanted;
      const urls = await resolveTempFileUrlMap(
        items.map((item) => item.coverPath),
        wx.cloud,
      );
      if (this.disposed || generation !== this.requestGeneration) return;
      if (tab === "listings") {
        const existing = new Set(this.data.listings.map((item) => item.id));
        this.setData({
          listings: [
            ...this.data.listings,
            ...paintCards(data.listings, urls).filter((item) => !existing.has(item.id)),
          ],
          listingsNextOffset: data.listingsNextOffset,
        });
      } else {
        const existing = new Set(this.data.wanted.map((item) => item.id));
        this.setData({
          wanted: [
            ...this.data.wanted,
            ...paintCards(data.wanted, urls).filter((item) => !existing.has(item.id)),
          ],
          wantedNextOffset: data.wantedNextOffset,
        });
      }
    } catch {
      if (this.disposed || generation !== this.requestGeneration) return;
      wx.showToast({ title: "暂时无法加载更多", icon: "none" });
    } finally {
      if (!this.disposed && generation === this.requestGeneration)
        this.setData({ loadingMore: false });
    }
  },
  onTab(event: WechatMiniprogram.TouchEvent) {
    const tab = event.currentTarget.dataset.tab;
    if (tab === "listings" || tab === "wanted") this.setData({ tab });
  },
  onOpen(event: WechatMiniprogram.CustomEvent<{ id: string }>) {
    const id = event.detail?.id || String(event.currentTarget.dataset.id || "");
    if (!id) return;
    const plaza = this.data.tab === "wanted" ? "want" : "sell";
    wx.navigateTo({ url: `/pages/listing-detail/index?id=${id}&plaza=${plaza}` });
  },
});
