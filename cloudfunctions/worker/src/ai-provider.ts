import type { AiExtractionProvider, AiUsage } from "@dormdeal/domain";
import { LISTING_CONDITIONS } from "@dormdeal/contracts";
import { execSql } from "@dormdeal/runtime";
import { logJson } from "@dormdeal/shared";
import cloud from "wx-server-sdk";

import { tokenHubVisionChat } from "../../runtime/ai-chat.js";
import { cloudFileIdFor } from "../../runtime/storage.js";

const DEFAULT_EXTRACT_MODEL = "glm-5.3-flashx";
/** One photo keeps TokenHub latency reasonable; more photos rarely improve campus listings. */
const MAX_EXTRACT_IMAGES = 1;
const CONDITION_OPTIONS = LISTING_CONDITIONS.join(" / ");

function rowsOf(value: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(value)) return value as Array<Record<string, unknown>>;
  if (value && typeof value === "object" && "data" in value) return rowsOf(value.data);
  if (value && typeof value === "object" && "executeResultList" in value && Array.isArray(value.executeResultList)) {
    return value.executeResultList as Array<Record<string, unknown>>;
  }
  return [];
}

function extractionPrompt(input: {
  mediaIds: string[];
  title?: string;
  description?: string;
  hint?: string;
}): string {
  const draftTitle = input.title?.trim() || "";
  const draftDescription = input.description?.trim() || input.hint?.trim() || "";
  return [
    "你是校园二手交易平台 DormDeal 的商品文案助手。根据照片写/改发布文案。只返回 JSON，不要 markdown。",
    'Schema: {"schemaVersion":1,"title":{"value":string|null,"confidence":0-1,"evidence":[{"mediaId":string}]},"description":{"value":string|null,"confidence":0-1,"evidence":[]},"price":{"value":number|null,"confidence":0-1,"evidence":[]},"itemCondition":{"value":string|null,"confidence":0-1,"evidence":[]},"categorySuggestion":{"value":string|null,"confidence":0-1,"evidence":[]},"attributes":[],"warnings":[]}',
    "硬性要求：",
    "1) 始终用中文填写 title 与 description；description 必须非空，写 2～4 句，包含品类/外观/可见磨损或配件，方便同学判断成色。",
    `2) itemCondition.value 只能是：${CONDITION_OPTIONS}。根据照片可见状态估算，不得留空（看不清也选最接近的并在 warnings 说明）。`,
    "3) 若卖家已写标题/详情：在其事实基础上润色补全（语气更清晰、补照片信息），保留卖家明确说的价格/配件/瑕疵；不要整段推倒重写成无关内容。",
    "4) 若卖家未写：完全依据照片生成。",
    "5) price.value 仅当照片可见标价或卖家文案已给出数字时填写（单位元）；否则 null，confidence 0。缺价格不算失败。",
    "6) 对照片能看清的字段 confidence 给 0.7～0.9；只有猜的才低于 0.6。不要无故给低分。",
    `mediaIds 顺序：${input.mediaIds.join(", ")}`,
    draftTitle ? `卖家已写标题（请改进，勿丢弃关键信息）：${draftTitle}` : "卖家尚未填写标题。",
    draftDescription ? `卖家已写详情（请改进，勿丢弃关键信息）：${draftDescription}` : "卖家尚未填写详情。",
  ].join("\n");
}

function parseModelJson(text: string): unknown {
  let trimmed = text.trim();
  // GLM / reasoning models may wrap JSON in thinking or prose.
  trimmed = trimmed
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .replace(/<\/?think>/gi, "")
    .trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // continue
      }
    }
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        // continue
      }
    }
    throw Object.assign(new Error("ai_invalid_json"), { code: "AI_INVALID_RESULT" });
  }
}

async function resolveImageUrls(objectPaths: string[]): Promise<string[]> {
  const urls: string[] = [];
  for (const objectPath of objectPaths.slice(0, MAX_EXTRACT_IMAGES)) {
    const fileID = cloudFileIdFor(objectPath);
    // Prefer base64 — TokenHub often cannot fetch private COS temp HTTPS URLs.
    try {
      const downloaded = await cloud.downloadFile({ fileID });
      const content = (downloaded as { fileContent?: Buffer }).fileContent;
      if (content && content.length > 0 && content.length <= 4 * 1024 * 1024) {
        const lower = objectPath.toLowerCase();
        const mime = lower.endsWith(".png")
          ? "image/png"
          : lower.endsWith(".webp")
            ? "image/webp"
            : "image/jpeg";
        urls.push(`data:${mime};base64,${content.toString("base64")}`);
        continue;
      }
    } catch {
      // fall through
    }
    try {
      const temp = await cloud.getTempFileURL({ fileList: [fileID] });
      const https = temp.fileList?.[0]?.tempFileURL;
      if (https && /^https?:\/\//i.test(https)) urls.push(https);
    } catch {
      // skip
    }
  }
  return urls;
}

export function createListingExtractionProvider(opts: {
  model?: string;
  apiKey?: string;
  timeoutMs?: number;
} = {}): AiExtractionProvider {
  const model = opts.model?.trim() || process.env.EXTRACT_MODEL?.trim() || DEFAULT_EXTRACT_MODEL;
  const apiKey = opts.apiKey?.trim() || process.env.TOKENHUB_API_KEY?.trim() || "";
  const timeoutMs = opts.timeoutMs ?? 90_000;
  return {
    async extractListing(input) {
      if (!apiKey) throw Object.assign(new Error("tokenhub_api_key_missing"), { code: "AI_PROVIDER_FAILED" });
      const mediaRows = await Promise.all(input.mediaIds.map(async (mediaId) => {
        const response = await execSql(
          "SELECT id, object_path FROM listing_media WHERE id = ? AND listing_id = ? AND kind = 'image' AND moderation_status <> 'rejected' LIMIT 1",
          [mediaId, input.listingId],
        );
        return rowsOf(response)[0];
      }));
      const objectPaths = mediaRows
        .map((row) => (row && typeof row.object_path === "string" ? row.object_path : ""))
        .filter(Boolean);
      if (objectPaths.length === 0) {
        throw Object.assign(new Error("no_extractable_media"), { code: "AI_MEDIA_UNAVAILABLE" });
      }
      const imageUrls = await resolveImageUrls(objectPaths);
      if (imageUrls.length === 0) {
        throw Object.assign(new Error("no_extractable_media"), { code: "AI_MEDIA_UNAVAILABLE" });
      }
      const firstUrl = imageUrls[0] ?? "";
      logJson("info", "ai-extract", {
        service: "worker",
        action: "listing.aiExtract",
        model,
        imageCount: imageUrls.length,
        urlKind: firstUrl.startsWith("data:") ? "data" : "https",
        dataChars: firstUrl.startsWith("data:") ? firstUrl.length : 0,
      });

      const started = Date.now();
      const chat = await tokenHubVisionChat({
        apiKey,
        model,
        timeoutMs,
        maxTokens: 1600,
        content: [
          ...imageUrls.map((url) => ({
            type: "image_url" as const,
            image_url: { url },
          })),
          {
            type: "text",
            text: extractionPrompt({
              mediaIds: input.mediaIds,
              title: input.title,
              description: input.description,
              hint: input.hint,
            }),
          },
        ],
      });
      let result: unknown;
      try {
        result = parseModelJson(chat.text);
      } catch (error) {
        // Include head in msg so SCF invoke Log always surfaces it.
        logJson("warn", `ai-extract-parse:${chat.text.slice(0, 200).replace(/\s+/g, " ")}`, {
          service: "worker",
          action: "listing.aiExtract",
          model,
          textLen: chat.text.length,
        });
        if (error && typeof error === "object" && "code" in error) throw error;
        throw Object.assign(new Error("ai_invalid_json"), { code: "AI_INVALID_RESULT" });
      }
      const usage: AiUsage = {
        promptTokens: chat.usage?.promptTokens,
        completionTokens: chat.usage?.completionTokens,
        totalTokens: chat.usage?.totalTokens,
        latencyMs: Date.now() - started,
      };
      return { result, usage };
    },
  };
}

/** @deprecated use createListingExtractionProvider */
export const createCloudbaseHy3Provider = createListingExtractionProvider;
