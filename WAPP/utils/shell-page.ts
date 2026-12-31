import { network } from "../services/runtime";
import { syncTabBar } from "./sync-tab";
import { ICONS } from "../design/icons";
import { createPlazaStore } from "../stores/plaza";
import { readNavChrome } from "./nav-chrome";

const subscriptions = new WeakMap<object, () => void>();
const plaza = createPlazaStore(wx);

export function shellPage(tab: "home" | "messages" | "me") {
  return {
    data: { icons: ICONS, pageState: "empty", checking: false, ...readNavChrome() },
    onLoad(this: WechatMiniprogram.Page.TrivialInstance) {
      this.setData(readNavChrome());
      subscriptions.set(
        this,
        network.subscribe((state) =>
          this.setData({ pageState: state === "offline" ? "offline" : "empty" }),
        ),
      );
    },
    onShow(this: WechatMiniprogram.Page.TrivialInstance) {
      syncTabBar(this, tab);
    },
    onReady(this: WechatMiniprogram.Page.TrivialInstance) {
      syncTabBar(this, tab);
    },
    onUnload(this: WechatMiniprogram.Page.TrivialInstance) {
      subscriptions.get(this)?.();
      subscriptions.delete(this);
    },
    async onRetry(this: WechatMiniprogram.Page.TrivialInstance) {
      if (this.data.checking) return;
      this.setData({ checking: true });
      try {
        const state = await network.refresh();
        if (state !== "online") wx.showToast({ title: "暂时无法连接，请检查网络", icon: "none" });
      } finally {
        this.setData({ checking: false });
      }
    },
    onWanted() {
      plaza.write("want");
      wx.switchTab({ url: "/pages/home/index" });
    },
    onPublish() {
      wx.navigateTo({ url: "/pages/listing-editor/index?fresh=1" });
    },
    onHome() {
      wx.switchTab({ url: "/pages/home/index" });
    },
    onSearch() {
      const currentPlaza = plaza.read();
      wx.navigateTo({ url: `/pages/search/index?plaza=${currentPlaza}` });
    },
    onListingEditor() {
      wx.navigateTo({ url: "/pages/listing-editor/index?fresh=1" });
    },
    onWantedEditor() {
      wx.navigateTo({ url: "/pages/wanted-editor/index" });
    },
  };
}
