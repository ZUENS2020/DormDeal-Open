import { LISTING_CATEGORIES } from "./catalog.js";
import { MODERATION_MODEL_PROMPT } from "./moderation.js";

export const APP_SETTINGS_FLAG_KEY = "app_settings";
export const AI_MODEL_ID_PATTERN = /^[a-z0-9._-]{1,32}$/i;
export const CATEGORY_ID_PATTERN = /^cat_[a-z0-9_]{1,28}$/i;

export type AppSettings = {
  policy: {
    enforceCampus: boolean;
    imEnabled: boolean;
    matchingEnabled: boolean;
  };
  ai: {
    moderationEnabled: boolean;
    moderationModel: string;
    moderationGroup: string;
    moderationPrompt: string;
    moderationMaxImages: number;
    extractEnabled: boolean;
    extractModel: string;
    embeddingEnabled: boolean;
    embeddingModel: string;
    embeddingDimension: number;
  };
  limits: {
    maxListingMedia: number;
    maxWantedMedia: number;
    maxUploadMb: number;
    draftTtlDays: number;
  };
};

export type CategorySetting = {
  id: string;
  code: string;
  name: string;
  status: "active" | "disabled";
  sortOrder: number;
};

export type CapabilityStatus = {
  cloudbaseAi: boolean;
  campusIds: boolean;
  im: boolean;
  tokenhubEmbeddings: boolean;
};

export type AppLimits = {
  maxListingMedia: number;
  maxWantedMedia: number;
  maxUploadBytes: number;
  draftTtlMs: number;
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  policy: {
    enforceCampus: true,
    imEnabled: true,
    matchingEnabled: true,
  },
  ai: {
    moderationEnabled: true,
    moderationModel: "glm-5.3-flashx",
    moderationGroup: "tokenhub",
    moderationPrompt: MODERATION_MODEL_PROMPT,
    moderationMaxImages: 2,
    extractEnabled: true,
    extractModel: "glm-5.3-flashx",
    embeddingEnabled: true,
    embeddingModel: "kinfra-vl-embedding-8b",
    embeddingDimension: 4096,
  },
  limits: {
    maxListingMedia: 9,
    maxWantedMedia: 6,
    maxUploadMb: 10,
    draftTtlDays: 14,
  },
};

export function defaultAppSettings(env: { enforceCampus?: boolean; moderationModel?: string } = {}): AppSettings {
  const model = env.moderationModel?.trim();
  return {
    ...DEFAULT_APP_SETTINGS,
    policy: {
      ...DEFAULT_APP_SETTINGS.policy,
      enforceCampus: env.enforceCampus ?? DEFAULT_APP_SETTINGS.policy.enforceCampus,
    },
    ai: {
      ...DEFAULT_APP_SETTINGS.ai,
      moderationModel: model && AI_MODEL_ID_PATTERN.test(model) ? model : DEFAULT_APP_SETTINGS.ai.moderationModel,
    },
  };
}

export function seedCategorySettings(): CategorySetting[] {
  return LISTING_CATEGORIES.map((item, index) => ({
    id: item.id,
    code: item.code,
    name: item.name,
    status: "active",
    sortOrder: (index + 1) * 10,
  }));
}

function asBool(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  if (value === 1 || value === "1" || value === "true") return true;
  if (value === 0 || value === "0" || value === "false") return false;
  return fallback;
}

function asInt(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

function asModel(value: unknown, fallback: string): string {
  if (typeof value === "string" && AI_MODEL_ID_PATTERN.test(value.trim())) return value.trim();
  return fallback;
}

function asPrompt(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const text = value.trim();
  if (text.length < 20 || text.length > 4000) return fallback;
  return text;
}

export const EMBEDDING_DIMENSIONS = [256, 512, 768, 1024, 1536, 2048, 2560, 4096] as const;
const LEGACY_EMBEDDING_MODELS = new Set(["qwen3.7-text-embedding", "text-embedding-v4"]);
const TOKENHUB_EMBEDDING_DIM: Record<string, number> = {
  "kinfra-vl-embedding-8b": 4096,
  "kinfra-vl-embedding-2b": 2048,
  "kinfra-text-embedding-4b": 2560,
  "kinfra-text-embedding-0.6b": 1024,
};

function asEmbeddingDim(value: unknown, fallback: number): number {
  const n = asInt(value, fallback, 256, 4096);
  return EMBEDDING_DIMENSIONS.reduce(
    (best, dim) => (Math.abs(dim - n) < Math.abs(best - n) ? dim : best),
    fallback,
  );
}

function asEmbeddingModel(value: unknown, fallback: string): string {
  const model = asModel(value, fallback);
  return LEGACY_EMBEDDING_MODELS.has(model) ? fallback : model;
}

function nested(raw: Record<string, unknown>, key: string): Record<string, unknown> {
  const value = raw[key];
  return value && typeof value === "object" ? (value as Record<string, unknown>) : raw;
}

export function parseAppSettings(raw: unknown, fallback: AppSettings = DEFAULT_APP_SETTINGS): AppSettings {
  const rec = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const policy = nested(rec, "policy");
  const ai = nested(rec, "ai");
  const limits = nested(rec, "limits");
  const embeddingModel = asEmbeddingModel(ai.embeddingModel, fallback.ai.embeddingModel);
  return {
    policy: {
      enforceCampus: asBool(policy.enforceCampus, fallback.policy.enforceCampus),
      imEnabled: asBool(policy.imEnabled, fallback.policy.imEnabled),
      matchingEnabled: asBool(policy.matchingEnabled, fallback.policy.matchingEnabled),
    },
    ai: {
      moderationEnabled: asBool(ai.moderationEnabled, fallback.ai.moderationEnabled),
      moderationModel: asModel(ai.moderationModel, fallback.ai.moderationModel),
      moderationGroup: asModel(ai.moderationGroup, fallback.ai.moderationGroup),
      moderationPrompt: asPrompt(ai.moderationPrompt, fallback.ai.moderationPrompt),
      moderationMaxImages: asInt(ai.moderationMaxImages, fallback.ai.moderationMaxImages, 1, 8),
      extractEnabled: asBool(ai.extractEnabled, fallback.ai.extractEnabled),
      extractModel: asModel(ai.extractModel, fallback.ai.extractModel),
      embeddingEnabled: asBool(ai.embeddingEnabled, fallback.ai.embeddingEnabled),
      embeddingModel,
      embeddingDimension:
        TOKENHUB_EMBEDDING_DIM[embeddingModel] ??
        asEmbeddingDim(ai.embeddingDimension, fallback.ai.embeddingDimension),
    },
    limits: {
      maxListingMedia: asInt(limits.maxListingMedia, fallback.limits.maxListingMedia, 1, 12),
      maxWantedMedia: asInt(limits.maxWantedMedia, fallback.limits.maxWantedMedia, 1, 9),
      maxUploadMb: asInt(limits.maxUploadMb, fallback.limits.maxUploadMb, 1, 20),
      draftTtlDays: asInt(limits.draftTtlDays, fallback.limits.draftTtlDays, 1, 60),
    },
  };
}

function writeModel(value: unknown): boolean {
  return typeof value !== "string" || AI_MODEL_ID_PATTERN.test(value.trim());
}

function writePrompt(value: unknown): boolean {
  if (typeof value !== "string") return true;
  const text = value.trim();
  return text.length >= 20 && text.length <= 4000;
}

export function parseSettingsWrite(body: unknown): AppSettings | null {
  if (!body || typeof body !== "object" || !("settings" in body)) return null;
  const settings = (body as { settings?: unknown }).settings;
  if (!settings || typeof settings !== "object") return null;
  const rec = settings as {
    ai?: {
      moderationModel?: unknown;
      extractModel?: unknown;
      embeddingModel?: unknown;
      moderationPrompt?: unknown;
    };
  };
  if (
    !writeModel(rec.ai?.moderationModel) ||
    !writeModel(rec.ai?.extractModel) ||
    !writeModel(rec.ai?.embeddingModel) ||
    !writePrompt(rec.ai?.moderationPrompt)
  ) {
    return null;
  }
  return parseAppSettings(settings);
}

export function parseCategoryWrites(body: unknown): CategorySetting[] | null {
  if (!body || typeof body !== "object" || !("categories" in body)) return null;
  const raw = (body as { categories?: unknown }).categories;
  if (raw === undefined) return null;
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const items: CategorySetting[] = [];
  for (const row of raw) {
    if (!row || typeof row !== "object") return null;
    const rec = row as Record<string, unknown>;
    const id = typeof rec.id === "string" ? rec.id.trim() : "";
    const code = typeof rec.code === "string" ? rec.code.trim() : "";
    const name = typeof rec.name === "string" ? rec.name.trim() : "";
    const status = rec.status === "disabled" ? "disabled" : rec.status === "active" ? "active" : null;
    const sortRaw = typeof rec.sortOrder === "number" ? rec.sortOrder : Number(rec.sortOrder);
    if (!CATEGORY_ID_PATTERN.test(id) || !code || !name || !status || !Number.isInteger(sortRaw)) return null;
    if (name.length > 64 || code.length > 64) return null;
    items.push({
      id,
      code,
      name,
      status,
      sortOrder: Math.min(9999, Math.max(0, sortRaw)),
    });
  }
  return items;
}

export function settingsToLimits(settings: AppSettings): AppLimits {
  return {
    maxListingMedia: settings.limits.maxListingMedia,
    maxWantedMedia: settings.limits.maxWantedMedia,
    maxUploadBytes: settings.limits.maxUploadMb * 1024 * 1024,
    draftTtlMs: settings.limits.draftTtlDays * 24 * 60 * 60 * 1000,
  };
}
