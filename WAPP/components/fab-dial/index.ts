import { ICONS } from "../../design/icons";

Component({
  options: { styleIsolation: "apply-shared" },
  data: {
    open: false,
    icons: ICONS,
  },
  methods: {
    onToggle() {
      const open = !this.data.open;
      this.setData({ open });
      if (!open) this.triggerEvent("close");
    },
    onMask() {
      this.close();
    },
    onAction(event: WechatMiniprogram.TouchEvent) {
      const kind = String(event.currentTarget.dataset.kind || "");
      this.setData({ open: false });
      if (kind === "sell" || kind === "want") this.triggerEvent(kind);
    },
    close() {
      if (!this.data.open) return;
      this.setData({ open: false });
      this.triggerEvent("close");
    },
  },
});
