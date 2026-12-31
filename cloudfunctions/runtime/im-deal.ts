import { DealLifecycleStatusSchema } from "@dormdeal/contracts";
import type {
  ChatMessageRecord,
  DealLockRecord,
  ImContextRecord,
  ImDealStore,
} from "@dormdeal/domain";

import { execSql } from "./mysql.js";
import {
  asNullableText,
  asText,
  sqlAffected,
  sqlField,
  sqlMoneyParam,
  sqlRows,
} from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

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

function asNullableTime(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && value.startsWith("1000-01-01")) return null;
  const time = asTime(value);
  return time ? time : null;
}

function asDealId(value: unknown): string | null {
  const text = asText(value);
  return text.startsWith("deal_") ? text : null;
}

function contextFromRow(row: Record<string, unknown>): ImContextRecord {
  const status = asText(sqlField(row, "status"));
  return {
    contextId: asText(sqlField(row, "id")),
    conversationKey: asText(sqlField(row, "conversation_key")),
    listingId: asNullableText(sqlField(row, "listing_id")),
    wantedId: asNullableText(sqlField(row, "wanted_id")),
    buyerId: asText(sqlField(row, "buyer_id")),
    sellerId: asText(sqlField(row, "seller_id")),
    status: status === "closed" ? "closed" : "open",
    buyerConfirmedAt: asNullableTime(sqlField(row, "buyer_confirmed_at")),
    sellerConfirmedAt: asNullableTime(sqlField(row, "seller_confirmed_at")),
    dealId: asDealId(sqlField(row, "deal_id")),
    createdAt: asTime(sqlField(row, "created_at")),
    updatedAt: asTime(sqlField(row, "updated_at")),
  };
}

function messageFromRow(row: Record<string, unknown>): ChatMessageRecord {
  const kindRaw = asText(sqlField(row, "kind")) || "text";
  const kind = kindRaw === "image" || kindRaw === "file" ? kindRaw : "text";
  const mediaBytesRaw = sqlField(row, "media_bytes");
  return {
    messageId: asText(sqlField(row, "id")),
    contextId: asText(sqlField(row, "context_id")),
    senderId: asText(sqlField(row, "sender_id")),
    clientMessageId: asText(sqlField(row, "client_message_id")) || asText(sqlField(row, "id")),
    kind,
    body: asText(sqlField(row, "body")),
    mediaPath: asNullableText(sqlField(row, "media_path")),
    mediaName: asNullableText(sqlField(row, "media_name")),
    mediaBytes:
      typeof mediaBytesRaw === "number" && Number.isFinite(mediaBytesRaw)
        ? Math.trunc(mediaBytesRaw)
        : typeof mediaBytesRaw === "string" && /^-?\d+$/.test(mediaBytesRaw)
          ? Number(mediaBytesRaw)
          : null,
    mime: asNullableText(sqlField(row, "mime")),
    createdAt: asTime(sqlField(row, "created_at")),
  };
}

function dealFromRow(row: Record<string, unknown>): DealLockRecord {
  const status = asText(sqlField(row, "status"));
  return {
    dealId: asText(sqlField(row, "id")),
    listingId: asNullableText(sqlField(row, "listing_id")),
    wantedId: asNullableText(sqlField(row, "wanted_id")),
    buyerId: asText(sqlField(row, "buyer_id")),
    sellerId: asText(sqlField(row, "seller_id")),
    acceptedOfferId: asText(sqlField(row, "accepted_offer_id")) || null,
    agreedPrice: asText(sqlField(row, "agreed_price")) || "0",
    status: DealLifecycleStatusSchema.parse(status),
    version: asInt(sqlField(row, "version"), 1),
  };
}

export function createMysqlImDealStore(runSql: SqlExecutor = execSql): ImDealStore {
  return {
    async get(contextId) {
      const rows = sqlRows(
        await runSql("SELECT * FROM im_contexts WHERE id = ? LIMIT 1", [contextId]),
      );
      return rows[0] ? contextFromRow(rows[0]) : null;
    },
    async getByListingBuyer(listingId, buyerId) {
      const rows = sqlRows(
        await runSql("SELECT * FROM im_contexts WHERE listing_id = ? AND buyer_id = ? LIMIT 1", [
          listingId,
          buyerId,
        ]),
      );
      return rows[0] ? contextFromRow(rows[0]) : null;
    },
    async getByWantedSeller(wantedId, sellerId) {
      const rows = sqlRows(
        await runSql("SELECT * FROM im_contexts WHERE wanted_id = ? AND seller_id = ? LIMIT 1", [
          wantedId,
          sellerId,
        ]),
      );
      return rows[0] ? contextFromRow(rows[0]) : null;
    },
    async insert(record) {
      await runSql(
        "INSERT INTO im_contexts (id, conversation_key, listing_id, wanted_id, buyer_id, seller_id, status, buyer_confirmed_at, seller_confirmed_at, deal_id, created_at, updated_at, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')",
        [
          record.contextId,
          record.conversationKey,
          record.listingId,
          record.wantedId,
          record.buyerId,
          record.sellerId,
          record.status,
          record.buyerConfirmedAt ? datetime(record.buyerConfirmedAt) : null,
          record.sellerConfirmedAt ? datetime(record.sellerConfirmedAt) : null,
          record.dealId ?? "",
          datetime(record.createdAt),
          datetime(record.updatedAt),
        ],
      );
    },
    async saveConfirmSide(input) {
      if (input.role === "buyer") {
        await runSql("UPDATE im_contexts SET buyer_confirmed_at = ?, updated_at = ? WHERE id = ?", [
          input.confirmedAt ? datetime(input.confirmedAt) : null,
          datetime(input.updatedAt),
          input.contextId,
        ]);
      } else {
        await runSql(
          "UPDATE im_contexts SET seller_confirmed_at = ?, updated_at = ? WHERE id = ?",
          [
            input.confirmedAt ? datetime(input.confirmedAt) : null,
            datetime(input.updatedAt),
            input.contextId,
          ],
        );
      }
      const rows = sqlRows(
        await runSql("SELECT * FROM im_contexts WHERE id = ? LIMIT 1", [input.contextId]),
      );
      return rows[0] ? contextFromRow(rows[0]) : null;
    },
    async attachDeal(input) {
      await runSql(
        "UPDATE im_contexts SET deal_id = ?, updated_at = ? WHERE id = ? AND IFNULL(deal_id, '') = ''",
        [input.dealId, datetime(input.updatedAt), input.contextId],
      );
      const rows = sqlRows(
        await runSql("SELECT * FROM im_contexts WHERE id = ? LIMIT 1", [input.contextId]),
      );
      const row = rows[0] ? contextFromRow(rows[0]) : null;
      return row?.dealId === input.dealId ? row : null;
    },
    async clearDealState(input) {
      const result = await runSql(
        "UPDATE im_contexts SET buyer_confirmed_at = NULL, seller_confirmed_at = NULL, deal_id = '', updated_at = ? WHERE id = ? AND deal_id = ?",
        [datetime(input.updatedAt), input.contextId, input.expectedDealId],
      );
      if (sqlAffected(result) !== 1) return null;
      const rows = sqlRows(
        await runSql("SELECT * FROM im_contexts WHERE id = ? LIMIT 1", [input.contextId]),
      );
      return rows[0] ? contextFromRow(rows[0]) : null;
    },
    async touch(contextId, updatedAt) {
      await runSql("UPDATE im_contexts SET updated_at = ? WHERE id = ?", [
        datetime(updatedAt),
        contextId,
      ]);
    },
    async listForActor(actorId, limit) {
      const rows = sqlRows(
        await runSql(
          "SELECT * FROM im_contexts WHERE buyer_id = ? OR seller_id = ? ORDER BY updated_at DESC, id DESC LIMIT ?",
          [actorId, actorId, limit],
        ),
      );
      return rows.map((row) => contextFromRow(row));
    },
    async listMessages(contextId, limit, before) {
      if (before) {
        const rows = sqlRows(
          await runSql(
            "SELECT * FROM chat_messages WHERE context_id = ? AND (created_at < ? OR (created_at = ? AND id < ?)) ORDER BY created_at DESC, id DESC LIMIT ?",
            [
              contextId,
              datetime(before.createdAt),
              datetime(before.createdAt),
              before.messageId,
              limit,
            ],
          ),
        );
        return rows.map((row) => messageFromRow(row)).reverse();
      }
      const rows = sqlRows(
        await runSql(
          "SELECT * FROM chat_messages WHERE context_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
          [contextId, limit],
        ),
      );
      return rows.map((row) => messageFromRow(row)).reverse();
    },
    async findMessageByClientId(senderId, clientMessageId) {
      const rows = sqlRows(
        await runSql(
          "SELECT * FROM chat_messages WHERE sender_id = ? AND client_message_id = ? LIMIT 1",
          [senderId, clientMessageId],
        ),
      );
      return rows[0] ? messageFromRow(rows[0]) : null;
    },
    async insertMessage(record) {
      await runSql(
        "INSERT INTO chat_messages (id, context_id, sender_id, client_message_id, kind, body, media_path, media_name, media_bytes, mime, created_at, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '')",
        [
          record.messageId,
          record.contextId,
          record.senderId,
          record.clientMessageId,
          record.kind,
          record.body,
          record.mediaPath,
          record.mediaName,
          record.mediaBytes,
          record.mime,
          datetime(record.createdAt),
        ],
      );
    },
    async insertOutbox(input) {
      await runSql(
        "INSERT INTO outbox_events (id, event_type, aggregate_type, aggregate_id, payload, status, attempt, available_at, _openid) VALUES (?, ?, ?, ?, ?, 'pending', 0, CURRENT_TIMESTAMP(3), '')",
        [
          input.eventId,
          input.eventType,
          input.aggregateType,
          input.aggregateId,
          JSON.stringify(input.payload),
        ],
      );
    },
    async insertDeal(record) {
      await runSql(
        "INSERT INTO deals (id, listing_id, wanted_id, buyer_id, seller_id, accepted_offer_id, agreed_price, meeting_time, meeting_place, status, version, created_at, updated_at, expires_at, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, ?, TIMESTAMPADD(DAY, 7, UTC_TIMESTAMP(3)), '')",
        [
          record.dealId,
          record.listingId,
          record.wantedId,
          record.buyerId,
          record.sellerId,
          record.acceptedOfferId,
          sqlMoneyParam(record.agreedPrice) ?? 0,
          record.status,
          record.version,
          datetime(Date.now()),
          datetime(Date.now()),
        ],
      );
    },
    async getDeal(dealId) {
      const rows = sqlRows(await runSql("SELECT * FROM deals WHERE id = ? LIMIT 1", [dealId]));
      return rows[0] ? dealFromRow(rows[0]) : null;
    },
    async saveDeal(record) {
      const result = await runSql(
        "UPDATE deals SET status = ?, version = ?, updated_at = ? WHERE id = ? AND version = ? AND (pending_event <=> NULL) AND status IN ('accepted', 'cancelled')",
        [record.status, record.version, datetime(Date.now()), record.dealId, record.version - 1],
      );
      return sqlAffected(result) === 1;
    },
    async insertDealEvent(input) {
      await runSql(
        "INSERT INTO deal_events (id, deal_id, actor_id, event_type, from_status, to_status, metadata, created_at, _openid) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, '')",
        [
          input.id,
          input.dealId,
          input.actorId,
          input.eventType,
          input.fromStatus,
          input.toStatus,
          datetime(Date.now()),
        ],
      );
    },
  };
}
