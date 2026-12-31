import { describe, expect, it } from "vitest";
import {
  AI_EXTRACTION_CORE_CONFIDENCE_MIN,
  isListingConditionValue,
  LISTING_EXTRACTION_ADOPT_KEYS,
} from "@dormdeal/contracts";
import {
  aiExtractErrorMessage,
  blankFields,
  campusCode,
  campusFromCode,
  categoryIdFromLabel,
  categoryLabelFromSuggestion,
  hasUploadedMedia,
  isPublished,
  mediaGateMessage,
  priceMessage,
  titleMessage,
  toDraftPick,
} from "../features/listing-editor/index";

describe("listing-editor field modules", () => {
  it("keeps campus codes and display labels in sync", () => {
    expect(campusCode("南校区")).toBe("south");
    expect(campusCode("北校区")).toBe("north");
    expect(campusCode("不限")).toBeNull();
    expect(campusFromCode("north")).toBe("北校区");
    expect(campusFromCode(null)).toBe("南校区");
  });

  it("maps category suggestions to stable catalog ids", () => {
    expect(categoryIdFromLabel("日用")).toBe("cat_daily");
    expect(categoryIdFromLabel("未知")).toBe("cat_other");
    expect(categoryLabelFromSuggestion("日用")).toBe("日用");
    expect(categoryLabelFromSuggestion("cat_digital")).toBe("数码");
    expect(categoryLabelFromSuggestion("宿舍日用小件")).toBe("日用");
    expect(categoryLabelFromSuggestion("无关")).toBeUndefined();
  });

  it("validates publish gates without page state", () => {
    expect(priceMessage("")).toBe("价格需要是有效金额");
    expect(priceMessage("12.345")).toBe("价格需要是有效金额");
    expect(priceMessage("12.5")).toBe("");
    expect(titleMessage("  ")).toBe("请填写标题");
    expect(titleMessage("台灯")).toBe("");
    expect(mediaGateMessage([])).toBe("至少上传一张照片才能继续");
    expect(mediaGateMessage([{ mediaId: "m1", path: "a", progress: 10, status: "uploading" }])).toContain("上传");
    expect(mediaGateMessage([{ mediaId: "m1", path: "a", progress: 100, status: "failed" }])).toContain("失败");
    expect(hasUploadedMedia([{ mediaId: "m1", path: "a", progress: 100, status: "uploaded" }])).toBe(true);
  });

  it("treats AI draft statuses as editable, not published", () => {
    expect(isPublished("draft")).toBe(false);
    expect(isPublished("ai_processing")).toBe(false);
    expect(isPublished("awaiting_confirmation")).toBe(false);
    expect(isPublished("active")).toBe(true);
    expect(isPublished("sold")).toBe(true);
  });

  it("maps mine cards into draft picker rows", () => {
    expect(toDraftPick({ id: "lst_1", title: "  ", price: 12, status: "draft" })).toEqual({
      listingId: "lst_1",
      title: "未命名草稿",
      price: "12",
      statusLabel: "草稿",
    });
  });

  it("starts a blank compose form with default condition", () => {
    const blank = blankFields("北校区");
    expect(blank.phase).toBe("compose");
    expect(blank.condition).toBe("八成新");
    expect(blank.campus).toBe("北校区");
    expect(blank.listingId).toBe("");
    expect(blank.media).toEqual([]);
  });

  it("localizes AI extract error codes", () => {
    expect(aiExtractErrorMessage("AI_MEDIA_UNAVAILABLE")).toContain("重新上传");
    expect(aiExtractErrorMessage("UNKNOWN")).toContain("AI 提取失败");
  });
});

describe("contracts AI field helpers", () => {
  it("shares confidence threshold and condition whitelist with the miniapp", () => {
    expect(AI_EXTRACTION_CORE_CONFIDENCE_MIN).toBe(0.6);
    expect(isListingConditionValue("九成新")).toBe(true);
    expect(isListingConditionValue("used_good")).toBe(false);
    expect(LISTING_EXTRACTION_ADOPT_KEYS).toContain("itemCondition");
    expect(LISTING_EXTRACTION_ADOPT_KEYS).toContain("categorySuggestion");
  });
});
