import { TOKENHUB_BASE_URL } from "./ai-embedding.js";
import { logJson } from "@dormdeal/shared";

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export type VisionChatContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "low" | "high" | "auto" } };

export type VisionChatResult = {
  text: string;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
};

function numberValue(value: unknown): number | undefined {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function extractText(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const row = payload as Record<string, unknown>;
  if (typeof row.text === "string" && row.text.trim()) return row.text;
  if (typeof row.output_text === "string" && row.output_text.trim()) return row.output_text;
  const choices = row.choices;
  if (!Array.isArray(choices) || choices.length === 0) return "";
  const first = choices[0];
  if (!first || typeof first !== "object") return "";
  const choice = first as Record<string, unknown>;
  if (typeof choice.text === "string" && choice.text.trim()) return choice.text;
  const message = choice.message;
  if (!message || typeof message !== "object") return "";
  const msg = message as Record<string, unknown>;
  const content = msg.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (!part || typeof part !== "object") return "";
        const text = (part as { text?: unknown }).text;
        return typeof text === "string" ? text : "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (typeof msg.reasoning_content === "string" && msg.reasoning_content.trim()) {
    return msg.reasoning_content;
  }
  return "";
}

function finishReasonOf(payload: unknown): string {
  if (!payload || typeof payload !== "object") return "";
  const choices = (payload as { choices?: unknown }).choices;
  if (!Array.isArray(choices) || !choices[0] || typeof choices[0] !== "object") return "";
  const reason = (choices[0] as { finish_reason?: unknown }).finish_reason;
  return typeof reason === "string" ? reason : "";
}

/**
 * OpenAI-compatible chat for TokenHub (same key as embeddings).
 * Personal CloudBase plans cannot enable glm via UpdateAIModel; TokenHub bypasses that.
 */
export async function tokenHubVisionChat(opts: {
  apiKey: string;
  model: string;
  content: VisionChatContentPart[];
  baseUrl?: string;
  timeoutMs?: number;
  maxTokens?: number;
  fetchImpl?: FetchLike;
}): Promise<VisionChatResult> {
  const apiKey = opts.apiKey.trim();
  const model = opts.model.trim();
  if (!apiKey) throw Object.assign(new Error("tokenhub_api_key_missing"), { code: "AI_PROVIDER_FAILED" });
  if (!model) throw Object.assign(new Error("tokenhub_model_missing"), { code: "AI_PROVIDER_FAILED" });
  const baseUrl = (opts.baseUrl?.trim() || TOKENHUB_BASE_URL).replace(/\/+$/, "");
  const fetchImpl = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: opts.content }],
        temperature: 0.2,
        max_tokens: opts.maxTokens ?? 1600,
      }),
      signal: controller.signal,
    });
    const raw = await response.text();
    if (!response.ok) {
      logJson("warn", "tokenhub-chat-http", {
        service: "worker",
        status: response.status,
        rawHead: raw.slice(0, 240),
        model,
      });
      throw Object.assign(new Error(`tokenhub_chat_http_${response.status}`), { code: "AI_PROVIDER_FAILED" });
    }
    let payload: unknown;
    try {
      payload = JSON.parse(raw) as unknown;
    } catch {
      throw Object.assign(new Error("tokenhub_chat_invalid_json"), { code: "AI_INVALID_RESULT" });
    }
    const text = extractText(payload).trim();
    if (!text) {
      logJson("warn", "tokenhub-chat-empty", {
        service: "worker",
        model,
        finishReason: finishReasonOf(payload),
        rawHead: raw.slice(0, 320),
      });
      throw Object.assign(new Error("tokenhub_chat_empty"), { code: "AI_EMPTY_RESPONSE" });
    }
    const usageRow =
      payload && typeof payload === "object" && "usage" in payload
        ? (payload as { usage?: Record<string, unknown> }).usage
        : undefined;
    return {
      text,
      usage: usageRow
        ? {
            promptTokens: numberValue(usageRow.prompt_tokens),
            completionTokens: numberValue(usageRow.completion_tokens),
            totalTokens: numberValue(usageRow.total_tokens),
          }
        : undefined,
    };
  } catch (error) {
    if (error && typeof error === "object" && "code" in error) throw error;
    if (error instanceof Error && error.name === "AbortError") {
      throw Object.assign(new Error("ai_timeout"), { code: "AI_TIMEOUT" });
    }
    throw Object.assign(new Error("tokenhub_chat_failed"), { code: "AI_PROVIDER_FAILED" });
  } finally {
    clearTimeout(timer);
  }
}
