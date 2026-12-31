import {
  createCachedEmbedder,
  createCachedEmbeddingStore,
  createLayeredEmbeddingKv,
  MemoryEmbeddingKv,
  type AppSettings,
  type Embedder,
  type EmbeddingStore,
} from "@dormdeal/domain";

import { createPlazaEmbedder } from "./ai-embedding.js";
import { createNoSqlEmbeddingKv } from "./embedding-kv.js";
import { createMysqlEmbeddingStore } from "./embeddings.js";

const processKv = new MemoryEmbeddingKv();
const kv = createLayeredEmbeddingKv(processKv, createNoSqlEmbeddingKv());
const embeddings = createCachedEmbeddingStore(createMysqlEmbeddingStore(), kv);

export function plazaEmbeddingStore(): EmbeddingStore {
  return embeddings;
}

export function plazaEmbedder(settings: AppSettings): Embedder {
  return createCachedEmbedder(createPlazaEmbedder(settings), kv);
}
