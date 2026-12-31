import { packEmbedding, unpackEmbedding, type EmbeddingRecord, type EmbeddingStore } from "@dormdeal/domain";

import { execSql } from "./mysql.js";
import { asText, sqlField, sqlRows } from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

function parseEmbedding(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value.filter((item): item is number => typeof item === "number" && Number.isFinite(item));
  }
  if (typeof value === "string" && value.trim()) {
    try {
      return parseEmbedding(JSON.parse(value));
    } catch {
      return unpackEmbedding(value);
    }
  }
  return [];
}

function asInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return fallback;
}

export function createMysqlEmbeddingStore(runSql: SqlExecutor = execSql): EmbeddingStore {
  return {
    async getMany(entityType, entityIds, model) {
      const found = new Map<string, EmbeddingRecord>();
      if (entityIds.length === 0) return found;
      const placeholders = entityIds.map(() => "?").join(", ");
      const rows = sqlRows(
        await runSql(
          `SELECT * FROM entity_embeddings WHERE entity_type = ? AND model = ? AND entity_id IN (${placeholders})`,
          [entityType, model, ...entityIds],
        ),
      );
      for (const row of rows) {
        const entityId = asText(sqlField(row, "entity_id"));
        found.set(entityId, {
          entityType,
          entityId,
          model: asText(sqlField(row, "model")),
          dimension: asInt(sqlField(row, "dimension")),
          embedding: parseEmbedding(sqlField(row, "embedding")),
          contentHash: asText(sqlField(row, "content_hash")),
        });
      }
      return found;
    },
    async upsert(record) {
      await runSql(
        "INSERT INTO entity_embeddings (entity_type, entity_id, model, dimension, embedding, content_hash, _openid) VALUES (?, ?, ?, ?, ?, ?, '') ON DUPLICATE KEY UPDATE dimension = VALUES(dimension), embedding = VALUES(embedding), content_hash = VALUES(content_hash)",
        [
          record.entityType,
          record.entityId,
          record.model,
          record.dimension,
          JSON.stringify(packEmbedding(record.embedding)),
          record.contentHash,
        ],
      );
    },
  };
}
