const LOG_ALLOWLIST = new Set([
  "level",
  "msg",
  "service",
  "action",
  "requestId",
  "profileId",
  "errorCode",
  "latencyMs",
  "status",
  "eventType",
  "aggregateId",
  "metric",
  "value",
  "environment",
  "severity",
  "reason",
  "kind",
]);

const FORBIDDEN = new Set(["event", "context", "env", "headers", "body", "openid", "secret"]);

export type LogLevel = "info" | "warn" | "error";

export function sanitizeLogFields(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (FORBIDDEN.has(key)) continue;
    if (!LOG_ALLOWLIST.has(key)) continue;
    if (value === undefined) continue;
    out[key] = value;
  }
  return out;
}

export function logJson(
  level: LogLevel,
  msg: string,
  fields: Record<string, unknown> = {},
): string {
  const payload = {
    level,
    msg,
    ...sanitizeLogFields(fields),
    ts: new Date().toISOString(),
  };
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
  return line;
}
