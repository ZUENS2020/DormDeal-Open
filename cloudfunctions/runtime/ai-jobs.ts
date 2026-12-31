import type { AiJobRecord, AiJobRepository, AiUsage } from "@dormdeal/domain";
import {
  AI_JOB_MAX_ATTEMPTS,
  AI_JOB_TYPE_LISTING_EXTRACTION,
  listingExtractionNeedsEdit,
} from "@dormdeal/domain";
import { LISTING_EXTRACTION_SCHEMA_VERSION, type ListingExtractionResultV1 } from "@dormdeal/contracts";

import { randomBytes } from "node:crypto";

import { execSql } from "./mysql.js";
import { asText, sqlField, sqlRows } from "./sql-result.js";

type SqlRow = Record<string, unknown>;

function rowsOf(value: unknown): SqlRow[] {
  return sqlRows(value);
}

function stringOf(value: unknown): string | undefined {
  const text = asText(value).trim();
  return text || undefined;
}

function numberOf(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function jsonOf<T>(value: unknown): T | undefined {
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as T) : undefined;
    } catch {
      return undefined;
    }
  }
  return value && typeof value === "object" ? (value as T) : undefined;
}

function recordOf(row: SqlRow): AiJobRecord | undefined {
  const jobId = stringOf(sqlField(row, "id"));
  const listingId = stringOf(sqlField(row, "entity_id"));
  const profileId = stringOf(sqlField(row, "profile_id"));
  const input = jsonOf<AiJobRecord["input"]>(sqlField(row, "input_json"));
  const status = stringOf(sqlField(row, "status"));
  if (!jobId || !listingId || !profileId || !input || !status) return undefined;
  const errorCode = stringOf(sqlField(row, "error_code"));
  return {
    jobId,
    listingId,
    profileId,
    input,
    inputHash: stringOf(sqlField(row, "input_hash")) ?? "",
    schemaVersion: LISTING_EXTRACTION_SCHEMA_VERSION,
    type: AI_JOB_TYPE_LISTING_EXTRACTION,
    provider: stringOf(sqlField(row, "provider")) ?? "tokenhub",
    model: stringOf(sqlField(row, "model")) ?? "glm-5.3-flashx",
    status: status as AiJobRecord["status"],
    attempt: numberOf(sqlField(row, "attempt")),
    retryable: status === "queued" || status === "running",
    result: jsonOf<ListingExtractionResultV1>(sqlField(row, "result_json")),
    ...(errorCode ? { errorCode } : {}),
    usage: jsonOf<AiUsage>(sqlField(row, "usage_json")),
    createdAt: 0,
    updatedAt: 0,
  };
}

async function one(sql: string, params: unknown[] = []): Promise<AiJobRecord | undefined> {
  return recordOf(rowsOf(await execSql(sql, params))[0] ?? {});
}

const SELECT_JOB_FIELDS = `
SELECT id, entity_id, input_hash, input_json, provider, model, status, attempt, result_json, error_code, usage_json, profile_id
`.trim();

const SELECT_JOB = `${SELECT_JOB_FIELDS} FROM ai_jobs WHERE id = ?`;

export class CloudbaseAiJobRepository implements AiJobRepository {
  async enqueue(input: Parameters<AiJobRepository["enqueue"]>[0]): Promise<{ job: AiJobRecord; deduplicated: boolean }> {
    const existing = await one(
      `${SELECT_JOB_FIELDS} FROM ai_jobs WHERE type = ? AND input_hash = ? AND schema_version = ? AND status IN ('queued', 'running')`,
      [AI_JOB_TYPE_LISTING_EXTRACTION, input.inputHash, LISTING_EXTRACTION_SCHEMA_VERSION],
    );
    if (existing) return { job: existing, deduplicated: true };

    const listing = rowsOf(await execSql(
      "SELECT id FROM listings WHERE id = ? AND seller_id = ? AND status IN ('draft', 'needs_edit', 'ai_processing', 'awaiting_confirmation') LIMIT 1",
      [input.input.listingId, input.input.profileId],
    ))[0];
    if (!listing) throw Object.assign(new Error("listing_not_available"), { code: "RESOURCE_NOT_FOUND" });

    await execSql(
      "INSERT INTO ai_jobs (id, type, entity_type, entity_id, input_hash, input_json, schema_version, provider, model, status, attempt, profile_id, _openid) VALUES (?, ?, 'listing', ?, ?, ?, ?, ?, ?, 'queued', 0, ?, '')",
      [input.jobId, AI_JOB_TYPE_LISTING_EXTRACTION, input.input.listingId, input.inputHash, JSON.stringify(input.input), LISTING_EXTRACTION_SCHEMA_VERSION, input.provider, input.model, input.input.profileId],
    );
    await execSql("UPDATE listings SET status = 'ai_processing' WHERE id = ? AND seller_id = ?", [input.input.listingId, input.input.profileId]);
    const job = await one(SELECT_JOB, [input.jobId]);
    if (!job) throw new Error("ai_job_create_failed");
    return { job, deduplicated: false };
  }

  async getForProfile(jobId: string, profileId: string): Promise<AiJobRecord | undefined> {
    return one(`${SELECT_JOB} AND profile_id = ?`, [jobId, profileId]);
  }

  async claimNext(_now: number): Promise<AiJobRecord | undefined> {
    // Requeue workers that died mid-claim so listings are not stuck behind a running row.
    const staleCutoff = new Date(Date.now() - 5 * 60_000).toISOString().slice(0, 23).replace("T", " ");
    await execSql(
      "UPDATE ai_jobs SET status = 'queued', claim_token = NULL WHERE type = ? AND status = 'running' AND updated_at < ?",
      [AI_JOB_TYPE_LISTING_EXTRACTION, staleCutoff],
    );

    const claimToken = randomBytes(16).toString("hex");
    await execSql(
      "UPDATE ai_jobs SET status = 'running', attempt = attempt + 1, claim_token = ? WHERE type = ? AND status = 'queued' ORDER BY created_at ASC, id ASC LIMIT 1",
      [claimToken, AI_JOB_TYPE_LISTING_EXTRACTION],
    );
    // Prefer claim_token lookup over affectedRows: CloudBase may nest
    // `{ data: { affectedRows } }`, and a false-negative would orphan a running job.
    const job = await one(
      `${SELECT_JOB_FIELDS} FROM ai_jobs WHERE claim_token = ? AND status = 'running' LIMIT 1`,
      [claimToken],
    );
    return job;
  }

  async succeed(jobId: string, result: ListingExtractionResultV1, usage: AiUsage, _now: number): Promise<void> {
    await execSql(
      "UPDATE ai_jobs SET status = 'succeeded', result_json = ?, usage_json = ?, error_code = NULL, claim_token = NULL WHERE id = ? AND status = 'running'",
      [JSON.stringify(result), JSON.stringify(usage), jobId],
    );
    const job = await one(SELECT_JOB, [jobId]);
    if (job) {
      const listingUpdate = listingExtractionNeedsEdit(result)
        ? "UPDATE listings SET status = 'needs_edit' WHERE id = ? AND status = 'ai_processing'"
        : "UPDATE listings SET status = 'awaiting_confirmation' WHERE id = ? AND status = 'ai_processing'";
      await execSql(listingUpdate, [job.listingId]);
    }
  }

  async retryOrFail(jobId: string, errorCode: string, _now: number): Promise<AiJobRecord | undefined> {
    const job = await one(SELECT_JOB, [jobId]);
    if (!job) return undefined;
    const terminal = job.attempt >= AI_JOB_MAX_ATTEMPTS;
    const listingId = job.listingId;
    await execSql(
      "UPDATE ai_jobs SET status = ?, error_code = ?, claim_token = NULL WHERE id = ? AND status IN ('running', 'queued')",
      [terminal ? "failed" : "queued", errorCode, jobId],
    );
    // Always release the listing on terminal failure so draft uploads/edits are not stuck
    // in ai_processing if the job row update raced or matched zero rows.
    if (terminal && listingId) {
      await execSql(
        "UPDATE listings SET status = 'needs_edit' WHERE id = ? AND status = 'ai_processing'",
        [listingId],
      );
    }
    return one(SELECT_JOB, [jobId]);
  }

  async recordAdoption(jobId: string, profileId: string, fieldKeys: string[], _now: number): Promise<void> {
    const job = await this.getForProfile(jobId, profileId);
    if (!job || job.status !== "succeeded") throw new Error("ai_job_not_adoptable");
    for (const fieldKey of fieldKeys) {
      await execSql(
        "INSERT IGNORE INTO ai_job_field_adoptions (ai_job_id, profile_id, field_key, _openid) VALUES (?, ?, ?, ?)",
        [jobId, profileId, fieldKey, ""],
      );
    }
  }
}
