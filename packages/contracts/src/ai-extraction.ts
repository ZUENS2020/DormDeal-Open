import { z } from "zod";

import { LISTING_CONDITIONS } from "./listing.js";

export const LISTING_EXTRACTION_SCHEMA_VERSION = 1 as const;

/** Shared by worker/domain (needs_edit) and miniapp (low-confidence banner). */
export const AI_EXTRACTION_CORE_CONFIDENCE_MIN = 0.6 as const;

/**
 * Adoption telemetry keys match the extraction result shape.
 * Editor form fields use `condition` / `category` — map via miniapp adoption helpers.
 */
export const LISTING_EXTRACTION_ADOPT_KEYS = [
  "title",
  "description",
  "price",
  "itemCondition",
  "categorySuggestion",
] as const;
export type ListingExtractionAdoptKey = (typeof LISTING_EXTRACTION_ADOPT_KEYS)[number];

export function isListingConditionValue(value: unknown): value is (typeof LISTING_CONDITIONS)[number] {
  return typeof value === "string" && (LISTING_CONDITIONS as readonly string[]).includes(value);
}

const ConfidenceSchema = z.number().min(0).max(1);

export const ListingExtractionEvidenceSchema = z.object({
  mediaId: z.string().min(1).max(32),
  quote: z.string().trim().min(1).max(240).optional(),
});

export const ListingExtractionFieldSchema = z.object({
  value: z.union([z.string().trim().min(1).max(2000), z.number().finite(), z.boolean()]).nullable(),
  confidence: ConfidenceSchema,
  evidence: z.array(ListingExtractionEvidenceSchema).max(8),
});

export const ListingExtractionAttributeSchema = z.object({
  key: z.string().trim().min(1).max(64),
  value: z.union([z.string().trim().min(1).max(512), z.number().finite(), z.boolean()]),
  confidence: ConfidenceSchema,
  evidence: z.array(ListingExtractionEvidenceSchema).max(8),
});

/**
 * The versioned, suggestion-only payload returned by listing AI extraction.
 * No field is safe to publish until the seller explicitly adopts it.
 */
export const ListingExtractionResultV1Schema = z.object({
  schemaVersion: z.literal(LISTING_EXTRACTION_SCHEMA_VERSION),
  title: ListingExtractionFieldSchema,
  description: ListingExtractionFieldSchema,
  price: ListingExtractionFieldSchema,
  itemCondition: ListingExtractionFieldSchema,
  categorySuggestion: ListingExtractionFieldSchema,
  attributes: z.array(ListingExtractionAttributeSchema).max(32),
  warnings: z.array(z.string().trim().min(1).max(200)).max(16),
});

export type ListingExtractionResultV1 = z.infer<typeof ListingExtractionResultV1Schema>;

export const ListingAiExtractRequestSchema = z.object({
  listingId: z.string().trim().min(1).max(32),
  mediaIds: z.array(z.string().trim().min(1).max(32)).min(1).max(9),
  /** @deprecated prefer title + description; kept for older clients */
  hint: z.string().trim().max(500).optional(),
  /** Seller draft title — model should improve, not discard */
  title: z.string().trim().max(80).optional(),
  /** Seller draft description — model should improve, not discard */
  description: z.string().trim().max(2000).optional(),
});

export type ListingAiExtractRequest = z.infer<typeof ListingAiExtractRequestSchema>;

export const AiJobStatusSchema = z.enum(["queued", "running", "succeeded", "failed", "cancelled"]);
export type AiJobStatus = z.infer<typeof AiJobStatusSchema>;

export const AiJobViewSchema = z.object({
  jobId: z.string().min(1).max(64),
  listingId: z.string().min(1).max(32),
  status: AiJobStatusSchema,
  attempt: z.number().int().nonnegative(),
  retryable: z.boolean(),
  result: ListingExtractionResultV1Schema.optional(),
  errorCode: z.string().min(1).max(64).optional(),
});

export type AiJobView = z.infer<typeof AiJobViewSchema>;

export const ListingAiExtractAdoptSchema = z.object({
  jobId: z.string().trim().min(1).max(32),
  fieldKeys: z.array(z.string().trim().min(1).max(64)).min(1).max(32),
});

export type ListingAiExtractAdopt = z.infer<typeof ListingAiExtractAdoptSchema>;
