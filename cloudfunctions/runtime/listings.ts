import { LISTING_CONDITIONS, type ListingFeedback } from "@dormdeal/contracts";
import {
  mineBucketForListing,
  type ListingMediaRecord,
  type ListingRecord,
  type ListingSnapshot,
  type ListingStatus,
  type ListingStore,
  type OutboxInsert,
  type StorageAdapter,
  type UploadSessionRecord,
} from "@dormdeal/domain";

import { execSql } from "./mysql.js";
import { asMoneyText, asText, sqlField, sqlMoneyParam, sqlRows } from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

/** WeDa `$runSQLRaw` rejects `IS NULL` / `IS NOT NULL`. */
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

function asStatus(value: unknown): ListingStatus {
  return asText(value) as ListingStatus;
}

function asFeedback(value: unknown): ListingFeedback {
  const text = asText(value);
  if (text === "needs_edit" || text === "manual_review" || text === "blocked") return text;
  return "none";
}

function asCondition(value: unknown): ListingRecord["condition"] {
  const text = asText(value);
  return (LISTING_CONDITIONS as readonly string[]).includes(text)
    ? (text as ListingRecord["condition"])
    : null;
}

function asMime(value: unknown): UploadSessionRecord["mime"] {
  const text = asText(value);
  if (text === "image/png" || text === "image/webp" || text === "image/jpeg") return text;
  return "image/jpeg";
}

function asSessionStatus(value: unknown): UploadSessionRecord["status"] {
  const text = asText(value);
  if (text === "completed" || text === "expired" || text === "abandoned") return text;
  return "pending";
}

function listingFromRow(row: Record<string, unknown>): ListingRecord {
  return {
    listingId: asText(sqlField(row, "id")),
    sellerId: asText(sqlField(row, "seller_id")),
    schoolId: asText(sqlField(row, "school_id")),
    campusId: asNullable(sqlField(row, "campus_id")),
    meetupSpotId: asNullable(sqlField(row, "meetup_spot_id")),
    meetupNote: asText(sqlField(row, "meetup_note")),
    categoryId: asNullable(sqlField(row, "category_id")),
    title: asText(sqlField(row, "title")),
    description: asText(sqlField(row, "description")),
    price: asMoneyText(sqlField(row, "price")),
    condition: asCondition(sqlField(row, "item_condition")),
    status: asStatus(sqlField(row, "status")),
    version: asInt(sqlField(row, "version"), 1),
    publishedAt: sqlField(row, "published_at") ? asTime(sqlField(row, "published_at")) : null,
    deletedAt: sqlField(row, "deleted_at") ? asTime(sqlField(row, "deleted_at")) : null,
    createdAt: asTime(sqlField(row, "created_at")),
    updatedAt: asTime(sqlField(row, "updated_at")),
    feedback: asFeedback(sqlField(row, "feedback")),
    feedbackMessage: asNullable(sqlField(row, "feedback_message")),
  };
}

function mediaFromRow(row: Record<string, unknown>): ListingMediaRecord {
  const moderation = asText(sqlField(row, "moderation_status"));
  return {
    mediaId: asText(sqlField(row, "id")),
    listingId: asText(sqlField(row, "listing_id")),
    bucketId: asText(sqlField(row, "bucket_id")),
    objectPath: asText(sqlField(row, "object_path")),
    kind: "image",
    sortOrder: asInt(sqlField(row, "sort_order")),
    moderationStatus: moderation === "passed" || moderation === "rejected" ? moderation : "pending",
    sha256: asNullable(sqlField(row, "sha256")),
  };
}

function sessionFromRow(row: Record<string, unknown>): UploadSessionRecord {
  return {
    sessionId: asText(sqlField(row, "id")),
    listingId: asText(sqlField(row, "listing_id")),
    profileId: asText(sqlField(row, "profile_id")),
    mediaId: asText(sqlField(row, "media_id")),
    mime: asMime(sqlField(row, "mime")),
    maxBytes: asInt(sqlField(row, "max_bytes")),
    objectPath: asText(sqlField(row, "object_path")),
    status: asSessionStatus(sqlField(row, "status")),
    expiresAt: asTime(sqlField(row, "expires_at")),
  };
}

function datetime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 23).replace("T", " ");
}

export class PermissiveStorageAdapter implements StorageAdapter {
  async exists(): Promise<boolean> {
    return true;
  }
  async put(): Promise<void> {}
  async copy(): Promise<void> {}
}

export function createMysqlListingStore(runSql: SqlExecutor = execSql): ListingStore {
  const listMedia = async (listingId: string): Promise<ListingMediaRecord[]> => {
    const rows = sqlRows(
      await runSql("SELECT * FROM listing_media WHERE listing_id = ? ORDER BY sort_order ASC", [
        listingId,
      ]),
    );
    return rows.map((row) => mediaFromRow(row));
  };

  const attachListingMedia = async (listings: ListingRecord[]): Promise<ListingSnapshot[]> => {
    if (!listings.length) return [];
    const ids = listings.map((row) => row.listingId);
    const rows = sqlRows(
      await runSql(
        `SELECT * FROM listing_media WHERE listing_id IN (${ids.map(() => "?").join(",")}) ORDER BY sort_order ASC`,
        ids,
      ),
    );
    const byListing = new Map<string, ListingMediaRecord[]>();
    for (const row of rows) {
      const item = mediaFromRow(row);
      const current = byListing.get(item.listingId) ?? [];
      current.push(item);
      byListing.set(item.listingId, current);
    }
    return listings.map((listing) => ({
      ...listing,
      media: byListing.get(listing.listingId) ?? [],
    }));
  };

  const upsertMedia = async (item: ListingMediaRecord): Promise<void> => {
    await runSql(
      "INSERT INTO listing_media (id, listing_id, bucket_id, object_path, kind, sort_order, moderation_status, sha256, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '') ON DUPLICATE KEY UPDATE bucket_id = VALUES(bucket_id), object_path = VALUES(object_path), sort_order = VALUES(sort_order), moderation_status = VALUES(moderation_status), sha256 = VALUES(sha256)",
      [
        item.mediaId,
        item.listingId,
        item.bucketId,
        item.objectPath,
        item.kind,
        item.sortOrder,
        item.moderationStatus,
        item.sha256,
      ],
    );
  };

  return {
    async create(record) {
      await runSql(
        "INSERT INTO listings (id, seller_id, school_id, campus_id, meetup_spot_id, meetup_note, category_id, title, description, price, item_condition, status, version, feedback, feedback_message, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')",
        [
          record.listingId,
          record.sellerId,
          record.schoolId,
          record.campusId,
          record.meetupSpotId,
          record.meetupNote,
          record.categoryId,
          record.title,
          record.description,
          sqlMoneyParam(record.price),
          record.condition,
          record.status,
          record.version,
          record.feedback,
          record.feedbackMessage,
        ],
      );
    },
    async get(listingId) {
      const rows = sqlRows(
        await runSql(`SELECT * FROM listings WHERE id = ? AND ${NOT_DELETED} LIMIT 1`, [listingId]),
      );
      if (rows.length === 0) return null;
      return { ...listingFromRow(rows[0] ?? {}), media: await listMedia(listingId) };
    },
    async getMany(listingIds) {
      if (!listingIds.length) return [];
      const ids = [...new Set(listingIds)];
      const rows = sqlRows(
        await runSql(
          `SELECT * FROM listings WHERE id IN (${ids.map(() => "?").join(",")}) AND ${NOT_DELETED}`,
          ids,
        ),
      );
      return attachListingMedia(rows.map((row) => listingFromRow(row)));
    },
    async save(record) {
      await runSql(
        "UPDATE listings SET campus_id = ?, meetup_spot_id = ?, meetup_note = ?, category_id = ?, title = ?, description = ?, price = IFNULL(?, price), item_condition = ?, status = ?, version = ?, published_at = ?, deleted_at = ?, feedback = ?, feedback_message = ? WHERE id = ? AND version = ?",
        [
          record.campusId,
          record.meetupSpotId,
          record.meetupNote,
          record.categoryId,
          record.title,
          record.description,
          sqlMoneyParam(record.price),
          record.condition,
          record.status,
          record.version,
          record.publishedAt === null ? null : datetime(record.publishedAt),
          record.deletedAt === null ? null : datetime(record.deletedAt),
          record.feedback,
          record.feedbackMessage,
          record.listingId,
          record.version - 1,
        ],
      );
      const rows = sqlRows(
        await runSql("SELECT version FROM listings WHERE id = ? LIMIT 1", [record.listingId]),
      );
      return asInt(sqlField(rows[0] ?? {}, "version")) === record.version;
    },
    async listActiveForSearch(filter) {
      const params: unknown[] = [filter.schoolId];
      let sql = `SELECT * FROM listings WHERE school_id = ? AND status = 'active' AND ${NOT_DELETED}`;
      if (filter.campusId) {
        sql += " AND campus_id = ?";
        params.push(filter.campusId);
      }
      if (filter.categoryId) {
        sql += " AND category_id = ?";
        params.push(filter.categoryId);
      }
      sql += " ORDER BY published_at DESC, id DESC LIMIT ?";
      params.push(filter.limit);
      const rows = sqlRows(await runSql(sql, params));
      return attachListingMedia(rows.map((row) => listingFromRow(row)));
    },
    async countBySeller(sellerId) {
      const rows = sqlRows(
        await runSql(
          `SELECT status, COUNT(*) AS cnt FROM listings WHERE seller_id = ? AND ${NOT_DELETED} GROUP BY status`,
          [sellerId],
        ),
      );
      const counts = { selling: 0, drafts: 0, ended: 0 };
      for (const row of rows) {
        const n = asInt(sqlField(row, "cnt")) || asInt(sqlField(row, "COUNT(*)"));
        counts[mineBucketForListing(asStatus(sqlField(row, "status")))] += n;
      }
      return counts;
    },
    async listBySeller(sellerId, limit, statuses) {
      const params: unknown[] = [sellerId];
      let sql = `SELECT * FROM listings WHERE seller_id = ? AND ${NOT_DELETED}`;
      if (statuses?.length) {
        sql += ` AND status IN (${statuses.map(() => "?").join(",")})`;
        params.push(...statuses);
      }
      sql += " ORDER BY updated_at DESC, id DESC LIMIT ?";
      params.push(limit);
      const rows = sqlRows(await runSql(sql, params));
      return attachListingMedia(rows.map((row) => listingFromRow(row)));
    },
    async listExpiredDrafts(now, ttlMs) {
      const cutoff = datetime(now - ttlMs);
      const rows = sqlRows(
        await runSql(
          `SELECT * FROM listings WHERE status = 'draft' AND ${NOT_DELETED} AND updated_at < ? LIMIT 50`,
          [cutoff],
        ),
      );
      return rows.map((row) => listingFromRow(row));
    },
    listMedia,
    async replaceMedia(listingId, media) {
      await runSql("DELETE FROM listing_media WHERE listing_id = ?", [listingId]);
      for (const item of media) {
        await upsertMedia(item);
      }
    },
    upsertMedia,
    async putSession(session) {
      await runSql(
        "INSERT INTO media_upload_sessions (id, listing_id, profile_id, media_id, mime, max_bytes, object_path, status, expires_at, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '')",
        [
          session.sessionId,
          session.listingId,
          session.profileId,
          session.mediaId,
          session.mime,
          session.maxBytes,
          session.objectPath,
          session.status,
          datetime(session.expiresAt),
        ],
      );
    },
    async getSession(sessionId) {
      const rows = sqlRows(
        await runSql("SELECT * FROM media_upload_sessions WHERE id = ? LIMIT 1", [sessionId]),
      );
      if (rows.length === 0) return null;
      return sessionFromRow(rows[0] ?? {});
    },
    async saveSession(session) {
      await runSql("UPDATE media_upload_sessions SET status = ?, expires_at = ? WHERE id = ?", [
        session.status,
        datetime(session.expiresAt),
        session.sessionId,
      ]);
    },
    async listExpiredSessions(now) {
      const rows = sqlRows(
        await runSql(
          "SELECT * FROM media_upload_sessions WHERE status = 'pending' AND expires_at <= ? LIMIT 50",
          [datetime(now)],
        ),
      );
      return rows.map((row) => sessionFromRow(row));
    },
    async appendStatusHistory(input) {
      await runSql(
        "INSERT INTO listing_status_history (id, listing_id, from_status, to_status, actor_id, reason, request_id, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, '')",
        [
          input.id,
          input.listingId,
          input.fromStatus,
          input.toStatus,
          input.actorId,
          input.reason ?? null,
          input.requestId ?? null,
        ],
      );
    },
    async insertOutbox(event: OutboxInsert) {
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
    async insertModerationResult(input) {
      await runSql(
        "INSERT INTO moderation_results (id, target_type, target_id, provider, result, labels, severity, confidence, message, provider_request_id, decision_json, model_output, _openid) VALUES (?, 'listing', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')",
        [
          input.id,
          input.listingId,
          input.provider,
          input.result,
          JSON.stringify(input.labels),
          input.severity ?? null,
          input.confidence ?? null,
          input.message ?? null,
          input.providerRequestId ?? null,
          input.decisionJson ? JSON.stringify(input.decisionJson) : null,
          input.modelOutput ?? null,
        ],
      );
    },
  };
}

export async function loadListingSnapshot(
  listingId: string,
  runSql: SqlExecutor = execSql,
): Promise<ListingSnapshot | null> {
  return createMysqlListingStore(runSql).get(listingId);
}
