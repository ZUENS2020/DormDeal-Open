import { REPORT_REASONS, type ReportCreateInput } from "@dormdeal/contracts";

import { ApiError } from "../../services/api/errors";
import { createReport } from "../../services/report-gateway";

const REASON_LABELS: Record<(typeof REPORT_REASONS)[number], string> = {
  spam: "垃圾广告",
  fraud: "疑似欺诈",
  prohibited: "违禁物品",
  harassment: "骚扰辱骂",
  fake: "虚假信息",
  other: "其他",
};

Page({
  data: {
    targetType: "listing" as ReportCreateInput["targetType"],
    targetId: "",
    reasons: REPORT_REASONS.map((value) => ({ value, label: REASON_LABELS[value] })),
    reason: "spam" as ReportCreateInput["reason"],
    detail: "",
    submitting: false,
    submitted: false,
    error: "",
  },
  onLoad(options: Record<string, string | undefined>) {
    const targetType =
      options.targetType === "wanted" || options.targetType === "user" || options.targetType === "listing"
        ? options.targetType
        : "listing";
    const targetId = typeof options.targetId === "string" ? options.targetId.trim() : "";
    this.setData({
      targetType,
      targetId,
      error: targetId ? "" : "缺少举报对象",
    });
    wx.setNavigationBarTitle({ title: "举报" });
  },
  onReasonChange(event: WechatMiniprogram.RadioGroupChange) {
    const reason = event.detail.value as ReportCreateInput["reason"];
    if ((REPORT_REASONS as readonly string[]).includes(reason)) this.setData({ reason });
  },
  onDetailInput(event: WechatMiniprogram.Input) {
    this.setData({ detail: event.detail.value.slice(0, 500) });
  },
  async onSubmit() {
    if (this.data.submitting || this.data.submitted) return;
    if (!this.data.targetId) {
      this.setData({ error: "缺少举报对象" });
      return;
    }
    this.setData({ submitting: true, error: "" });
    try {
      await createReport({
        targetType: this.data.targetType,
        targetId: this.data.targetId,
        reason: this.data.reason,
        detail: this.data.detail.trim() || undefined,
      });
      this.setData({ submitted: true });
      wx.showToast({ title: "已提交举报", icon: "success" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ error: failure.message });
    } finally {
      this.setData({ submitting: false });
    }
  },
});
