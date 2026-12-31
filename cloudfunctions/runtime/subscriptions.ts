import { SubscriptionKindSchema, type SubscriptionView } from "@dormdeal/contracts";
import type { SubscriptionService } from "@dormdeal/domain";
import {
  decryptUtf8Aes256Gcm,
  encryptUtf8Aes256Gcm,
  logJson,
  newId,
  sha256Hex,
} from "@dormdeal/shared";
import { execSql } from "./mysql.js";
import { sqlAffected, sqlRows, asText } from "./sql-result.js";
import {
  subscriptionConfig,
  subscriptionFields,
  subscriptionPage,
  type SubscriptionConfig,
} from "./subscription-config.js";
import type { InAppNotificationRequest } from "./notification-delivery.js";

type Execute = typeof execSql;
const date = (time: number) => new Date(time).toISOString().slice(0, 23).replace("T", " ");
function preferenceTime(value: unknown): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  const raw = asText(value);
  const parsed = Date.parse(
    /^\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d(?:\.\d+)?$/.test(raw) ? raw.replace(" ", "T") + "Z" : raw,
  );
  return Number.isFinite(parsed) ? parsed : null;
}
export function createSubscriptionService(
  run: Execute = execSql,
  configured?: SubscriptionConfig,
): SubscriptionService {
  return {
    async view(profileId) {
      const config = configured ?? subscriptionConfig();
      if (!config.key || !config.templates.length) return { configured: false, items: [] };
      const rows = sqlRows(
        await run(
          "SELECT kind, template_id, status, updated_at FROM wechat_subscriptions WHERE profile_id = ?",
          [profileId],
        ),
      );
      return {
        configured: true,
        items: config.templates.map((template) => {
          const row = rows.find(
            (r) => r.kind === template.kind && r.template_id === template.templateId,
          );
          const status = row
            ? (asText(row.status) as SubscriptionView["items"][number]["status"])
            : "unknown";
          return {
            kind: template.kind,
            templateId: template.templateId,
            status,
            updatedAt: row ? preferenceTime(row.updated_at) : null,
          };
        }),
      };
    },
    async update(profileId, openid, input) {
      const config = configured ?? subscriptionConfig();
      const template = config.templates.find(
        (t) => t.kind === input.kind && t.templateId === input.templateId,
      );
      if (!template || !config.key) return { ok: false, code: "INVALID_STATE" };
      if (!openid) return { ok: false, code: "UNAUTHENTICATED" };
      const encrypted = encryptUtf8Aes256Gcm(config.key, openid);
      await run(
        "INSERT INTO wechat_subscriptions (profile_id, kind, template_id, status, receiver_ciphertext, updated_at, _openid) VALUES (?, ?, ?, ?, ?, ?, '') ON DUPLICATE KEY UPDATE template_id = VALUES(template_id), status = VALUES(status), receiver_ciphertext = VALUES(receiver_ciphertext), updated_at = VALUES(updated_at)",
        [profileId, input.kind, input.templateId, input.status, encrypted, date(Date.now())],
      );
      return { ok: true };
    },
  };
}

export async function enqueueSubscription(
  request: InAppNotificationRequest,
  run: Execute = execSql,
  config = subscriptionConfig(),
) {
  if (!config.key || !config.templates.some((t) => t.kind === request.kind)) return;
  const key = `${request.eventId}:${request.recipientId}:${request.kind}`;
  // No raw receiver or private chat text is copied into the delivery queue.
  await run(
    "INSERT IGNORE INTO wechat_subscription_deliveries (id, event_id, profile_id, kind, payload, status, available_at, updated_at, _openid) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, '')",
    [
      "wsd_" + sha256Hex(key).slice(0, 28),
      request.eventId,
      request.recipientId,
      request.kind,
      JSON.stringify({
        title: request.kind === "message" ? "你有新的校园消息" : request.title,
        target: request.target,
      }),
      date(Date.now()),
      date(Date.now()),
    ],
  );
}

export type SubscriptionSender = (input: {
  touser: string;
  templateId: string;
  page: string;
  data: Record<string, { value: string }>;
  miniprogramState: "developer" | "trial" | "formal";
}) => Promise<{ errCode?: number; errcode?: number }>;
export function providerOutcome(
  code: number | null,
): "sent" | "retry" | "skipped" | "failed" | "ambiguous" {
  if (code === 0) return "sent";
  if (code === -1 || code === 45009) return "retry";
  if (code === 43101) return "skipped";
  if (code === null) return "ambiguous";
  return "failed";
}
export async function processSubscriptions(
  run: Execute = execSql,
  config: SubscriptionConfig = subscriptionConfig(),
  sender?: SubscriptionSender,
  now = Date.now(),
) {
  if (!config.key || !config.templates.length) return { sent: 0, processed: 0 };
  if (!sender) throw new Error("subscription_sender_required");
  // An interrupted send may already have reached WeChat. Never auto-resend it.
  await run(
    "UPDATE wechat_subscription_deliveries SET status = 'ambiguous', reason = 'interrupted_send', updated_at = ? WHERE status = 'sending' AND updated_at < ?",
    [date(now), date(now - 5 * 60000)],
  );
  const rows = sqlRows(
    await run(
      "SELECT * FROM wechat_subscription_deliveries WHERE status = 'pending' AND attempt < 3 AND available_at <= ? ORDER BY available_at LIMIT 50",
      [date(now)],
    ),
  );
  let sent = 0;
  let processed = 0;
  for (const row of rows) {
    const id = asText(row.id);
    const profileId = asText(row.profile_id);
    const kind = SubscriptionKindSchema.parse(row.kind);
    const lease = newId("wsl_");
    const claimed = await run(
      "UPDATE wechat_subscription_deliveries SET status = 'sending', attempt = attempt + 1, lease_token = ?, updated_at = ? WHERE id = ? AND status = 'pending' AND attempt < 3 AND available_at <= ?",
      [lease, date(now), id, date(now)],
    );
    if (sqlAffected(claimed) !== 1) continue;
    processed++;
    let status: "pending" | "sent" | "skipped" | "failed" | "ambiguous" = "skipped";
    let reason = "not_authorized";
    let code: number | null = null;
    try {
      const template = config.templates.find((t) => t.kind === kind);
      const preference = sqlRows(
        await run(
          "SELECT template_id, status, receiver_ciphertext FROM wechat_subscriptions WHERE profile_id = ? AND kind = ? AND EXISTS (SELECT 1 FROM profiles p WHERE p.id = wechat_subscriptions.profile_id AND p.status = 'active')",
          [profileId, kind],
        ),
      )[0];
      if (
        template &&
        preference?.status === "accept" &&
        preference.template_id === template.templateId
      ) {
        const throttle = await run(
          "UPDATE wechat_subscriptions SET next_send_at = ? WHERE profile_id = ? AND kind = ? AND status = 'accept' AND ((next_send_at <=> NULL) OR next_send_at <= ?)",
          [date(now + (kind === "message" ? 60000 : 5000)), profileId, kind, date(now)],
        );
        if (sqlAffected(throttle) === 1) {
          const payload =
            typeof row.payload === "string"
              ? (JSON.parse(row.payload) as {
                  title: string;
                  target: { type: string; id: string | null };
                })
              : (row.payload as { title: string; target: { type: string; id: string | null } });
          const touser = decryptUtf8Aes256Gcm(config.key, asText(preference.receiver_ciphertext));
          let response: { errCode?: number; errcode?: number };
          try {
            let timer: ReturnType<typeof setTimeout> | undefined;
            try {
              response = await Promise.race([
                sender({
                  touser,
                  templateId: template.templateId,
                  page: subscriptionPage(payload.target),
                  data: subscriptionFields(template, payload.title, now),
                  miniprogramState: config.state,
                }),
                new Promise<never>((_, reject) => {
                  timer = setTimeout(() => reject(new Error("subscription_send_timeout")), 10000);
                }),
              ]);
            } finally {
              if (timer) clearTimeout(timer);
            }
            code = response.errCode ?? response.errcode ?? null;
          } catch (error) {
            const value = error as { errCode?: unknown; errcode?: unknown };
            const raw = value?.errCode ?? value?.errcode;
            code = typeof raw === "number" ? raw : null;
          }
          const outcome = providerOutcome(code);
          status =
            outcome === "retry" ? (Number(row.attempt) + 1 < 3 ? "pending" : "failed") : outcome;
          reason =
            outcome === "retry"
              ? "provider_retryable"
              : outcome === "ambiguous"
                ? "send_outcome_unknown"
                : outcome === "skipped"
                  ? "authorization_unavailable"
                  : outcome === "failed"
                    ? "provider_rejected"
                    : "delivered";
          if (status === "sent") {
            sent++;
            await run(
              "UPDATE wechat_subscriptions SET status = 'consumed' WHERE profile_id = ? AND kind = ? AND updated_at <= ?",
              [profileId, kind, date(now)],
            );
          }
          if (code === 43101)
            await run(
              "UPDATE wechat_subscriptions SET status = 'consumed' WHERE profile_id = ? AND kind = ? AND updated_at <= ?",
              [profileId, kind, date(now)],
            );
        } else reason = "throttled";
      }
    } catch {
      status = "failed";
      reason = "delivery_preparation_failed";
    }
    await run(
      "UPDATE wechat_subscription_deliveries SET status = ?, provider_code = ?, reason = ?, available_at = ?, updated_at = ? WHERE id = ? AND lease_token = ? AND status = 'sending'",
      [
        status,
        code === null ? null : String(code),
        reason,
        date(now + 60000 * (Number(row.attempt) + 1)),
        date(now),
        id,
        lease,
      ],
    );
    if (status !== "sent")
      logJson(
        status === "failed" || status === "ambiguous" ? "error" : "info",
        "subscription_delivery",
        {
          service: "worker",
          action: kind,
          reason,
          errorCode: code === null ? undefined : String(code),
        },
      );
  }
  return { sent, processed };
}
