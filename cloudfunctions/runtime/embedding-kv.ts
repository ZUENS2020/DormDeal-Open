import tcb from "@cloudbase/node-sdk";
import type { EmbeddingKv } from "@dormdeal/domain";

import { requireCloudBaseEnvId } from "./env.js";

export const EMBEDDING_KV_COLLECTION = "embedding_kv";

type KvDoc = { _id?: string; value?: string };

type KvCollection = {
  doc(id: string): {
    get(): Promise<{ data?: KvDoc | KvDoc[] }>;
    set(data: { value: string; updatedAt: number }): Promise<unknown>;
  };
  where(query: unknown): {
    limit(n: number): { get(): Promise<{ data?: KvDoc | KvDoc[] }> };
  };
};

type KvDatabase = {
  collection(name: string): KvCollection;
  command?: { in(values: string[]): unknown };
};

function database(): KvDatabase | null {
  const app = tcb.init({ env: requireCloudBaseEnvId() }) as { database?: () => KvDatabase };
  if (typeof app.database !== "function") return null;
  return app.database();
}

function docsOf(data: KvDoc | KvDoc[] | undefined): KvDoc[] {
  if (!data) return [];
  return Array.isArray(data) ? data : [data];
}

export function createNoSqlEmbeddingKv(): EmbeddingKv {
  return {
    async get(key) {
      try {
        const db = database();
        if (!db) return null;
        const result = await db.collection(EMBEDDING_KV_COLLECTION).doc(key).get();
        const [row] = docsOf(result.data);
        return typeof row?.value === "string" ? row.value : null;
      } catch {
        return null;
      }
    },
    async getMany(keys) {
      const found = new Map<string, string>();
      if (keys.length === 0) return found;
      try {
        const db = database();
        if (!db) return found;
        if (db.command && typeof db.command.in === "function") {
          const result = await db
            .collection(EMBEDDING_KV_COLLECTION)
            .where({ _id: db.command.in(keys) })
            .limit(keys.length)
            .get();
          for (const row of docsOf(result.data)) {
            if (typeof row._id === "string" && typeof row.value === "string") {
              found.set(row._id, row.value);
            }
          }
          return found;
        }
        await Promise.all(
          keys.map(async (key) => {
            const value = await db.collection(EMBEDDING_KV_COLLECTION).doc(key).get();
            const [row] = docsOf(value.data);
            if (typeof row?.value === "string") found.set(key, row.value);
          }),
        );
      } catch {
        return found;
      }
      return found;
    },
    async set(key, value) {
      try {
        const db = database();
        if (!db) return;
        await db.collection(EMBEDDING_KV_COLLECTION).doc(key).set({
          value,
          updatedAt: Date.now(),
        });
      } catch {
        return;
      }
    },
  };
}
