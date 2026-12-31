import { newId } from "@dormdeal/shared";

import type { ListingRecord, ListingStore, StorageAdapter } from "./listing.js";
import { toDraftView, type ListingResult } from "./listing.js";

export type ModerationDecision = {
  result: "passed" | "needs_edit" | "manual_review" | "blocked";
  labels: string[];
  severity: "none" | "low" | "medium" | "high";
  confidence: number;
  provider: string;
  providerRequestId: string;
  message: string | null;
  /** Truncated model output for audit; never includes the full prompt. */
  modelOutput?: string | null;
};

export const MODERATION_MODEL_OUTPUT_MAX = 8_192;

export function truncateModelOutput(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  return trimmed.length > MODERATION_MODEL_OUTPUT_MAX
    ? trimmed.slice(0, MODERATION_MODEL_OUTPUT_MAX)
    : trimmed;
}

export function moderationDecisionJson(decision: ModerationDecision): Record<string, unknown> {
  return {
    result: decision.result,
    labels: decision.labels,
    severity: decision.severity,
    confidence: decision.confidence,
    provider: decision.provider,
    providerRequestId: decision.providerRequestId,
    message: decision.message,
  };
}

export type ModerationReviewInput = {
  title: string;
  description: string;
  objectPaths: string[];
  imageUrls?: string[];
};

export type ModerationAdapter = {
  review(input: ModerationReviewInput): Promise<ModerationDecision>;
};

const RESULTS = ["passed", "needs_edit", "manual_review", "blocked"] as const;
const SEVERITIES = ["none", "low", "medium", "high"] as const;

function isResult(value: unknown): value is ModerationDecision["result"] {
  return typeof value === "string" && (RESULTS as readonly string[]).includes(value);
}

function isSeverity(value: unknown): value is ModerationDecision["severity"] {
  return typeof value === "string" && (SEVERITIES as readonly string[]).includes(value);
}

export function extractJsonObject(raw: string): string | null {
  // GLM / reasoning models may wrap JSON in <think>…</think> or prose.
  const trimmed = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\/?think>/gi, "")
    .trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed);
  const candidate = (fenced?.[1] ?? trimmed).trim();
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  return candidate.slice(start, end + 1);
}

export function parseModerationModelText(
  raw: string,
): Omit<ModerationDecision, "provider" | "providerRequestId"> | null {
  const jsonText = extractJsonObject(raw);
  if (!jsonText) return null;
  try {
    const parsed: unknown = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== "object") return null;
    const rec = parsed as Record<string, unknown>;
    if (!isResult(rec.result) || !isSeverity(rec.severity)) return null;
    const labels = Array.isArray(rec.labels)
      ? rec.labels.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
    const confidence =
      typeof rec.confidence === "number" && Number.isFinite(rec.confidence)
        ? Math.min(1, Math.max(0, rec.confidence))
        : rec.result === "passed"
          ? 0.6
          : 0.5;
    const message =
      typeof rec.message === "string" && rec.message.trim() ? rec.message.trim().slice(0, 200) : null;
    return { result: rec.result, labels, severity: rec.severity, confidence, message };
  } catch {
    return null;
  }
}

export const MODERATION_MODEL_PROMPT = `你是校园二手交易平台 DormDeal 的内容安全审核员。同时审文字和图片。
只返回一个 JSON 对象，不要 markdown，不要解释。字段：
{"result":"passed|needs_edit|manual_review|blocked","labels":["..."],"severity":"none|low|medium|high","confidence":0.0,"message":"给发布者的一句中文说明或null"}
判定：
- blocked：违禁（枪支弹药、毒品、爆炸物、色情、发票、代考代写、考试答案、明显欺诈）
- needs_edit：缺关键信息、图文不符、图片无法辨认商品、广告垃圾
- manual_review：拿不准
- passed：正常校园闲置/教材/数码/日用
图片与标题描述一并判断。`;

export function createModelModerationAdapter(opts: {
  complete: (input: {
    title: string;
    description: string;
    imageUrls: string[];
  }) => Promise<string>;
  provider?: string;
  maxImages?: number;
  requestId?: () => string;
}): ModerationAdapter {
  const provider = opts.provider ?? "cloudbase-ai";
  const maxImages = Math.min(8, Math.max(1, opts.maxImages ?? 4));
  const requestId = opts.requestId ?? (() => newId("mdr_"));
  return {
    async review(input) {
      if (!input.title.trim() || input.objectPaths.length === 0) {
        return {
          result: "needs_edit",
          labels: ["incomplete"],
          severity: "low",
          confidence: 0.9,
          provider,
          providerRequestId: requestId(),
          message: "请补充标题和照片后再发布",
        };
      }
      const imageUrls = (input.imageUrls ?? []).filter((url) => url.trim().length > 0).slice(0, maxImages);
      if (imageUrls.length === 0) {
        return {
          result: "manual_review",
          labels: ["image_unavailable"],
          severity: "medium",
          confidence: 0,
          provider,
          providerRequestId: requestId(),
          message: "图片暂时无法送审，已交给人工复核",
        };
      }
      try {
        const raw = await opts.complete({
          title: input.title,
          description: input.description,
          imageUrls,
        });
        const parsed = parseModerationModelText(raw);
        if (!parsed) {
          return {
            result: "manual_review",
            labels: ["ai_parse_failed"],
            severity: "medium",
            confidence: 0,
            provider,
            providerRequestId: requestId(),
            message: "自动审核未完成，已交给人工复核",
            modelOutput: truncateModelOutput(raw),
          };
        }
        return {
          ...parsed,
          provider,
          providerRequestId: requestId(),
          modelOutput: truncateModelOutput(raw),
        };
      } catch (error) {
        const reason =
          error && typeof error === "object" && "code" in error && typeof (error as { code: unknown }).code === "string"
            ? (error as { code: string }).code
            : error instanceof Error
              ? error.message.slice(0, 64)
              : "unknown";
        return {
          result: "manual_review",
          labels: ["ai_unavailable", reason],
          severity: "medium",
          confidence: 0,
          provider,
          providerRequestId: requestId(),
          message: "自动审核暂时不可用，已交给人工复核",
          modelOutput: truncateModelOutput(reason),
        };
      }
    },
  };
}

const BLOCKED_PATTERNS = [/枪支/, /毒品/, /炸药/, /发票/, /色情/];
const REVIEW_PATTERNS = [/代打卡/, /考试答案/, /代考/];

export function createDisabledModerationAdapter(requestId: () => string = () => newId("mdr_")): ModerationAdapter {
  return {
    async review() {
      return {
        result: "manual_review",
        labels: ["ai_disabled"],
        severity: "medium",
        confidence: 0,
        provider: "disabled",
        providerRequestId: requestId(),
        message: "自动审核已关闭，已交给人工复核",
      };
    },
  };
}

export function createHeuristicModerationAdapter(
  requestId = () => newId("mdr_"),
): ModerationAdapter {
  return {
    async review(input) {
      const haystack = `${input.title}\n${input.description}`;
      if (BLOCKED_PATTERNS.some((pattern) => pattern.test(haystack))) {
        return {
          result: "blocked",
          labels: ["prohibited"],
          severity: "high",
          confidence: 0.99,
          provider: "heuristic-v1",
          providerRequestId: requestId(),
          message: "内容未通过安全审核",
        };
      }
      if (REVIEW_PATTERNS.some((pattern) => pattern.test(haystack))) {
        return {
          result: "manual_review",
          labels: ["uncertain"],
          severity: "medium",
          confidence: 0.4,
          provider: "heuristic-v1",
          providerRequestId: requestId(),
          message: "正在人工复核，请稍候",
        };
      }
      if (!input.title.trim() || input.objectPaths.length === 0) {
        return {
          result: "needs_edit",
          labels: ["incomplete"],
          severity: "low",
          confidence: 0.9,
          provider: "heuristic-v1",
          providerRequestId: requestId(),
          message: "请补充标题和照片后再发布",
        };
      }
      return {
        result: "passed",
        labels: [],
        severity: "none",
        confidence: 0.7,
        provider: "heuristic-v1",
        providerRequestId: requestId(),
        message: null,
      };
    },
  };
}

export async function applyListingModeration(
  store: ListingStore,
  storage: StorageAdapter,
  adapter: ModerationAdapter,
  input: { listingId: string; now: number; requestId: string },
): Promise<ListingResult<ReturnType<typeof toDraftView>>> {
  const snapshot = await store.get(input.listingId);
  if (!snapshot) return { ok: false, code: "RESOURCE_NOT_FOUND" };
  if (snapshot.status === "active" || snapshot.status === "blocked" || snapshot.status === "needs_edit") {
    return { ok: true, data: toDraftView(snapshot) };
  }
  if (snapshot.status !== "moderation_pending") {
    return { ok: false, code: "INVALID_STATE", details: { status: snapshot.status } };
  }

  const objectPaths = snapshot.media.map((item) => item.objectPath);
  const imageUrls: string[] = [];
  if (typeof storage.tempUrl === "function") {
    for (const item of snapshot.media.slice(0, 8)) {
      const url = await storage.tempUrl(item.objectPath);
      if (url) imageUrls.push(url);
    }
  }
  const decision = await adapter.review({
    title: snapshot.title,
    description: snapshot.description,
    objectPaths,
    imageUrls,
  });
  await store.insertModerationResult({
    id: newId("mdr_"),
    listingId: snapshot.listingId,
    provider: decision.provider,
    result: decision.result,
    labels: decision.labels,
    severity: decision.severity,
    confidence: decision.confidence,
    message: decision.message,
    providerRequestId: decision.providerRequestId,
    decisionJson: moderationDecisionJson(decision),
    modelOutput: truncateModelOutput(decision.modelOutput),
  });

  if (decision.result === "manual_review") {
    const next: ListingRecord = {
      ...snapshot,
      feedback: "manual_review",
      feedbackMessage: decision.message,
      updatedAt: input.now,
      version: snapshot.version + 1,
    };
    const saved = await store.save(next);
    if (!saved) return { ok: false, code: "CONFLICT" };
    const updated = await store.get(snapshot.listingId);
    return updated
      ? { ok: true, data: toDraftView(updated) }
      : { ok: false, code: "INTERNAL" };
  }

  if (decision.result === "needs_edit" || decision.result === "blocked") {
    const toStatus = decision.result === "blocked" ? "blocked" : "needs_edit";
    const next: ListingRecord = {
      ...snapshot,
      status: toStatus,
      feedback: toStatus,
      feedbackMessage: decision.message,
      updatedAt: input.now,
      version: snapshot.version + 1,
    };
    const saved = await store.save(next);
    if (!saved) return { ok: false, code: "CONFLICT" };
    await store.appendStatusHistory({
      id: newId("lsh_"),
      listingId: snapshot.listingId,
      fromStatus: snapshot.status,
      toStatus,
      actorId: snapshot.sellerId,
      reason: decision.result,
      requestId: input.requestId,
    });
    await store.insertOutbox({
      eventId: newId("evt_"),
      eventType: `listing.${toStatus}`,
      aggregateType: "listing",
      aggregateId: snapshot.listingId,
      payload: {
        listingId: snapshot.listingId,
        profileId: snapshot.sellerId,
        requestId: input.requestId,
      },
    });
    const updated = await store.get(snapshot.listingId);
    return updated
      ? { ok: true, data: toDraftView(updated) }
      : { ok: false, code: "INTERNAL" };
  }

  const publicMedia = [];
  for (const item of snapshot.media) {
    const toPath = `listing-public/${snapshot.schoolId}/${snapshot.listingId}/${item.mediaId}.jpg`;
    await storage.copy(item.objectPath, toPath);
    publicMedia.push({
      ...item,
      bucketId: "listing-public",
      objectPath: toPath,
      moderationStatus: "passed" as const,
    });
  }
  await store.replaceMedia(snapshot.listingId, publicMedia);
  const next: ListingRecord = {
    ...snapshot,
    status: "active",
    feedback: "none",
    feedbackMessage: null,
    publishedAt: input.now,
    updatedAt: input.now,
    version: snapshot.version + 1,
  };
  const saved = await store.save(next);
  if (!saved) return { ok: false, code: "CONFLICT" };
  await store.appendStatusHistory({
    id: newId("lsh_"),
    listingId: snapshot.listingId,
    fromStatus: snapshot.status,
    toStatus: "active",
    actorId: snapshot.sellerId,
    reason: "moderation_passed",
    requestId: input.requestId,
  });
  await store.insertOutbox({
    eventId: newId("evt_"),
    eventType: "listing.activated",
    aggregateType: "listing",
    aggregateId: snapshot.listingId,
    payload: { listingId: snapshot.listingId, requestId: input.requestId },
  });
  const updated = await store.get(snapshot.listingId);
  return updated ? { ok: true, data: toDraftView(updated) } : { ok: false, code: "INTERNAL" };
}
