import {
  mineBucketForWanted,
  type WantedMediaRecord,
  type WantedRecord,
  type WantedSnapshot,
  type WantedStatus,
  type WantedStore,
} from "@dormdeal/domain";

import { execSql } from "./mysql.js";
import { asMoneyText, asText, sqlField, sqlMoneyParam, sqlRows } from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

const NOT_DELETED = "IFNULL(deleted_at, '1000-01-01 00:00:00') = '1000-01-01 00:00:00'";

function asNullable(value: unknown): string | null {
  const text = asText(value);
  return text ? text : null;
}

function asInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return fallback;
}

function asTime(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function datetime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 23).replace("T", " ");
}

function wantedFromRow(row: Record<string, unknown>): WantedRecord {
  return {
    wantedId: asText(sqlField(row, "id")),
    buyerId: asText(sqlField(row, "buyer_id")),
    schoolId: asText(sqlField(row, "school_id")),
    campusId: asNullable(sqlField(row, "campus_id")),
    meetupSpotId: asNullable(sqlField(row, "meetup_spot_id")),
    meetupNote: asText(sqlField(row, "meetup_note")),
    categoryId: asNullable(sqlField(row, "category_id")),
    title: asText(sqlField(row, "title")),
    rawText: asText(sqlField(row, "raw_text")),
    maxPrice: asMoneyText(sqlField(row, "max_price")),
    status: asText(sqlField(row, "status")) as WantedStatus,
    version: asInt(sqlField(row, "version"), 1),
    createdAt: asTime(sqlField(row, "created_at")),
    updatedAt: asTime(sqlField(row, "updated_at")),
    deletedAt: sqlField(row, "deleted_at") ? asTime(sqlField(row, "deleted_at")) : null,
  };
}

function mediaFromRow(row: Record<string, unknown>): WantedMediaRecord {
  return {
    mediaId: asText(sqlField(row, "id")),
    wantedId: asText(sqlField(row, "wanted_id")),
    objectPath: asText(sqlField(row, "object_path")),
    sortOrder: asInt(sqlField(row, "sort_order")),
  };
}

export function createMysqlWantedStore(runSql: SqlExecutor = execSql): WantedStore {
  const listMedia = async (wantedId: string) => {
    const rows = sqlRows(
      await runSql("SELECT * FROM wanted_media WHERE wanted_id = ? ORDER BY sort_order ASC", [
        wantedId,
      ]),
    );
    return rows.map((row) => mediaFromRow(row));
  };

  const attachWantedMediaRows = async (records: WantedRecord[]): Promise<WantedSnapshot[]> => {
    if (!records.length) return [];
    const ids = records.map((row) => row.wantedId);
    const rows = sqlRows(
      await runSql(
        `SELECT * FROM wanted_media WHERE wanted_id IN (${ids.map(() => "?").join(",")}) ORDER BY sort_order ASC`,
        ids,
      ),
    );
    const byWanted = new Map<string, WantedMediaRecord[]>();
    for (const row of rows) {
      const item = mediaFromRow(row);
      const current = byWanted.get(item.wantedId) ?? [];
      current.push(item);
      byWanted.set(item.wantedId, current);
    }
    return records.map((record) => ({
      ...record,
      media: byWanted.get(record.wantedId) ?? [],
    }));
  };

  return {
    async create(record) {
      await runSql(
        "INSERT INTO wanted_requests (id, buyer_id, school_id, campus_id, meetup_spot_id, meetup_note, category_id, title, raw_text, max_price, status, version, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')",
        [
          record.wantedId,
          record.buyerId,
          record.schoolId,
          record.campusId,
          record.meetupSpotId,
          record.meetupNote,
          record.categoryId,
          record.title,
          record.rawText,
          sqlMoneyParam(record.maxPrice),
          record.status,
          record.version,
        ],
      );
    },
    async get(wantedId) {
      const rows = sqlRows(
        await runSql(`SELECT * FROM wanted_requests WHERE id = ? AND ${NOT_DELETED} LIMIT 1`, [
          wantedId,
        ]),
      );
      if (rows.length === 0) return null;
      return { ...wantedFromRow(rows[0] ?? {}), media: await listMedia(wantedId) };
    },
    async getMany(wantedIds) {
      if (!wantedIds.length) return [];
      const ids = [...new Set(wantedIds)];
      const rows = sqlRows(
        await runSql(
          `SELECT * FROM wanted_requests WHERE id IN (${ids.map(() => "?").join(",")}) AND ${NOT_DELETED}`,
          ids,
        ),
      );
      return attachWantedMediaRows(rows.map((row) => wantedFromRow(row)));
    },
    async save(record) {
      await runSql(
        "UPDATE wanted_requests SET campus_id = ?, meetup_spot_id = ?, meetup_note = ?, category_id = ?, title = ?, raw_text = ?, max_price = IFNULL(?, max_price), status = ?, version = ?, deleted_at = ? WHERE id = ? AND version = ?",
        [
          record.campusId,
          record.meetupSpotId,
          record.meetupNote,
          record.categoryId,
          record.title,
          record.rawText,
          sqlMoneyParam(record.maxPrice),
          record.status,
          record.version,
          record.deletedAt === null ? null : datetime(record.deletedAt),
          record.wantedId,
          record.version - 1,
        ],
      );
      const rows = sqlRows(
        await runSql("SELECT version FROM wanted_requests WHERE id = ? LIMIT 1", [record.wantedId]),
      );
      return asInt(sqlField(rows[0] ?? {}, "version")) === record.version;
    },
    async upsertMedia(item) {
      await runSql(
        "INSERT INTO wanted_media (id, wanted_id, bucket_id, object_path, kind, sort_order, _openid) VALUES (?, ?, ?, ?, ?, ?, '') ON DUPLICATE KEY UPDATE object_path = VALUES(object_path), bucket_id = VALUES(bucket_id), sort_order = VALUES(sort_order)",
        [item.mediaId, item.wantedId, "listing-public", item.objectPath, "image", item.sortOrder],
      );
    },
    async listActiveForSearch(filter) {
      const params: unknown[] = [filter.schoolId];
      let sql = `SELECT * FROM wanted_requests WHERE school_id = ? AND status = 'active' AND ${NOT_DELETED}`;
      if (filter.campusId) {
        sql += " AND campus_id = ?";
        params.push(filter.campusId);
      }
      if (filter.categoryId) {
        sql += " AND category_id = ?";
        params.push(filter.categoryId);
      }
      sql += " ORDER BY updated_at DESC, id DESC LIMIT ?";
      params.push(filter.limit);
      const rows = sqlRows(await runSql(sql, params));
      return attachWantedMediaRows(rows.map((row) => wantedFromRow(row)));
    },
    async countByBuyer(buyerId) {
      const rows = sqlRows(
        await runSql(
          `SELECT status, COUNT(*) AS cnt FROM wanted_requests WHERE buyer_id = ? AND ${NOT_DELETED} GROUP BY status`,
          [buyerId],
        ),
      );
      const counts = { open: 0, closed: 0 };
      for (const row of rows) {
        const n = asInt(sqlField(row, "cnt")) || asInt(sqlField(row, "COUNT(*)"));
        counts[mineBucketForWanted(asText(sqlField(row, "status")) as WantedStatus)] += n;
      }
      return counts;
    },
    async listByBuyer(buyerId, limit, statuses) {
      const params: unknown[] = [buyerId];
      let sql = `SELECT * FROM wanted_requests WHERE buyer_id = ? AND ${NOT_DELETED}`;
      if (statuses?.length) {
        sql += ` AND status IN (${statuses.map(() => "?").join(",")})`;
        params.push(...statuses);
      }
      sql += " ORDER BY updated_at DESC, id DESC LIMIT ?";
      params.push(limit);
      const rows = sqlRows(await runSql(sql, params));
      return attachWantedMediaRows(rows.map((row) => wantedFromRow(row)));
    },
    async insertOutbox(event) {
      await runSql(
        "INSERT INTO outbox_events (id, event_type, aggregate_type, aggregate_id, payload, status, attempt, available_at, _openid) VALUES (?, ?, ?, ?, ?, 'pending', 0, CURRENT_TIMESTAMP(3), '')",
        [
          event.eventId,
          event.eventType,
          event.aggregateType,
          event.aggregateId,
          JSON.stringify(event.payload),
        ],
      );
    },
  };
}
