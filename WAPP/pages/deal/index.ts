import {
  DealCommandInputSchema,
  DealDetailViewSchema,
  type DealDetailView,
  type DealCommandInput,
} from "@dormdeal/contracts";
import { api, session } from "../../services/runtime";
import { waitForSessionReady, sessionWaitErrorMessage } from "../../utils/wait-session";
import { ApiError } from "../../services/api/errors";

const labels: Record<string, string> = {
  accepted: "已约定价格",
  reserved: "已保留",
  meeting: "待面交",
  completed: "已完成",
  cancelled: "已取消",
  disputed: "争议处理中",
  expired: "已过期",
  refunded: "已结束",
  proposed: "待确认",
  payment_held: "待处理",
};
const eventLabels: Record<string, string> = {
  reserved: "锁定供给",
  meeting: "更新面交约定",
  completion_confirmed: "一方确认完成",
  completed: "双方确认完成",
  cancelled: "取消面交",
  disputed: "提交争议",
  dispute_resolved: "管理员处理争议",
  expired: "面交已过期",
};
Page({
  data: {
    contextId: "",
    dealId: "",
    loading: true,
    error: "",
    deal: null as DealDetailView | null,
    statusLabel: "",
    price: "",
    meetingLabel: "",
    canAct: false,
    canComplete: false,
    date: "",
    time: "18:00",
    place: "",
    busy: false,
    events: [] as { id: string; title: string; actor: string; reason: string; time: string }[],
  },
  onLoad(options: Record<string, string | undefined>) {
    this.setData({
      contextId: options.contextId ?? "",
      dealId: options.dealId ?? "",
      date: new Date().toLocaleDateString("sv-SE"),
    });
    void this.load();
  },
  async load() {
    this.setData({ loading: true, error: "" });
    try {
      const ready = await waitForSessionReady(session);
      if (ready !== "ready") throw new Error(sessionWaitErrorMessage(ready));
      const deal = await api.request(
        "deal.detail",
        this.data.contextId ? { contextId: this.data.contextId } : { dealId: this.data.dealId },
        { decode: (raw) => (raw === null ? null : DealDetailViewSchema.parse(raw)) },
      );
      const canAct = Boolean(deal && ["accepted", "reserved", "meeting"].includes(deal.status));
      this.setData({
        deal,
        loading: false,
        statusLabel: deal ? labels[deal.status] : "",
        price: deal?.agreedPrice ?? "",
        canAct,
        canComplete: Boolean(
          deal?.status === "meeting" &&
          !(deal.myRole === "buyer" ? deal.buyerCompleted : deal.sellerCompleted),
        ),
        place: deal?.meetingPlace ?? "",
        meetingLabel: deal?.meetingTime
          ? new Date(deal.meetingTime).toLocaleString("zh-CN")
          : "尚未约定",
        events: (deal?.timeline ?? []).map((item) => ({
          id: item.eventId,
          title: eventLabels[item.type] ?? "交易状态更新",
          actor:
            item.actorId === "system"
              ? "系统"
              : item.actorId.startsWith("adm_")
                ? "管理员"
                : "参与方",
          reason: item.reason ?? "",
          time: new Date(item.createdAt).toLocaleString("zh-CN"),
        })),
      });
    } catch (error) {
      this.setData({
        loading: false,
        error: error instanceof Error ? error.message : "暂时无法读取交易",
      });
    }
  },
  onDate(event: { detail: { value: string } }) {
    this.setData({ date: event.detail.value });
  },
  onTime(event: { detail: { value: string } }) {
    this.setData({ time: event.detail.value });
  },
  onPlace(event: { detail: { value: string } }) {
    this.setData({ place: event.detail.value });
  },
  async command(command: DealCommandInput["command"], reason?: string) {
    const deal = this.data.deal;
    if (!deal || this.data.busy) return;
    this.setData({ busy: true });
    try {
      const input = DealCommandInputSchema.parse({
        ...(this.data.contextId ? { contextId: this.data.contextId } : {}),
        dealId: deal.dealId,
        expectedVersion: deal.version,
        command,
        ...(command === "schedule"
          ? {
              meetingTime: new Date(`${this.data.date}T${this.data.time}:00+08:00`).toISOString(),
              meetingPlace: this.data.place,
            }
          : {}),
        ...(reason ? { reason } : {}),
      });
      await api.request("deal.command", input, {
        decode: (raw) => DealDetailViewSchema.parse(raw),
      });
      await this.load();
    } catch (error) {
      wx.showToast({
        title: error instanceof ApiError ? error.message : "请检查时间、地点或原因",
        icon: "none",
      });
      if (error instanceof ApiError && error.code === "CONFLICT") await this.load();
    } finally {
      this.setData({ busy: false });
    }
  },
  onSchedule() {
    void this.command("schedule");
  },
  async onComplete() {
    const result = await wx.showModal({
      title: "确认面交已完成？",
      content: "确认你已完成线下面交。双方确认后将结束交易。平台不处理付款。",
    });
    if (result.confirm) await this.command("complete");
  },
  async reasonCommand(command: "cancel" | "dispute") {
    const result = await wx.showModal({
      title: command === "cancel" ? "取消面交" : "提交交易争议",
      editable: true,
      placeholderText: "填写至少 8 个字的原因",
    });
    if (result.confirm) await this.command(command, result.content?.trim() ?? "");
  },
  onCancel() {
    void this.reasonCommand("cancel");
  },
  onDispute() {
    void this.reasonCommand("dispute");
  },
});
