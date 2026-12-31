import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("../services/runtime", () => ({ api: { request } }));

import {
  decodeAiJobView,
  getAiExtractionJob,
  requestListingAiExtraction,
  toAdoptableSuggestions,
} from "../services/ai-extraction-gateway";

const result = {
  schemaVersion: 1 as const,
  title: { value: "九成新台灯", confidence: 0.9, evidence: [] },
  description: { value: "宿舍自用，功能正常", confidence: 0.8, evidence: [] },
  price: { value: 25, confidence: 0.7, evidence: [] },
  itemCondition: { value: "九成新", confidence: 0.8, evidence: [] },
  categorySuggestion: { value: "日用", confidence: 0.6, evidence: [] },
  attributes: [],
  warnings: [],
};

describe("AI extraction gateway", () => {
  beforeEach(() => request.mockReset());

  it("queues extraction through the listing AI action", async () => {
    request.mockResolvedValue({ job: { jobId: "aijob_1" }, deduplicated: false });

    await requestListingAiExtraction({ listingId: "lst_1", mediaIds: ["med_1"] });

    expect(request).toHaveBeenCalledWith(
      "listing.aiExtract.request",
      { listingId: "lst_1", mediaIds: ["med_1"] },
      expect.objectContaining({ decode: expect.any(Function) }),
    );
  });

  it("polls a job through the read action", async () => {
    request.mockResolvedValue({ jobId: "aijob_1", status: "running" });

    await getAiExtractionJob("aijob_1");

    expect(request).toHaveBeenCalledWith(
      "aiJob.get",
      { jobId: "aijob_1" },
      expect.objectContaining({ decode: expect.any(Function) }),
    );
  });

  it("tolerates queued jobs that omit optional schema fields", () => {
    expect(decodeAiJobView({
      jobId: "aijob_0123456789abcdef0123",
      listingId: "lst_01HZXK5R8N2M3P4Q5R6S7T8U9V",
      status: "queued",
      attempt: "0",
      retryable: true,
      result: null,
      errorCode: "",
    })).toMatchObject({
      jobId: "aijob_0123456789abcdef0123",
      status: "queued",
      attempt: 0,
      retryable: true,
    });
  });

  it("returns only suggestion fields that the seller can explicitly adopt", () => {
    expect(toAdoptableSuggestions({
      jobId: "aijob_1",
      listingId: "lst_1",
      status: "succeeded",
      attempt: 1,
      retryable: false,
      result,
    })).toEqual({
      fields: {
        title: "九成新台灯",
        description: "宿舍自用，功能正常",
        price: "25",
        condition: "九成新",
        category: "日用",
      },
      fieldKeys: ["title", "description", "price", "itemCondition", "categorySuggestion"],
      lowConfidence: false,
    });
  });

  it("drops invalid itemCondition values instead of leaking English enums", () => {
    expect(toAdoptableSuggestions({
      jobId: "aijob_1",
      listingId: "lst_1",
      status: "succeeded",
      attempt: 1,
      retryable: false,
      result: { ...result, itemCondition: { value: "used_good", confidence: 0.9, evidence: [] } },
    }).fields.condition).toBeUndefined();
  });

  it("marks incomplete or low-confidence title/description for manual review", () => {
    expect(toAdoptableSuggestions({
      jobId: "aijob_1",
      listingId: "lst_1",
      status: "succeeded",
      attempt: 1,
      retryable: false,
      result: { ...result, description: { value: "短", confidence: 0.2, evidence: [] } },
    }).lowConfidence).toBe(true);
  });

  it("does not flag missing photo price as low confidence", () => {
    expect(toAdoptableSuggestions({
      jobId: "aijob_1",
      listingId: "lst_1",
      status: "succeeded",
      attempt: 1,
      retryable: false,
      result: { ...result, price: { value: null, confidence: 0, evidence: [] } },
    }).lowConfidence).toBe(false);
  });
});
