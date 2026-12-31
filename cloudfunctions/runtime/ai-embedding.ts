import {
  createCampusHashEmbedder,
  type AppSettings,
  type Embedder,
  type EmbeddingRole,
} from "@dormdeal/domain";

export const TOKENHUB_EMBEDDING_MODEL = "kinfra-vl-embedding-8b";
export const TOKENHUB_EMBEDDING_DIM = 4096;
export const TOKENHUB_BASE_URL = "https://tokenhub.tencentmaas.com/v1";
const QUERY_INSTRUCTIONS = "为校园闲置或教材搜索生成查询向量，用于召回语义相关的在售商品或求购";
const DOCUMENT_INSTRUCTIONS = "为校园闲置商品或求购生成文档向量，用于语义检索";
const EMBED_TIMEOUT_MS = 12000;
const EMBED_CONCURRENCY = 4;

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

function asIndex(row: unknown, key: string): number {
  if (!row || typeof row !== "object" || !(key in row)) return 0;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function asNumberArray(value: unknown): number[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => (typeof item === "number" && Number.isFinite(item) ? item : 0));
}

export function parseEmbeddingVectors(payload: unknown): number[][] {
  if (!payload || typeof payload !== "object") return [];
  const rec = payload as Record<string, unknown>;
  if (Array.isArray(rec.data)) {
    return rec.data
      .slice()
      .sort((left, right) => asIndex(left, "index") - asIndex(right, "index"))
      .map((row) => asNumberArray((row as { embedding?: unknown }).embedding));
  }
  return [];
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  if (items.length === 0) return [];
  const out: R[] = new Array(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      const item = items[index];
      if (item === undefined) return;
      out[index] = await fn(item);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return out;
}

export function createTokenHubEmbedder(opts: {
  apiKey: string;
  model?: string;
  dimension?: number;
  baseUrl?: string;
  fetchImpl?: FetchLike;
}): Embedder {
  const model = opts.model?.trim() || TOKENHUB_EMBEDDING_MODEL;
  const dimension = opts.dimension ?? TOKENHUB_EMBEDDING_DIM;
  const baseUrl = (opts.baseUrl?.trim() || TOKENHUB_BASE_URL).replace(/\/+$/, "");
  const fetchImpl = opts.fetchImpl ?? fetch;
  const apiKey = opts.apiKey.trim();

  async function embedOne(text: string, role: EmbeddingRole): Promise<number[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), EMBED_TIMEOUT_MS);
    try {
      const response = await fetchImpl(`${baseUrl}/embeddings/multimodal`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          input: [{ type: "text", text }],
          instructions: role === "query" ? QUERY_INSTRUCTIONS : DOCUMENT_INSTRUCTIONS,
          encoding_format: "float",
        }),
        signal: controller.signal,
      });
      const raw = await response.text();
      if (!response.ok) {
        throw new Error(`tokenhub_embed_http_${response.status}`);
      }
      let payload: unknown;
      try {
        payload = JSON.parse(raw) as unknown;
      } catch {
        throw new Error("tokenhub_embed_invalid_json");
      }
      const [vector] = parseEmbeddingVectors(payload);
      if (!vector || vector.length === 0) {
        throw new Error("tokenhub_embed_shape");
      }
      return vector;
    } finally {
      clearTimeout(timer);
    }
  }

  async function embedMany(texts: string[], role: EmbeddingRole = "document"): Promise<number[][]> {
    return mapPool(texts, EMBED_CONCURRENCY, (text) => embedOne(text, role));
  }

  return {
    model,
    dimension,
    remote: true,
    semanticFloor: 0.2,
    embed: async (text, role = "document") => embedOne(text, role),
    embedMany,
  };
}

export function createPlazaEmbedder(
  settings: AppSettings,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl?: FetchLike,
): Embedder {
  const key = env.TOKENHUB_API_KEY?.trim() ?? "";
  if (!settings.ai.embeddingEnabled || !key) {
    return createCampusHashEmbedder();
  }
  return createTokenHubEmbedder({
    apiKey: key,
    model: settings.ai.embeddingModel,
    dimension: settings.ai.embeddingDimension,
    baseUrl: env.TOKENHUB_BASE_URL,
    fetchImpl,
  });
}
