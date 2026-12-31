import { logJson } from "./log.js";

export const METRIC_NAMES = {
  FN_ERROR_TOTAL: "fn_error_total",
  FN_LATENCY_MS: "fn_latency_ms",
  OUTBOX_DEPTH: "outbox_depth",
  OUTBOX_OLDEST_AGE_SECONDS: "outbox_oldest_age_seconds",
  OUTBOX_DEAD_LETTER_TOTAL: "outbox_dead_letter_total",
  IDEMPOTENCY_REPLAY_TOTAL: "idempotency_replay_total",
  AI_TOKEN_TOTAL: "ai_token_total",
  SECURITY_EVENT_TOTAL: "security_event_total",
  FEED_DEGRADED_TOTAL: "feed_degraded_total",
  EMBEDDING_FAILURE_TOTAL: "embedding_failure_total",
  PROFILE_REBUILD_FAILURE_TOTAL: "profile_rebuild_failure_total",
  IM_PUSH_FAILURE_TOTAL: "im_push_failure_total",
  WORKER_TASK_FAILURE_TOTAL: "worker_task_failure_total",
  OFFER_RECOVERY_TOTAL: "offer_recovery_total",
  OFFER_EXPIRED_TOTAL: "offer_expired_total",
} as const;

export type MetricName = (typeof METRIC_NAMES)[keyof typeof METRIC_NAMES];

export type MetricLabels = {
  service?: string;
  action?: string;
  errorCode?: string;
  eventType?: string;
  status?: string;
  severity?: "low" | "medium" | "high" | "critical";
  environment?: "staging" | "prod" | "test";
  /** Bounded degradation reason code (domain enum value or error token). Never an entity id. */
  reason?: string;
  /** expected = 正常业务降级（新用户冷启动等）；abnormal = 依赖故障或积压。 */
  kind?: "expected" | "abnormal";
};

/** 预期降级：新用户/关闭个性化/索引部署后预热，不触发错误告警。 */
const EXPECTED_DEGRADED_REASONS = new Set([
  "personalization_disabled",
  "cold_start",
  "embedding_index_warming",
]);

export function feedDegradationKind(reason: string): "expected" | "abnormal" {
  return EXPECTED_DEGRADED_REASONS.has(reason) ? "expected" : "abnormal";
}

/** Extract a top-level `degradedReason` code from an action response payload, if degraded. */
export function readDegradedReason(data: unknown): string | undefined {
  if (!data || typeof data !== "object" || Array.isArray(data)) return undefined;
  const reason = (data as Record<string, unknown>).degradedReason;
  return typeof reason === "string" && reason ? reason : undefined;
}

export function isServerFailureCode(errorCode: string | undefined): boolean {
  return errorCode === "INTERNAL";
}

/** Emit a CloudBase-log-compatible metric event without accepting arbitrary labels. */
export function emitMetric(name: MetricName, value: number, labels: MetricLabels = {}): string {
  if (!Number.isFinite(value)) {
    return logJson("warn", "metric_invalid_value", { metric: name });
  }

  return logJson("info", "metric", { metric: name, value, ...labels });
}

export function recordFunctionFailure(service: string, action: string, _error: unknown): void {
  logJson("error", service, { service, action, errorCode: "INTERNAL" });
  emitMetric(METRIC_NAMES.FN_ERROR_TOTAL, 1, { service, action, errorCode: "INTERNAL" });
}
