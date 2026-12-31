import { enqueueSubscription } from "./subscriptions.js";
import { sha256Hex } from "@dormdeal/shared";
import type { NotificationKind, NotificationTarget } from "@dormdeal/contracts";

import { execSql } from "./mysql.js";
import { asText, sqlAffected, sqlField, sqlRows } from "./sql-result.js";

type Template = {
  kind: NotificationKind;
  title: string;
  body: string;
};

export type InAppNotificationRequest = Template & {
  eventId: string;
  recipientId: string;
  target: NotificationTarget;
  aggregate?: boolean;
};

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function compactBody(value: unknown, fallback: string): string {
  const body = text(value).replace(/\s+/g, " ");
  return (body || fallback).slice(0, 120);
}

export function notificationsForEvent(
  eventId: string,
  eventType: string,
  aggregateId: string,
  rawPayload: Record<string, unknown>,
): InAppNotificationRequest[] {
  const buyerId = text(rawPayload.buyerId);
  const sellerId = text(rawPayload.sellerId);
  const explicitRecipient = text(rawPayload.recipientId) || text(rawPayload.profileId);
  const recipients = [...new Set([explicitRecipient, buyerId, sellerId].filter(Boolean))];
  const targetId =
    text(rawPayload.contextId) ||
    text(rawPayload.listingId) ||
    text(rawPayload.wantedId) ||
    text(rawPayload.appealId) ||
    aggregateId;
  const target = (type: NotificationTarget["type"], id = targetId): NotificationTarget => ({
    type,
    id: id || null,
  });
  const make = (
    recipientId: string,
    template: Template,
    notificationTarget: NotificationTarget,
    aggregate = false,
  ): InAppNotificationRequest => ({
    eventId,
    recipientId,
    target: notificationTarget,
    aggregate,
    ...template,
  });

  if (eventType === "chat.message.created") {
    const recipientId = text(rawPayload.peerUserId);
    if (!recipientId) return [];
    const kind = text(rawPayload.kind);
    const fallback =
      kind === "image" ? "[图片]" : kind === "file" ? "[文件]" : "你收到了一条新消息";
    return [
      make(
        recipientId,
        { kind: "message", title: "新消息", body: compactBody(rawPayload.body, fallback) },
        target("chat", text(rawPayload.contextId)),
        true,
      ),
    ];
  }

  if (eventType.startsWith("match.")) {
    return recipients.map((recipientId) =>
      make(
        recipientId,
        { kind: "match", title: "发现新的校园匹配", body: "有一条新内容可能符合你的需求。" },
        target(text(rawPayload.wantedId) ? "wanted" : "listing"),
        true,
      ),
    );
  }
  if (eventType.startsWith("offer.")) {
    const label = eventType.endsWith("accepted")
      ? "出价已接受"
      : eventType.endsWith("rejected")
        ? "出价有新结果"
        : "收到新的出价";
    return recipients.map((recipientId) =>
      make(
        recipientId,
        { kind: "offer", title: label, body: "打开详情查看本次议价进展。" },
        target("listing"),
      ),
    );
  }
  if (eventType.startsWith("deal.")) {
    const title = eventType.endsWith("completed")
      ? "交易已完成"
      : eventType.endsWith("cancelled")
        ? "交易已取消"
        : "交易已锁定";
    return recipients.map((recipientId) =>
      make(
        recipientId,
        { kind: "deal", title, body: "打开详情查看交易状态与面交约定。" },
        text(rawPayload.dealId).startsWith("deal_")
          ? target("deal", text(rawPayload.dealId))
          : target(text(rawPayload.wantedId) ? "wanted" : "listing"),
      ),
    );
  }
  if (eventType.startsWith("campus_verification.")) {
    const recipientId = explicitRecipient || aggregateId;
    if (!recipientId) return [];
    const title = eventType.endsWith("approved")
      ? "校园认证已通过"
      : eventType.endsWith("rejected")
        ? "校园认证未通过"
        : eventType.endsWith("unbound")
          ? "校园身份已解绑"
          : "校园认证状态已更新";
    return [
      make(
        recipientId,
        { kind: "verification", title, body: "打开“我的”查看最新认证状态。" },
        target("verification", recipientId),
      ),
    ];
  }
  if (eventType.startsWith("listing.")) {
    if (!explicitRecipient) return [];
    const title = eventType.endsWith("activated")
      ? "闲置已通过审核"
      : eventType.endsWith("blocked")
        ? "闲置未通过审核"
        : "闲置状态已更新";
    return [
      make(
        explicitRecipient,
        { kind: "moderation", title, body: "打开详情查看当前状态。" },
        target("listing"),
      ),
    ];
  }
  if (eventType.startsWith("appeal.")) {
    if (!explicitRecipient) return [];
    return [
      make(
        explicitRecipient,
        { kind: "appeal", title: "申诉状态已更新", body: "打开申诉页查看处理结果。" },
        target("appeal"),
      ),
    ];
  }
  if (eventType === "notification.requested" || eventType.startsWith("system.")) {
    if (!explicitRecipient) return [];
    return [
      make(
        explicitRecipient,
        {
          kind: "system",
          title: compactBody(rawPayload.title, "系统通知").slice(0, 80),
          body: compactBody(rawPayload.body, "你有一条新的系统通知"),
        },
        target("none", ""),
      ),
    ];
  }
  return [];
}

export async function deliverInAppNotification(
  request: InAppNotificationRequest,
  runSql = execSql,
): Promise<"created" | "aggregated" | "duplicate"> {
  const groupSeed = request.aggregate
    ? `${request.recipientId}:${request.kind}:${request.target.type}:${request.target.id ?? ""}`
    : `${request.recipientId}:${request.eventId}`;
  const notificationId = `ntf_${sha256Hex(groupSeed).slice(0, 28)}`;
  const dedupeKey = `in_app:${request.recipientId}:${request.eventId}`;
  const deliveryId = `ndl_${sha256Hex(dedupeKey).slice(0, 28)}`;
  const payload = JSON.stringify({
    title: request.title,
    body: request.body,
    count: request.aggregate ? 0 : 1,
  });

  await runSql(
    "INSERT IGNORE INTO notifications (id, profile_id, type, entity_type, entity_id, payload, read_at, _openid) VALUES (?, ?, ?, ?, ?, ?, NULL, '')",
    [
      notificationId,
      request.recipientId,
      request.kind,
      request.target.type,
      request.target.id ?? "",
      payload,
    ],
  );
  const delivered = await runSql(
    "INSERT IGNORE INTO notification_deliveries (id, notification_id, channel, status, dedupe_key, attempt, _openid) VALUES (?, ?, 'in_app', 'pending', ?, 1, '')",
    [deliveryId, notificationId, dedupeKey],
  );
  if (sqlAffected(delivered) === 0) {
    const rows = sqlRows(
      await runSql(
        "SELECT status FROM notification_deliveries WHERE dedupe_key = ? AND channel = 'in_app' LIMIT 1",
        [dedupeKey],
      ),
    );
    if (asText(sqlField(rows[0] ?? {}, "status")) !== "pending") return "duplicate";
  }

  if (request.aggregate) {
    await runSql(
      "UPDATE notifications SET payload = JSON_SET(COALESCE(payload, JSON_OBJECT()), '$.title', ?, '$.body', ?, '$.count', (SELECT COUNT(*) FROM notification_deliveries WHERE notification_id = ? AND channel = 'in_app' AND status IN ('pending', 'sent'))), read_at = NULL, created_at = CURRENT_TIMESTAMP(3) WHERE id = ?",
      [request.title, request.body, notificationId, notificationId],
    );
  }
  await runSql(
    "UPDATE notification_deliveries SET status = 'sent', attempt = attempt + 1 WHERE id = ? AND status = 'pending'",
    [deliveryId],
  );
  return request.aggregate ? "aggregated" : "created";
}

export async function deliverNotificationsForEvent(
  eventId: string,
  eventType: string,
  aggregateId: string,
  payload: Record<string, unknown>,
  runSql = execSql,
): Promise<number> {
  const requests = notificationsForEvent(eventId, eventType, aggregateId, payload);
  for (const request of requests) {
    await deliverInAppNotification(request, runSql);
    await enqueueSubscription(request, runSql);
  }
  return requests.length;
}

type NotificationDelivery = typeof deliverNotificationsForEvent;

export async function deliverNotificationsWithoutBlocking(
  eventId: string,
  eventType: string,
  aggregateId: string,
  payload: Record<string, unknown>,
  deps: {
    deliver?: NotificationDelivery;
    runSql?: typeof execSql;
    onFailure?: (error: unknown) => void;
  } = {},
): Promise<"delivered" | "deferred"> {
  const deliver = deps.deliver ?? deliverNotificationsForEvent;
  const runSql = deps.runSql ?? execSql;
  try {
    await deliver(eventId, eventType, aggregateId, payload);
    return "delivered";
  } catch (error) {
    deps.onFailure?.(error);
    const retryEventId = `evt_${sha256Hex(`notification:${eventId}`).slice(0, 28)}`;
    try {
      await runSql(
        "INSERT IGNORE INTO outbox_events (id, event_type, aggregate_type, aggregate_id, payload, status, attempt, available_at, _openid) VALUES (?, ?, ?, ?, ?, 'pending', 0, CURRENT_TIMESTAMP(3), '')",
        [
          retryEventId,
          "notification.delivery.retry",
          "notification",
          eventId,
          JSON.stringify({
            sourceEventId: eventId,
            sourceEventType: eventType,
            sourceAggregateId: aggregateId,
            sourcePayload: payload,
          }),
        ],
      );
      return "deferred";
    } catch (retryError) {
      deps.onFailure?.(retryError);
      throw retryError;
    }
  }
}
