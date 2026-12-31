import { describe, expect, it } from "vitest";
import { ListingExtractionResultV1Schema } from "@dormdeal/contracts";

import {
  AI_JOB_MAX_ATTEMPTS,
  listingExtractionNeedsEdit,
  MemoryAiJobRepository,
  processNextAiExtraction,
  requestListingExtraction,
} from "./ai-extraction.js";
import { LISTING_EXTRACTION_V1_FIXTURES } from "./fixtures/listing-extraction-v1.js";

const result = {
  schemaVersion: 1 as const,
  title: { value: "九成新台灯", confidence: 0.96, evidence: [{ mediaId: "media_1" }] },
  description: { value: "宿舍使用，功能正常", confidence: 0.8, evidence: [{ mediaId: "media_1" }] },
  price: { value: 25, confidence: 0.91, evidence: [{ mediaId: "media_1" }] },
  itemCondition: { value: "九成新", confidence: 0.72, evidence: [{ mediaId: "media_1" }] },
  categorySuggestion: { value: "日用", confidence: 0.68, evidence: [{ mediaId: "media_1" }] },
  attributes: [{ key: "brand", value: "小米", confidence: 0.55, evidence: [{ mediaId: "media_1" }] }],
  warnings: ["品类建议置信度偏低，请自行确认"],
};

describe("listing AI extraction jobs", () => {
  it("requires manual editing when a core suggestion is missing or low confidence", () => {
    expect(listingExtractionNeedsEdit(result)).toBe(false);
    expect(listingExtractionNeedsEdit({
      ...result,
      price: { ...result.price, confidence: 0.59 },
    })).toBe(true);
    expect(listingExtractionNeedsEdit({
      ...result,
      title: { ...result.title, value: null, confidence: 0 },
    })).toBe(true);
  });

  it("accepts the fixed 30-item extraction regression fixture", () => {
    expect(LISTING_EXTRACTION_V1_FIXTURES).toHaveLength(30);
    for (const fixture of LISTING_EXTRACTION_V1_FIXTURES) {
      expect(ListingExtractionResultV1Schema.safeParse(fixture).success).toBe(true);
    }
  });

  it("deduplicates the same listing extraction input", async () => {
    const jobs = new MemoryAiJobRepository();
    let id = 0;
    const input = {
      request: { profileId: "usr_1", listingId: "lst_1", mediaIds: ["media_1"], hint: "台灯" },
      jobs,
      now: () => 100,
      nextId: () => `aijob_${++id}`,
    };
    const first = await requestListingExtraction(input);
    const repeated = await requestListingExtraction(input);

    expect(first.deduplicated).toBe(false);
    expect(repeated).toEqual({ job: first.job, deduplicated: true });
  });

  it("coerces common multimodal JSON quirks before schema parse", async () => {
    const jobs = new MemoryAiJobRepository();
    await requestListingExtraction({
      request: { profileId: "usr_1", listingId: "lst_1", mediaIds: ["media_1"] },
      jobs,
      now: () => 100,
      nextId: () => "aijob_1",
    });
    const messy = {
      schemaVersion: "1",
      title: { value: "台灯", confidence: "0.9", evidence: [] },
      description: { value: "九成新", confidence: 80, evidence: [{ mediaId: "media_1" }] },
      price: { value: "25元", confidence: 0.7 },
      itemCondition: { value: "", confidence: 0.5, evidence: [] },
      categorySuggestion: { value: "日用", confidence: 0.6, evidence: [] },
      attributes: [{ key: "brand", value: "小米", confidence: "0.4" }],
      warnings: ["请核对价格"],
    };
    const processed = await processNextAiExtraction({
      jobs,
      now: () => 200,
      provider: { extractListing: async () => ({ result: messy, usage: { latencyMs: 12 } }) },
    });
    expect(processed.status).toBe("succeeded");
    expect(processed.job?.result?.price.value).toBe(25);
    expect(processed.job?.result?.itemCondition.value).toBeNull();
    expect(processed.job?.result?.schemaVersion).toBe(1);
  });

  it("retries provider failures then exposes a terminal manual-edit fallback", async () => {
    const jobs = new MemoryAiJobRepository();
    await requestListingExtraction({
      request: { profileId: "usr_1", listingId: "lst_1", mediaIds: ["media_1"] },
      jobs,
      now: () => 100,
      nextId: () => "aijob_1",
    });
    const provider = { extractListing: async () => { throw Object.assign(new Error("quota"), { code: "AI_QUOTA_UNAVAILABLE" }); } };

    for (let attempt = 1; attempt <= AI_JOB_MAX_ATTEMPTS; attempt += 1) {
      const outcome = await processNextAiExtraction({ jobs, provider, now: () => 100 + attempt });
      expect(outcome.status).toBe(attempt === AI_JOB_MAX_ATTEMPTS ? "failed" : "retry_wait");
    }

    await expect(jobs.recordAdoption("aijob_1", "usr_1", ["title"], 999)).rejects.toThrow("ai_job_not_adoptable");
    expect(await jobs.getForProfile("aijob_1", "usr_1")).toMatchObject({
      status: "failed",
      retryable: false,
      errorCode: "AI_QUOTA_UNAVAILABLE",
    });
  });

  it("allows the same extraction input to be queued again after terminal failure", async () => {
    const jobs = new MemoryAiJobRepository();
    let id = 0;
    const request = {
      request: { profileId: "usr_1", listingId: "lst_1", mediaIds: ["media_1"] },
      jobs,
      now: () => 100,
      nextId: () => `aijob_${++id}`,
    };
    await requestListingExtraction(request);
    const provider = { extractListing: async () => { throw new Error("provider failed"); } };
    for (let attempt = 0; attempt < AI_JOB_MAX_ATTEMPTS; attempt += 1) {
      await processNextAiExtraction({ jobs, provider, now: () => 200 + attempt });
    }

    const retried = await requestListingExtraction(request);

    expect(retried.deduplicated).toBe(false);
    expect(retried.job.jobId).toBe("aijob_2");
  });
});
