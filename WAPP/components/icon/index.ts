import { iconSrc } from "../../design/icons";

Component({
  options: { virtualHost: true, styleIsolation: "apply-shared" },
  properties: {
    name: { type: String, value: "empty" },
    size: { type: String, value: "40rpx" },
    color: { type: String, value: "ink" },
  },
  data: {
    src: "",
  },
  observers: {
    "name, color"(name: string, color: string) {
      const src = iconSrc(name || "empty", color || "ink");
      if (src === this.data.src) return;
      this.setData({ src });
    },
  },
});
