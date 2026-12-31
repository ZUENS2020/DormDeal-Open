import { sha256Hex } from "@dormdeal/shared";

import type { Embedder, EmbeddingRecord, EmbeddingRole, EmbeddingStore } from "./embeddings.js";

export type EmbeddingKv = {
  get(key: string): Promise<string | null>;
  getMany(keys: string[]): Promise<Map<string, string>>;
  set(key: string, value: string): Promise<void>;
};

export class MemoryEmbeddingKv implements EmbeddingKv {
  readonly rows = new Map<string, string>();

  async get(key: string): Promise<string | null> {
    return this.rows.get(key) ?? null;
  }

  async getMany(keys: string[]): Promise<Map<string, string>> {
    const found = new Map<string, string>();
    for (const key of keys) {
      const value = this.rows.get(key);
      if (value) found.set(key, value);
    }
    return found;
  }

  async set(key: string, value: string): Promise<void> {
    this.rows.set(key, value);
  }
}

export function packEmbedding(values: number[]): string {
  const buf = Buffer.alloc(values.length * 4);
  for (let index = 0; index < values.length; index += 1) {
    buf.writeFloatLE(values[index] ?? 0, index * 4);
  }
  return buf.toString("base64");
}

export function unpackEmbedding(packed: string): number[] {
  const buf = Buffer.from(packed, "base64");
  const values: number[] = [];
  for (let offset = 0; offset + 4 <= buf.length; offset += 4) {
    values.push(buf.readFloatLE(offset));
  }
  return values;
}

export function packCachedVector(embedding: number[], contentHash = ""): string {
  return `${contentHash}|${packEmbedding(embedding)}`;
}

export function unpackCachedVector(packed: string): { embedding: number[]; contentHash: string } | null {
  const sep = packed.indexOf("|");
  if (sep < 0) {
    const embedding = unpackEmbedding(packed);
    return embedding.length ? { embedding, contentHash: "" } : null;
  }
  const contentHash = packed.slice(0, sep);
  const embedding = unpackEmbedding(packed.slice(sep + 1));
  if (!embedding.length) return null;
  return { embedding, contentHash };
}

export function queryCacheKey(model: string, role: EmbeddingRole, text: string): string {
  return `q_${sha256Hex(`${model}\0${role}\0${text}`)}`;
}

export function documentCacheKey(
  model: string,
  entityType: EmbeddingRecord["entityType"],
  entityId: string,
): string {
  return `d_${sha256Hex(`${model}\0${entityType}\0${entityId}`).slice(0, 40)}`;
}

export function createLayeredEmbeddingKv(hot: EmbeddingKv, cold: EmbeddingKv): EmbeddingKv {
  return {
    async get(key) {
      const cached = await hot.get(key);
      if (cached) return cached;
      const value = await cold.get(key);
      if (value) await hot.set(key, value);
      return value;
    },
    async getMany(keys) {
      const found = await hot.getMany(keys);
      const missing = keys.filter((key) => !found.has(key));
      if (missing.length === 0) return found;
      const colder = await cold.getMany(missing);
      await Promise.all([...colder.entries()].map(([key, value]) => hot.set(key, value)));
      for (const [key, value] of colder) found.set(key, value);
      return found;
    },
    async set(key, value) {
      await Promise.all([hot.set(key, value), cold.set(key, value)]);
    },
  };
}

export function createCachedEmbedder(inner: Embedder, kv: EmbeddingKv): Embedder {
  async function cachedEmbed(text: string, role: EmbeddingRole = "document"): Promise<number[]> {
    const key = queryCacheKey(inner.model, role, text);
    const hit = await kv.get(key);
    if (hit) {
      const cached = unpackCachedVector(hit);
      if (cached && cached.embedding.length === inner.dimension) return cached.embedding;
    }
    const vector = await inner.embed(text, role);
    await kv.set(key, packCachedVector(vector));
    return vector;
  }

  return {
    model: inner.model,
    dimension: inner.dimension,
    remote: inner.remote,
    semanticFloor: inner.semanticFloor,
    embed: cachedEmbed,
    embedMany: async (texts, role = "document") => {
      const keys = texts.map((text) => queryCacheKey(inner.model, role, text));
      const hits = await kv.getMany(keys);
      const out: Array<number[] | undefined> = texts.map((_, index) => {
        const packed = hits.get(keys[index] ?? "");
        if (!packed) return undefined;
        const cached = unpackCachedVector(packed);
        return cached && cached.embedding.length === inner.dimension ? cached.embedding : undefined;
      });
      const need = texts
        .map((text, index) => ({ text, index }))
        .filter((row) => !out[row.index]);
      if (need.length > 0) {
        const generated = inner.embedMany
          ? await inner.embedMany(
              need.map((row) => row.text),
              role,
            )
          : await Promise.all(need.map((row) => inner.embed(row.text, role)));
        await Promise.all(
          need.map(async (row, offset) => {
            const vector = generated[offset];
            if (!vector) return;
            out[row.index] = vector;
            await kv.set(queryCacheKey(inner.model, role, row.text), packCachedVector(vector));
          }),
        );
      }
      return texts.map((_, index) => out[index] ?? []);
    },
  };
}

export function createCachedEmbeddingStore(inner: EmbeddingStore, kv: EmbeddingKv): EmbeddingStore {
  return {
    async getMany(entityType, entityIds, model) {
      if (entityIds.length === 0) return new Map();
      const keys = entityIds.map((id) => documentCacheKey(model, entityType, id));
      const hits = await kv.getMany(keys);
      const found = new Map<string, EmbeddingRecord>();
      const missing: string[] = [];
      entityIds.forEach((entityId, index) => {
        const packed = hits.get(keys[index] ?? "");
        if (!packed) {
          missing.push(entityId);
          return;
        }
        const cached = unpackCachedVector(packed);
        if (!cached || cached.embedding.length === 0 || !cached.contentHash) {
          missing.push(entityId);
          return;
        }
        found.set(entityId, {
          entityType,
          entityId,
          model,
          dimension: cached.embedding.length,
          embedding: cached.embedding,
          contentHash: cached.contentHash,
        });
      });
      if (missing.length === 0) return found;
      const fromStore = await inner.getMany(entityType, missing, model);
      await Promise.all(
        [...fromStore.values()].map((record) =>
          kv.set(
            documentCacheKey(record.model, record.entityType, record.entityId),
            packCachedVector(record.embedding, record.contentHash),
          ),
        ),
      );
      for (const [id, record] of fromStore) found.set(id, record);
      return found;
    },
    async upsert(record) {
      await inner.upsert(record);
      await kv.set(
        documentCacheKey(record.model, record.entityType, record.entityId),
        packCachedVector(record.embedding, record.contentHash),
      );
    },
  };
}
