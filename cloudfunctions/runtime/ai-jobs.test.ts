import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./mysql.js", () => ({ execSql: vi.fn() }));

import { CloudbaseAiJobRepository } from "./ai-jobs.js";
import { execSql } from "./mysql.js";

const jobRow = {
  id: "aijob_1",
  entity_id: "listing_1",
  input_hash: "hash_1",
  input_json: JSON.stringify({ listingId: "listing_1", profileId: "profile_1", mediaIds: ["media_1"] }),
  provider: "cloudbase",
  model: "glm-5.3-flash",
  status: "running",
  attempt: 1,
  profile_id: "profile_1",
};

const extractionResult = {
  schemaVersion: 1 as const,
  title: { value: "九成新台灯", confidence: 0.9, evidence: [] },
  description: { value: "宿舍自用，功能正常", confidence: 0.8, evidence: [] },
  price: { value: 25, confidence: 0.7, evidence: [] },
  itemCondition: { value: "九成新", confidence: 0.8, evidence: [] },
  categorySuggestion: { value: "日用", confidence: 0.6, evidence: [] },
  attributes: [],
  warnings: [],
};

describe("CloudbaseAiJobRepository", () => {
  beforeEach(() => vi.mocked(execSql).mockReset());

  it("claims a queued job with one atomic update", async () => {
    const runSql = vi.mocked(execSql);
    runSql.mockImplementation(async (sql = "") => {
      if (sql.includes("claim_token = ?") && sql.startsWith("SELECT")) return [jobRow];
      return { data: { affectedRows: 1 } };
    });

    const job = await new CloudbaseAiJobRepository().claimNext(Date.now());

    expect(job?.jobId).toBe("aijob_1");
    expect(runSql).toHaveBeenCalledWith(
      expect.stringContaining("status = 'running' AND updated_at < ?"),
      expect.any(Array),
    );
    expect(runSql).toHaveBeenCalledWith(
      expect.stringContaining("UPDATE ai_jobs"),
      expect.any(Array),
    );
    expect(runSql).toHaveBeenCalledWith(
      expect.stringContaining("WHERE claim_token = ? AND status = 'running'"),
      expect.any(Array),
    );
    expect(runSql.mock.calls.some(([sql]) => String(sql).startsWith("SELECT id FROM ai_jobs WHERE type"))).toBe(false);
  });

  it("returns idle when no queued job matched the claim token", async () => {
    const runSql = vi.mocked(execSql);
    runSql.mockImplementation(async (sql = "") => {
      if (sql.includes("claim_token = ?") && sql.startsWith("SELECT")) return [];
      return { data: { affectedRows: 0 } };
    });

    await expect(new CloudbaseAiJobRepository().claimNext(Date.now())).resolves.toBeUndefined();
  });

  it("records field adoption without stuffing profileId into _openid", async () => {
    const runSql = vi.mocked(execSql);
    runSql.mockImplementation(async (sql = "") => {
      if (sql.includes("FROM ai_jobs WHERE id = ?")) return [{ ...jobRow, status: "succeeded" }];
      return { affectedRows: 1 };
    });

    await new CloudbaseAiJobRepository().recordAdoption("aijob_1", "profile_1", ["title"], Date.now());

    expect(runSql).toHaveBeenCalledWith(
      expect.stringContaining("INSERT IGNORE INTO ai_job_field_adoptions"),
      ["aijob_1", "profile_1", "title", ""],
    );
  });

  it("deduplicates only active jobs so a failed extraction can be requested again", async () => {
    const runSql = vi.mocked(execSql);
    runSql.mockImplementation(async (sql = "") => {
      if (sql.includes("FROM ai_jobs WHERE type")) return [];
      if (sql.startsWith("SELECT id FROM listings")) return [{ id: "listing_1" }];
      if (sql.includes("FROM ai_jobs WHERE id = ?")) return [{ ...jobRow, status: "queued", attempt: 0 }];
      return { affectedRows: 1 };
    });

    await new CloudbaseAiJobRepository().enqueue({
      jobId: "aijob_1",
      inputHash: "hash_1",
      input: { listingId: "listing_1", profileId: "profile_1", mediaIds: ["media_1"] },
      provider: "cloudbase",
      model: "glm-5.3-flash",
    });

    expect(runSql).toHaveBeenCalledWith(
      expect.stringContaining("status IN ('queued', 'running')"),
      expect.any(Array),
    );
    expect(runSql).toHaveBeenCalledWith(
      expect.stringContaining("profile_id"),
      expect.any(Array),
    );
  });

  it("moves a high-confidence result to seller confirmation", async () => {
    const runSql = vi.mocked(execSql);
    runSql.mockImplementation(async (sql = "") => sql.includes("FROM ai_jobs WHERE id = ?") ? [jobRow] : { affectedRows: 1 });

    await new CloudbaseAiJobRepository().succeed(
      "aijob_1",
      extractionResult,
      { latencyMs: 10 },
      Date.now(),
    );

    expect(runSql).toHaveBeenCalledWith(
      expect.stringContaining("status = 'awaiting_confirmation'"),
      ["listing_1"],
    );
  });

  it("moves a low-confidence result to manual editing", async () => {
    const runSql = vi.mocked(execSql);
    runSql.mockImplementation(async (sql = "") => sql.includes("FROM ai_jobs WHERE id = ?") ? [jobRow] : { affectedRows: 1 });

    await new CloudbaseAiJobRepository().succeed(
      "aijob_1",
      { ...extractionResult, price: { ...extractionResult.price, confidence: 0.2 } },
      { latencyMs: 10 },
      Date.now(),
    );

    expect(runSql).toHaveBeenCalledWith(
      expect.stringContaining("status = 'needs_edit'"),
      ["listing_1"],
    );
  });
});
