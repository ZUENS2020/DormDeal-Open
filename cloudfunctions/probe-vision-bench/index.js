/**
 * One-shot TokenHub vision model bake-off for DormDeal listing extract.
 * Deploy as Event probe; requires TOKENHUB_API_KEY env (same as worker).
 */
const cloud = require("wx-server-sdk");

const TOKENHUB_BASE = "https://tokenhub.tencentmaas.com/v1";
const ENV_ID = "dormdeal-example-env";
const BUCKET = "dormdeal-example-bucket-0000000000";
const OBJECT_PATH =
  "listing-drafts/usr_01M2PH7XJWQBMC29KVS77DF4JQ/lst_01M30QS3SKJV5V7C4V65CRN0EM/med_01M30RC9SGCS3RR32ZM3VQAN5Z.jpg";

/** Catalog multimodal / vision candidates — price ¥ per M tokens (input/output), 0-128k tier when applicable. */
const CANDIDATES = [
  { model: "qwen3.5-flash", priceIn: 0.2, priceOut: 2, note: "多模态·最便宜" },
  { model: "glm-5.3-flash", priceIn: 1.28, priceOut: 4.48, note: "当前默认·视觉" },
  { model: "glm-5.3-flashx", priceIn: 4, priceOut: 14, note: "视觉·标称更快档" },
  { model: "deepseek-v4-flash-vision-exp", priceIn: 4.8, priceOut: 14.4, note: "视觉实验·白天峰时价" },
  { model: "hy3", priceIn: 1, priceOut: 4, note: "混元·对照" },
];

const PROMPT = [
  "你是校园二手文案助手。根据照片写 JSON，不要 markdown。",
  'Schema: {"schemaVersion":1,"title":{"value":string,"confidence":0-1},"description":{"value":string,"confidence":0-1},"itemCondition":{"value":"全新|几乎全新|九成新|八成新|能用","confidence":0-1}}',
  "要求：中文；description 2句含外观/成色；在卖家草稿基础上改进。",
  "卖家标题：出个 MacBook",
  "卖家详情：南校区自用，键盘膜还在",
].join("\n");

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

function extractText(payload) {
  if (!payload || typeof payload !== "object") return "";
  const choices = payload.choices;
  if (!Array.isArray(choices) || !choices[0]) return "";
  const message = choices[0].message;
  if (!message) return "";
  if (typeof message.content === "string") return message.content;
  if (Array.isArray(message.content)) {
    return message.content.map((p) => (p && p.text) || "").filter(Boolean).join("\n");
  }
  return "";
}

function parseLooseJson(text) {
  const trimmed = String(text || "")
    .replace(/<think>[\s\S]*?<\/think>/gi, "")
    .trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

function scoreQuality(parsed) {
  if (!parsed || typeof parsed !== "object") return { ok: false, score: 0, reason: "no_json" };
  const title = parsed.title && parsed.title.value;
  const desc = parsed.description && parsed.description.value;
  const cond = parsed.itemCondition && parsed.itemCondition.value;
  let score = 0;
  const reasons = [];
  if (typeof title === "string" && title.includes("MacBook")) {
    score += 2;
    reasons.push("title_mac");
  }
  if (typeof title === "string" && /南校|键盘/.test(title)) {
    score += 1;
    reasons.push("kept_draft");
  }
  if (typeof desc === "string" && desc.length >= 40) {
    score += 2;
    reasons.push("desc_ok");
  }
  if (typeof cond === "string" && /新|能用/.test(cond)) {
    score += 1;
    reasons.push("condition");
  }
  return { ok: score >= 4, score, reasons, title: title || null, condition: cond || null };
}

async function chat(apiKey, model, dataUrl) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 90_000);
  try {
    const response = await fetch(`${TOKENHUB_BASE}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "user",
            content: [
              { type: "image_url", image_url: { url: dataUrl } },
              { type: "text", text: PROMPT },
            ],
          },
        ],
        temperature: 0.2,
        max_tokens: 800,
      }),
      signal: controller.signal,
    });
    const raw = await response.text();
    const latencyMs = Date.now() - started;
    if (!response.ok) {
      return {
        model,
        ok: false,
        latencyMs,
        error: `http_${response.status}`,
        rawHead: raw.slice(0, 160),
      };
    }
    let payload;
    try {
      payload = JSON.parse(raw);
    } catch {
      return { model, ok: false, latencyMs, error: "invalid_json" };
    }
    const text = extractText(payload).trim();
    const usage = payload.usage || {};
    const promptTokens = Number(usage.prompt_tokens) || 0;
    const completionTokens = Number(usage.completion_tokens) || 0;
    const parsed = parseLooseJson(text);
    const quality = scoreQuality(parsed);
    return {
      model,
      ok: Boolean(text) && quality.ok,
      latencyMs,
      promptTokens,
      completionTokens,
      totalTokens: promptTokens + completionTokens,
      textLen: text.length,
      quality,
      finishReason: payload.choices?.[0]?.finish_reason || null,
    };
  } catch (error) {
    return {
      model,
      ok: false,
      latencyMs: Date.now() - started,
      error: error instanceof Error ? error.message : "failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

function estimateCostYuan(row, priceIn, priceOut) {
  if (!row.promptTokens && !row.completionTokens) return null;
  return Number(
    ((row.promptTokens / 1e6) * priceIn + (row.completionTokens / 1e6) * priceOut).toFixed(6),
  );
}

exports.main = async () => {
  const apiKey = (process.env.TOKENHUB_API_KEY || "").trim();
  if (!apiKey) {
    return { code: -1, message: "TOKENHUB_API_KEY missing" };
  }

  const fileID = `cloud://${ENV_ID}.${BUCKET}/${OBJECT_PATH}`;
  const downloaded = await cloud.downloadFile({ fileID });
  const content = downloaded.fileContent;
  if (!content || !content.length) {
    return { code: -1, message: "image_download_failed" };
  }
  const dataUrl = `data:image/jpeg;base64,${content.toString("base64")}`;

  const results = [];
  for (const candidate of CANDIDATES) {
    const row = await chat(apiKey, candidate.model, dataUrl);
    results.push({
      ...candidate,
      ...row,
      estCostYuan: estimateCostYuan(row, candidate.priceIn, candidate.priceOut),
    });
  }

  const ranked = [...results]
    .filter((r) => r.ok)
    .sort((a, b) => {
      // Prefer faster, then cheaper, then higher quality score.
      const scoreA = a.quality?.score || 0;
      const scoreB = b.quality?.score || 0;
      if (a.latencyMs !== b.latencyMs) return a.latencyMs - b.latencyMs;
      const costA = a.estCostYuan ?? 9;
      const costB = b.estCostYuan ?? 9;
      if (costA !== costB) return costA - costB;
      return scoreB - scoreA;
    });

  return {
    code: 0,
    imageBytes: content.length,
    results,
    recommendation: ranked[0]
      ? {
          model: ranked[0].model,
          latencyMs: ranked[0].latencyMs,
          estCostYuan: ranked[0].estCostYuan,
          qualityScore: ranked[0].quality?.score,
          note: ranked[0].note,
        }
      : null,
  };
};
