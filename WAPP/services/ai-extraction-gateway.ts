import {
  AI_EXTRACTION_CORE_CONFIDENCE_MIN,
  AiJobViewSchema,
  isListingConditionValue,
  type AiJobView,
  type AiJobStatus,
} from "@dormdeal/contracts";

import { api } from "./runtime";
import { ApiError } from "./api/errors";
import { categoryLabelFromSuggestion } from "../features/listing-editor/categories";

export type AdoptableAiSuggestions = {
  /** Editor form fields (camelCase UI names). */
  fields: Partial<Record<"title" | "description" | "price" | "condition" | "category", string>>;
  /** Adoption telemetry keys matching ListingExtractionResultV1. */
  fieldKeys: string[];
  lowConfidence: boolean;
};

const AI_JOB_STATUSES = new Set<string>(["queued", "running", "succeeded", "failed", "cancelled"]);

/** Tolerant decode: never surface Zod noise as INVALID_RESPONSE for a queued job. */
export function decodeAiJobView(row: unknown): AiJobView {
  const strict = AiJobViewSchema.safeParse(row);
  if (strict.success) return strict.data;
  if (!row || typeof row !== "object") throw new ApiError("INVALID_RESPONSE");
  const data = row as Record<string, unknown>;
  const jobId = typeof data.jobId === "string" ? data.jobId.trim() : "";
  const listingId = typeof data.listingId === "string" ? data.listingId.trim() : "";
  const status = typeof data.status === "string" ? data.status : "";
  if (!jobId || !listingId || !AI_JOB_STATUSES.has(status)) throw new ApiError("INVALID_RESPONSE");
  const attemptRaw = typeof data.attempt === "number" ? data.attempt : Number(data.attempt);
  const view: AiJobView = {
    jobId: jobId.slice(0, 64),
    listingId: listingId.slice(0, 64),
    status: status as AiJobStatus,
    attempt: Number.isFinite(attemptRaw) && attemptRaw >= 0 ? Math.trunc(attemptRaw) : 0,
    retryable: data.retryable === true || status === "queued" || status === "running",
  };
  if (typeof data.errorCode === "string" && data.errorCode.trim()) {
    view.errorCode = data.errorCode.trim().slice(0, 64);
  }
  const result = AiJobViewSchema.shape.result.safeParse(data.result);
  if (result.success && result.data) view.result = result.data;
  return view;
}

export function requestListingAiExtraction(input: {
  listingId: string;
  mediaIds: string[];
  title?: string;
  description?: string;
  hint?: string;
}): Promise<{ job: AiJobView; deduplicated: boolean }> {
  return api.request("listing.aiExtract.request", input, {
    decode: (row) => {
      const data = row as { job?: unknown; deduplicated?: unknown };
      return {
        job: decodeAiJobView(data.job),
        deduplicated: Boolean(data.deduplicated),
      };
    },
  });
}

export function getAiExtractionJob(jobId: string): Promise<AiJobView> {
  return api.request("aiJob.get", { jobId }, { decode: decodeAiJobView });
}

export function recordAiExtractionAdoption(jobId: string, fieldKeys: string[]): Promise<void> {
  // Telemetry only: the editor applies these suggestions locally and the seller
  // must still review and publish the listing explicitly.
  return api.request("listing.aiExtract.adopt", { jobId, fieldKeys }, { decode: () => undefined });
}

/**
 * Maps API extraction result → editor fields.
 * API: itemCondition / categorySuggestion
 * UI:  condition / category
 */
export function toAdoptableSuggestions(job: AiJobView): AdoptableAiSuggestions {
  const fields: AdoptableAiSuggestions["fields"] = {};
  const fieldKeys: string[] = [];
  if (job.status !== "succeeded" || !job.result) return { fields, fieldKeys, lowConfidence: false };
  // Price is often null from photos — only title/description drive the low-confidence banner.
  const lowConfidence = [job.result.title, job.result.description].some(
    (field) => field.value == null || field.confidence < AI_EXTRACTION_CORE_CONFIDENCE_MIN,
  );
  if (typeof job.result.title.value === "string") {
    fields.title = job.result.title.value;
    fieldKeys.push("title");
  }
  if (typeof job.result.description.value === "string") {
    fields.description = job.result.description.value;
    fieldKeys.push("description");
  }
  if (typeof job.result.price.value === "number") {
    fields.price = String(job.result.price.value);
    fieldKeys.push("price");
  }
  if (isListingConditionValue(job.result.itemCondition.value)) {
    fields.condition = job.result.itemCondition.value;
    fieldKeys.push("itemCondition");
  }
  const category = categoryLabelFromSuggestion(job.result.categorySuggestion.value);
  if (category) {
    fields.category = category;
    fieldKeys.push("categorySuggestion");
  }
  return { fields, fieldKeys, lowConfidence };
}
