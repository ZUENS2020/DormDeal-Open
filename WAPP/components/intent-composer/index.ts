import { ICONS } from "../../design/icons";

Component({
  options: { styleIsolation: "apply-shared" },
  properties: {
    placeholder: { type: String, value: "想卖什么，或想买什么" },
    value: { type: String, value: "" },
    readonly: { type: Boolean, value: false },
  },
  data: { icons: ICONS },
  methods: {
    onTap() {
      if (this.data.readonly) this.triggerEvent("open");
    },
    onInput(event: WechatMiniprogram.Input) {
      this.triggerEvent("input", { value: event.detail.value });
    },
    onConfirm(event: WechatMiniprogram.Input) {
      this.triggerEvent("confirm", { value: event.detail.value });
    },
    onClear() {
      this.triggerEvent("clear");
    },
  },
});
