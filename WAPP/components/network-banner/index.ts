import { network } from "../../services/runtime";
import { ICONS } from "../../design/icons";
const subscriptions = new WeakMap<object, () => void>();
Component({
  options: { styleIsolation: "apply-shared" },
  data: { offline: false, icon: ICONS.offline, busy: false },
  lifetimes: {
    attached() {
      subscriptions.set(
        this,
        network.subscribe((state) => this.setData({ offline: state === "offline" })),
      );
    },
    detached() {
      subscriptions.get(this)?.();
      subscriptions.delete(this);
    },
  },
  methods: {
    async onRetry() {
      if (this.data.busy) return;
      this.setData({ busy: true });
      try {
        const state = await network.refresh();
        if (state !== "online") wx.showToast({ title: "暂时无法连接，请检查网络", icon: "none" });
      } finally {
        this.setData({ busy: false });
      }
    },
  },
});
