import { ICONS } from "../design/icons";

const ROUTES: Record<string, string> = {
  home: "/pages/home/index",
  messages: "/pages/messages/index",
  me: "/pages/me/index",
};

let tabLock = false;

Component({
  data: {
    value: "home",
    accent: "#BD5338",
    muted: "#8C887F",
    icons: ICONS,
    items: [
      { value: "home", label: "首页", icon: ICONS.home },
      { value: "messages", label: "消息", icon: ICONS.messages },
      { value: "me", label: "我的", icon: ICONS.me },
    ],
  },
  methods: {
    onSelect(event: WechatMiniprogram.TouchEvent) {
      const value = String(event.currentTarget.dataset.value || "");
      this.onChange({ detail: { value } } as WechatMiniprogram.CustomEvent<{ value: string }>);
    },
    onChange(event: WechatMiniprogram.CustomEvent<{ value: string }>) {
      const value = event.detail.value;
      if (!ROUTES[value] || value === this.data.value || tabLock) return;
      tabLock = true;
      wx.switchTab({
        url: ROUTES[value],
        success: () => this.setData({ value }),
        fail: () => wx.showToast({ title: "页面暂时无法打开，请重试", icon: "none" }),
        complete: () => {
          tabLock = false;
        },
      });
    },
  },
});
