import {
  SubscriptionViewSchema,
  type SubscriptionView,
  type SubscriptionKind,
} from "@dormdeal/contracts";
import { api, session } from "../../services/runtime";
import { waitForSessionReady } from "../../utils/wait-session";
const labels: Record<SubscriptionKind, string> = {
  message: "新的私信",
  deal: "交易与面交进展",
  match: "新的供需匹配",
  moderation: "供给审核结果",
  appeal: "申诉处理结果",
};
const states = {
  unknown: "尚未申请",
  accept: "上次已允许，一次性通知可能已使用",
  reject: "上次未允许",
  ban: "已关闭，可在微信设置中调整",
  disabled: "已停用提醒",
  consumed: "本次订阅机会已使用，可再次申请",
};
type Row = SubscriptionView["items"][number] & { label: string; statusLabel: string };
Page({
  data: { loading: true, configured: false, busy: false, error: "", items: [] as Row[] },
  onLoad() {
    void this.load();
  },
  async load() {
    this.setData({ loading: true, error: "" });
    try {
      if ((await waitForSessionReady(session)) !== "ready") throw new Error("暂时无法读取通知设置");
      const view = await api.request(
        "subscription.get",
        {},
        { decode: (raw) => SubscriptionViewSchema.parse(raw) },
      );
      this.paint(view);
    } catch (error) {
      this.setData({ error: error instanceof Error ? error.message : "读取失败", loading: false });
    }
  },
  paint(view: SubscriptionView) {
    this.setData({
      configured: view.configured,
      loading: false,
      items: view.items.map((item) => ({
        ...item,
        label: labels[item.kind],
        statusLabel: states[item.status],
      })),
    });
  },
  async onSubscribe(event: { currentTarget: { dataset: { kind: SubscriptionKind } } }) {
    if (this.data.busy) return;
    const item = this.data.items.find((row) => row.kind === event.currentTarget.dataset.kind);
    if (!item) return;
    this.setData({ busy: true });
    try {
      // Invoke immediately from the user's tap; never request permission on page load.
      const result = await wx.requestSubscribeMessage({ tmplIds: [item.templateId] });
      const status = result[item.templateId];
      if (status !== "accept" && status !== "reject" && status !== "ban")
        throw new Error("未完成订阅申请");
      const view = await api.request(
        "subscription.update",
        { kind: item.kind, templateId: item.templateId, status },
        { decode: (raw) => SubscriptionViewSchema.parse(raw) },
      );
      this.paint(view);
    } catch (error) {
      wx.showToast({
        title: error instanceof Error ? error.message : "暂时无法申请订阅，可继续使用站内通知",
        icon: "none",
      });
    } finally {
      this.setData({ busy: false });
    }
  },
  async onDisable(event: { currentTarget: { dataset: { kind: SubscriptionKind } } }) {
    if (this.data.busy) return;
    const item = this.data.items.find((row) => row.kind === event.currentTarget.dataset.kind);
    if (!item) return;
    this.setData({ busy: true });
    try {
      this.paint(
        await api.request(
          "subscription.update",
          { kind: item.kind, templateId: item.templateId, status: "disabled" },
          { decode: (raw) => SubscriptionViewSchema.parse(raw) },
        ),
      );
    } catch {
      wx.showToast({ title: "停用失败，请稍后重试", icon: "none" });
    } finally {
      this.setData({ busy: false });
    }
  },
});
