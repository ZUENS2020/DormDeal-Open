import { ICONS } from "../../design/icons";

Component({
  options: { styleIsolation: "apply-shared" },
  properties: {
    state: { type: String, value: "empty" },
    title: { type: String, value: "" },
    description: { type: String, value: "" },
    actionText: { type: String, value: "" },
    requestId: { type: String, value: "" },
    busy: { type: Boolean, value: false },
  },
  data: {
    icons: ICONS,
    titles: {
      loading: "正在加载",
      empty: "这里还没有内容",
      error: "暂时无法加载",
      offline: "网络已断开",
    },
    descriptions: {
      loading: "请稍等片刻",
      empty: "有新内容时会在这里显示",
      error: "请稍后重试",
      offline: "检查网络连接后，再试一次",
    },
  },
  methods: {
    onAction() {
      if (!this.data.busy && this.data.state !== "loading") this.triggerEvent("action");
    },
  },
});
