import { createModelModerationAdapter, type ModerationAdapter } from "@dormdeal/domain";
import { logJson } from "@dormdeal/shared";

import { tokenHubVisionChat } from "./ai-chat.js";

const DEFAULT_MODERATION_MODEL = "glm-5.3-flashx";
/** Keep TokenHub payload small; more photos rarely change campus listing decisions. */
const DEFAULT_MAX_IMAGES = 2;

export function createCloudBaseModerationAdapter(opts: {
  model?: string;
  prompt: string;
  maxImages?: number;
  apiKey?: string;
}): ModerationAdapter {
  const modelId = opts.model?.trim() || process.env.MODERATION_MODEL?.trim() || DEFAULT_MODERATION_MODEL;
  const apiKey = opts.apiKey?.trim() || process.env.TOKENHUB_API_KEY?.trim() || "";
  const maxImages = opts.maxImages ?? DEFAULT_MAX_IMAGES;
  return createModelModerationAdapter({
    provider: `tokenhub:${modelId}`,
    maxImages,
    complete: async (input) => {
      if (!apiKey) throw Object.assign(new Error("tokenhub_api_key_missing"), { code: "AI_PROVIDER_FAILED" });
      const imageUrls = input.imageUrls.slice(0, maxImages);
      const userText = [
        opts.prompt,
        `标题：${input.title}`,
        `详情：${input.description || "（空）"}`,
        `图片数量：${imageUrls.length}`,
      ].join("\n");
      const firstUrl = imageUrls[0] ?? "";
      logJson("info", "ai-moderation", {
        service: "worker",
        action: "listing.moderation",
        model: modelId,
        imageCount: imageUrls.length,
        urlKind: firstUrl.startsWith("data:") ? "data" : firstUrl ? "https" : "none",
        dataChars: firstUrl.startsWith("data:") ? firstUrl.length : 0,
      });
      // Images first — same order as listing extract; TokenHub is more reliable this way.
      const chat = await tokenHubVisionChat({
        apiKey,
        model: modelId,
        timeoutMs: 90_000,
        maxTokens: 800,
        content: [
          ...imageUrls.map((url) => ({
            type: "image_url" as const,
            image_url: { url },
          })),
          { type: "text", text: userText },
        ],
      });
      return chat.text;
    },
  });
}
