import type { NotificationItem, NotificationKind, NotificationTarget } from "@dormdeal/contracts";
import type { NotificationStore } from "@dormdeal/domain";

import { execSql } from "./mysql.js";
import { asText, sqlAffected, sqlField, sqlRows } from "./sql-result.js";

const KINDS = new Set<NotificationKind>([
  "message",
  "match",
  "offer",
  "deal",
  "verification",
  "moderation",
  "appeal",
  "system",
]);
const TARGETS = new Set<NotificationTarget["type"]>([
  "chat",
  "listing",
  "wanted",
  "profile",
  "appeal",
  "verification",
  "none",
]);

function jsonRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const text = asText(value).trim();
  if (!text) return new Date(0).toISOString();
  const normalized = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(text)
    ? `${text.replace(" ", "T")}Z`
    : text;
  const date = new Date(normalized);
  return Number.isFinite(date.getTime()) ? date.toISOString() : new Date(0).toISOString();
}

function itemFromRow(row: Record<string, unknown>): NotificationItem {
  const payload = jsonRecord(sqlField(row, "payload"));
  const rawKind = asText(sqlField(row, "type"));
  const rawTarget = asText(sqlField(row, "entity_type"));
  const rawCount = Number(payload.count);
  return {
    notificationId: asText(sqlField(row, "id")),
    kind: KINDS.has(rawKind as NotificationKind) ? (rawKind as NotificationKind) : "system",
    title: asText(payload.title).slice(0, 80) || "系统通知",
    body: asText(payload.body).slice(0, 240) || "你有一条新通知",
    count: Number.isInteger(rawCount) && rawCount > 0 ? rawCount : 1,
    target: {
      type: TARGETS.has(rawTarget as NotificationTarget["type"])
        ? (rawTarget as NotificationTarget["type"])
        : "none",
      id: asText(sqlField(row, "entity_id")) || null,
    },
    readAt: sqlField(row, "read_at") == null ? null : iso(sqlField(row, "read_at")),
    createdAt: iso(sqlField(row, "created_at")),
  };
}

export function createMysqlNotificationStore(runSql = execSql): NotificationStore {
  return {
    async list(profileId, input) {
      const params: unknown[] = [profileId];
      let sql =
        "SELECT id, type, entity_type, entity_id, payload, read_at, created_at FROM notifications WHERE profile_id = ? AND ((JSON_EXTRACT(payload, '$.count') <=> NULL) OR JSON_EXTRACT(payload, '$.count') > 0)";
      if (input.cursor) {
        sql +=
          " AND (created_at, id) < (SELECT created_at, id FROM notifications WHERE id = ? AND profile_id = ? LIMIT 1)";
        params.push(input.cursor, profileId);
      }
      sql += " ORDER BY created_at DESC, id DESC LIMIT ?";
      params.push(input.limit + 1);
      const rows = sqlRows(await runSql(sql, params));
      const hasMore = rows.length > input.limit;
      const items = rows.slice(0, input.limit).map(itemFromRow);
      return {
        items,
        nextCursor: hasMore ? (items.at(-1)?.notificationId ?? null) : null,
      };
    },

    async countUnread(profileId) {
      const row = sqlRows(
        await runSql(
          "SELECT COUNT(*) AS n FROM notifications WHERE profile_id = ? AND (read_at <=> NULL) AND ((JSON_EXTRACT(payload, '$.count') <=> NULL) OR JSON_EXTRACT(payload, '$.count') > 0)",
          [profileId],
        ),
      )[0];
      return Math.max(0, Number(sqlField(row ?? {}, "n")) || 0);
    },

    async markRead(profileId, notificationId) {
      const result = notificationId
        ? await runSql(
            "UPDATE notifications SET read_at = CURRENT_TIMESTAMP(3) WHERE id = ? AND profile_id = ? AND (read_at <=> NULL)",
            [notificationId, profileId],
          )
        : await runSql(
            "UPDATE notifications SET read_at = CURRENT_TIMESTAMP(3) WHERE profile_id = ? AND (read_at <=> NULL)",
            [profileId],
          );
      return sqlAffected(result);
    },
  };
}
