import {
  LISTING_APPEAL_REASONS,
  type ListingAppealCreateInput,
} from "@dormdeal/contracts";

import { ApiError } from "../../services/api/errors";
import { createListingAppeal } from "../../services/appeal-gateway";

const REASON_LABELS: Record<(typeof LISTING_APPEAL_REASONS)[number], string> = {
  misjudged: "判定有误，内容合规",
  already_fixed: "我已按要求改好",
  other: "其他原因",
};

Page({
  data: {
    listingId: "",
    expectedVersion: 0,
    reasons: LISTING_APPEAL_REASONS.map((value) => ({ value, label: REASON_LABELS[value] })),
    reason: "misjudged" as ListingAppealCreateInput["reason"],
    detail: "",
    submitting: false,
    submitted: false,
    error: "",
  },
  onLoad(options: Record<string, string | undefined>) {
    const listingId = typeof options.listingId === "string" ? options.listingId.trim() : "";
    const expectedVersion = Number(options.version || 0);
    this.setData({
      listingId,
      expectedVersion: Number.isFinite(expectedVersion) && expectedVersion > 0 ? expectedVersion : 0,
      error: listingId && expectedVersion > 0 ? "" : "缺少申诉对象",
    });
    wx.setNavigationBarTitle({ title: "申诉" });
  },
  onReasonChange(event: WechatMiniprogram.RadioGroupChange) {
    const reason = event.detail.value as ListingAppealCreateInput["reason"];
    if ((LISTING_APPEAL_REASONS as readonly string[]).includes(reason)) this.setData({ reason });
  },
  onDetailInput(event: WechatMiniprogram.Input) {
    this.setData({ detail: event.detail.value.slice(0, 500) });
  },
  async onSubmit() {
    if (this.data.submitting || this.data.submitted) return;
    if (!this.data.listingId || this.data.expectedVersion <= 0) {
      this.setData({ error: "缺少申诉对象" });
      return;
    }
    const detail = this.data.detail.trim();
    if (!detail) {
      this.setData({ error: "请写明申诉理由" });
      return;
    }
    this.setData({ submitting: true, error: "" });
    try {
      await createListingAppeal({
        listingId: this.data.listingId,
        reason: this.data.reason,
        detail,
        expectedVersion: this.data.expectedVersion,
      });
      this.setData({ submitted: true });
      wx.showToast({ title: "申诉已提交", icon: "success" });
    } catch (error) {
      const failure = error instanceof ApiError ? error : new ApiError("NETWORK");
      this.setData({ error: failure.message });
    } finally {
      this.setData({ submitting: false });
    }
  },
});
