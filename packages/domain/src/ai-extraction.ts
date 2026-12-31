import {
  AI_EXTRACTION_CORE_CONFIDENCE_MIN,
  LISTING_EXTRACTION_SCHEMA_VERSION,
  ListingExtractionResultV1Schema,
  type AiJobStatus,
  type AiJobView,
  type ListingAiExtractRequest,
  type ListingExtractionResultV1,
} from "@dormdeal/contracts";
import { sha256Hex } from "@dormdeal/shared";

export { AI_EXTRACTION_CORE_CONFIDENCE_MIN };

export const AI_JOB_TYPE_LISTING_EXTRACTION = "listing.extraction";
export const AI_JOB_MAX_ATTEMPTS = 3;

export type AiJobInput = ListingAiExtractRequest & {
  profileId: string;
};

export type AiJobRecord = AiJobView & {
  type: typeof AI_JOB_TYPE_LISTING_EXTRACTION;
  profileId: string;
  input: AiJobInput;
  inputHash: string;
  schemaVersion: typeof LISTING_EXTRACTION_SCHEMA_VERSION;
  provider: string;
  model: string;
  createdAt: number;
  updatedAt: number;
  usage?: AiUsage;
};

export type AiUsage = {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
  latencyMs: number;
};

export type AiExtractionProvider = {
  extractListing: (input: AiJobInput) => Promise<{ result: unknown; usage: AiUsage }>;
};

export type AiJobRepository = {
  enqueue: (input: {
    jobId: string;
    input: AiJobInput;
    inputHash: string;
    provider: string;
    model: string;
    now: number;
  }) => Promise<{ job: AiJobRecord; deduplicated: boolean }>;
  getForProfile: (jobId: string, profileId: string) => Promise<AiJobRecord | undefined>;
  claimNext: (now: number) => Promise<AiJobRecord | undefined>;
  succeed: (jobId: string, result: ListingExtractionResultV1, usage: AiUsage, now: number) => Promise<void>;
  retryOrFail: (jobId: string, errorCode: string, now: number) => Promise<AiJobRecord | undefined>;
  recordAdoption: (jobId: string, profileId: string, fieldKeys: string[], now: number) => Promise<void>;
};

export function listingExtractionInputHash(input: AiJobInput): string {
  return sha256Hex(JSON.stringify({
    listingId: input.listingId,
    mediaIds: input.mediaIds,
    hint: input.hint ?? "",
    title: input.title ?? "",
    description: input.description ?? "",
    schemaVersion: LISTING_EXTRACTION_SCHEMA_VERSION,
  }));
}

export function toAiJobView(job: AiJobRecord): AiJobView {
  const { type: _type, profileId: _profileId, input: _input, inputHash: _inputHash, schemaVersion: _schemaVersion, provider: _provider, model: _model, createdAt: _createdAt, updatedAt: _updatedAt, usage: _usage, ...view } = job;
  return view;
}

export function listingExtractionNeedsEdit(result: ListingExtractionResultV1): boolean {
  return [result.title, result.description, result.price].some(
    (field) => field.value === null || field.confidence < AI_EXTRACTION_CORE_CONFIDENCE_MIN,
  );
}

/** True when the model returned a schema-valid but empty suggestion (usually unseen images). */
export function listingExtractionIsEmpty(result: ListingExtractionResultV1): boolean {
  return [result.title, result.description, result.price].every((field) => field.value == null);
}

function asConfidence(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  if (n > 1 && n <= 100) return Math.min(1, n / 100);
  return Math.min(1, Math.max(0, n));
}

function asNullableScalar(value: unknown): string | number | boolean | null {
  if (value == null) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed || trimmed.toLowerCase() === "null" || trimmed === "未知") return null;
    return trimmed.slice(0, 2000);
  }
  return null;
}

function asPriceValue(value: unknown): number | string | null {
  if (value == null) return null;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const trimmed = value.trim().replace(/[￥¥元,\s]/g, "");
    if (!trimmed) return null;
    const n = Number(trimmed);
    if (Number.isFinite(n)) return n;
    return trimmed.slice(0, 64);
  }
  return null;
}

function asEvidence(value: unknown, fallbackMediaId?: string): Array<{ mediaId: string; quote?: string }> {
  if (!Array.isArray(value)) {
    return fallbackMediaId ? [{ mediaId: fallbackMediaId.slice(0, 32) }] : [];
  }
  const out: Array<{ mediaId: string; quote?: string }> = [];
  for (const item of value.slice(0, 8)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const mediaId = typeof row.mediaId === "string" ? row.mediaId.trim().slice(0, 32) : fallbackMediaId?.slice(0, 32);
    if (!mediaId) continue;
    const quote = typeof row.quote === "string" ? row.quote.trim().slice(0, 240) : "";
    out.push(quote ? { mediaId, quote } : { mediaId });
  }
  return out;
}

function coerceField(
  value: unknown,
  opts?: { price?: boolean; fallbackMediaId?: string },
): { value: string | number | boolean | null; confidence: number; evidence: Array<{ mediaId: string; quote?: string }> } {
  const row = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const rawValue = opts?.price ? asPriceValue(row.value) : asNullableScalar(row.value);
  return {
    value: rawValue,
    confidence: asConfidence(row.confidence),
    evidence: asEvidence(row.evidence, opts?.fallbackMediaId),
  };
}

/**
 * Tolerates common hy3 / multimodal JSON quirks before strict schema parse:
 * string schemaVersion, string prices/confidence, missing arrays, empty strings.
 */
export function coerceListingExtractionResult(raw: unknown, fallbackMediaId?: string): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const row = raw as Record<string, unknown>;
  const attributes = Array.isArray(row.attributes)
    ? row.attributes.slice(0, 32).flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const attr = item as Record<string, unknown>;
        const key = typeof attr.key === "string" ? attr.key.trim().slice(0, 64) : "";
        const value = asNullableScalar(attr.value);
        if (!key || value == null || value === "") return [];
        return [{
          key,
          value: typeof value === "string" ? value.slice(0, 512) : value,
          confidence: asConfidence(attr.confidence),
          evidence: asEvidence(attr.evidence, fallbackMediaId),
        }];
      })
    : [];
  const warnings = Array.isArray(row.warnings)
    ? row.warnings
        .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 200))
        .slice(0, 16)
    : [];
  return {
    schemaVersion: 1,
    title: coerceField(row.title, { fallbackMediaId }),
    description: coerceField(row.description, { fallbackMediaId }),
    price: coerceField(row.price, { price: true, fallbackMediaId }),
    itemCondition: coerceField(row.itemCondition ?? row.condition, { fallbackMediaId }),
    categorySuggestion: coerceField(row.categorySuggestion ?? row.category, { fallbackMediaId }),
    attributes,
    warnings,
  };
}

export async function requestListingExtraction(input: {
  request: AiJobInput;
  jobs: AiJobRepository;
  now: () => number;
  nextId: () => string;
  provider?: string;
  model?: string;
}): Promise<{ job: AiJobView; deduplicated: boolean }> {
  const result = await input.jobs.enqueue({
    jobId: input.nextId(),
    input: input.request,
    inputHash: listingExtractionInputHash(input.request),
    provider: input.provider ?? "tokenhub",
    model: input.model ?? "glm-5.3-flashx",
    now: input.now(),
  });
  return { job: toAiJobView(result.job), deduplicated: result.deduplicated };
}

function errorCodeOf(error: unknown): string {
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string") {
    return error.code.slice(0, 64);
  }
  return "AI_PROVIDER_FAILED";
}

/** Runs one queued AI job. A failed job never blocks manual listing editing. */
export async function processNextAiExtraction(input: {
  jobs: AiJobRepository;
  provider: AiExtractionProvider;
  now: () => number;
}): Promise<{ status: "idle" | "succeeded" | "retry_wait" | "failed"; job?: AiJobView; usage?: AiUsage }> {
  const job = await input.jobs.claimNext(input.now());
  if (!job) return { status: "idle" };

  try {
    const extracted = await input.provider.extractListing(job.input);
    const fallbackMediaId = job.input.mediaIds[0];
    const parsed = ListingExtractionResultV1Schema.safeParse(
      coerceListingExtractionResult(extracted.result, fallbackMediaId),
    );
    if (!parsed.success || listingExtractionIsEmpty(parsed.data)) {
      const next = await input.jobs.retryOrFail(
        job.jobId,
        parsed.success ? "AI_MEDIA_UNAVAILABLE" : "AI_INVALID_RESULT",
        input.now(),
      );
      return { status: next?.status === "failed" ? "failed" : "retry_wait", job: next && toAiJobView(next) };
    }
    await input.jobs.succeed(job.jobId, parsed.data, extracted.usage, input.now());
    const succeeded = await input.jobs.getForProfile(job.jobId, job.profileId);
    return { status: "succeeded", job: succeeded && toAiJobView(succeeded), usage: extracted.usage };
  } catch (error) {
    const next = await input.jobs.retryOrFail(job.jobId, errorCodeOf(error), input.now());
    return { status: next?.status === "failed" ? "failed" : "retry_wait", job: next && toAiJobView(next) };
  }
}

/** Deterministic in-memory implementation used by unit tests and local fixtures. */
export class MemoryAiJobRepository implements AiJobRepository {
  private readonly jobs = new Map<string, AiJobRecord>();
  private readonly dedupe = new Map<string, string>();
  readonly adoptions: Array<{ jobId: string; profileId: string; fieldKey: string; createdAt: number }> = [];

  async enqueue(input: {
    jobId: string;
    input: AiJobInput;
    inputHash: string;
    provider: string;
    model: string;
    now: number;
  }): Promise<{ job: AiJobRecord; deduplicated: boolean }> {
    const key = `${AI_JOB_TYPE_LISTING_EXTRACTION}:${input.inputHash}:${LISTING_EXTRACTION_SCHEMA_VERSION}`;
    const existingId = this.dedupe.get(key);
    if (existingId) {
      const existing = this.jobs.get(existingId);
      if (existing && (existing.status === "queued" || existing.status === "running")) {
        return { job: structuredClone(existing), deduplicated: true };
      }
      this.dedupe.delete(key);
    }
    const job: AiJobRecord = {
      jobId: input.jobId,
      listingId: input.input.listingId,
      status: "queued",
      attempt: 0,
      retryable: true,
      type: AI_JOB_TYPE_LISTING_EXTRACTION,
      profileId: input.input.profileId,
      input: { ...input.input, mediaIds: [...input.input.mediaIds] },
      inputHash: input.inputHash,
      schemaVersion: LISTING_EXTRACTION_SCHEMA_VERSION,
      provider: input.provider,
      model: input.model,
      createdAt: input.now,
      updatedAt: input.now,
    };
    this.jobs.set(job.jobId, job);
    this.dedupe.set(key, job.jobId);
    return { job: structuredClone(job), deduplicated: false };
  }

  async getForProfile(jobId: string, profileId: string): Promise<AiJobRecord | undefined> {
    const job = this.jobs.get(jobId);
    return job && job.profileId === profileId ? structuredClone(job) : undefined;
  }

  async claimNext(now: number): Promise<AiJobRecord | undefined> {
    const job = [...this.jobs.values()]
      .filter((item) => item.status === "queued")
      .sort((left, right) => left.createdAt - right.createdAt)[0];
    if (!job) return undefined;
    job.status = "running";
    job.attempt += 1;
    job.updatedAt = now;
    return structuredClone(job);
  }

  async succeed(jobId: string, result: ListingExtractionResultV1, usage: AiUsage, now: number): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) throw new Error("ai_job_not_found");
    job.status = "succeeded";
    job.retryable = false;
    job.result = structuredClone(result);
    job.usage = { ...usage };
    job.errorCode = undefined;
    job.updatedAt = now;
  }

  async retryOrFail(jobId: string, errorCode: string, now: number): Promise<AiJobRecord | undefined> {
    const job = this.jobs.get(jobId);
    if (!job) return undefined;
    job.errorCode = errorCode;
    job.updatedAt = now;
    if (job.attempt >= AI_JOB_MAX_ATTEMPTS) {
      job.status = "failed";
      job.retryable = false;
    } else {
      job.status = "queued";
      job.retryable = true;
    }
    return structuredClone(job);
  }

  async recordAdoption(jobId: string, profileId: string, fieldKeys: string[], now: number): Promise<void> {
    const job = await this.getForProfile(jobId, profileId);
    if (!job || job.status !== "succeeded") throw new Error("ai_job_not_adoptable");
    for (const fieldKey of fieldKeys) this.adoptions.push({ jobId, profileId, fieldKey, createdAt: now });
  }
}

export function isTerminalAiJobStatus(status: AiJobStatus): boolean {
  return status === "succeeded" || status === "failed" || status === "cancelled";
}
