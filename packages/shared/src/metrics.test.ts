import { describe, expect, it, vi } from "vitest";

import {
  emitMetric,
  feedDegradationKind,
  isServerFailureCode,
  METRIC_NAMES,
  readDegradedReason,
  recordFunctionFailure,
} from "./metrics.js";

describe("metric emission", () => {
  it("writes an allowlisted structured metric event", () => {
    const output = vi.spyOn(console, "log").mockImplementation(() => undefined);

    const line = emitMetric(METRIC_NAMES.FN_ERROR_TOTAL, 1, {
      service: "miniapp-api",
      action: "listing.publish",
      errorCode: "INTERNAL",
      environment: "staging",
    });

    expect(JSON.parse(line)).toMatchObject({
      level: "info",
      msg: "metric",
      metric: "fn_error_total",
      value: 1,
      service: "miniapp-api",
      action: "listing.publish",
      errorCode: "INTERNAL",
      environment: "staging",
    });
    expect(output).toHaveBeenCalledOnce();
    output.mockRestore();
  });

  it("logs and returns instead of throwing for non-finite metric values", () => {
    const output = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    expect(() => emitMetric(METRIC_NAMES.FN_LATENCY_MS, Number.NaN)).not.toThrow();
    expect(JSON.parse(emitMetric(METRIC_NAMES.FN_LATENCY_MS, Number.NaN))).toMatchObject({
      level: "warn",
      msg: "metric_invalid_value",
      metric: "fn_latency_ms",
    });
    expect(output).toHaveBeenCalled();
    output.mockRestore();
  });

  it("counts only server failures as function errors", () => {
    expect(isServerFailureCode("INTERNAL")).toBe(true);
    expect(isServerFailureCode("UNAUTHENTICATED")).toBe(false);
    expect(isServerFailureCode("INVALID_INPUT")).toBe(false);
    expect(isServerFailureCode("NOT_IMPLEMENTED")).toBe(false);
  });

  it("records uncaught function failures without leaking the error object", () => {
    const output = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const metricOutput = vi.spyOn(console, "log").mockImplementation(() => undefined);
    recordFunctionFailure("admin-api", "GET /admin", new Error("db offline"));

    expect(JSON.parse(output.mock.calls[0][0] as string)).toMatchObject({
      level: "error",
      msg: "admin-api",
      service: "admin-api",
      action: "GET /admin",
      errorCode: "INTERNAL",
    });
    expect(output.mock.calls[0][0]).not.toContain("db offline");
    expect(output).toHaveBeenCalledOnce();
    expect(metricOutput).toHaveBeenCalledOnce();
    output.mockRestore();
    metricOutput.mockRestore();
  });

  it("emits degraded-feed counters with bounded reason and kind labels", () => {
    const output = vi.spyOn(console, "log").mockImplementation(() => undefined);

    const line = emitMetric(METRIC_NAMES.FEED_DEGRADED_TOTAL, 1, {
      service: "miniapp-api",
      action: "feed.recommend",
      reason: "embedding_unavailable",
      kind: feedDegradationKind("embedding_unavailable"),
    });

    expect(JSON.parse(line)).toMatchObject({
      msg: "metric",
      metric: "feed_degraded_total",
      value: 1,
      reason: "embedding_unavailable",
      kind: "abnormal",
    });
    output.mockRestore();
  });

  it("classifies expected vs abnormal degradation reasons", () => {
    expect(feedDegradationKind("cold_start")).toBe("expected");
    expect(feedDegradationKind("personalization_disabled")).toBe("expected");
    expect(feedDegradationKind("embedding_index_warming")).toBe("expected");
    expect(feedDegradationKind("embedding_unavailable")).toBe("abnormal");
    expect(feedDegradationKind("profile_stale")).toBe("abnormal");
    expect(feedDegradationKind("totally_new_reason")).toBe("abnormal");
  });

  it("reads degradedReason only from degraded object payloads", () => {
    expect(readDegradedReason({ items: [], degradedReason: "cold_start" })).toBe("cold_start");
    expect(readDegradedReason({ items: [] })).toBeUndefined();
    expect(readDegradedReason({ degradedReason: "" })).toBeUndefined();
    expect(readDegradedReason({ degradedReason: 42 })).toBeUndefined();
    expect(readDegradedReason(null)).toBeUndefined();
    expect(readDegradedReason("cold_start")).toBeUndefined();
    expect(readDegradedReason([{ degradedReason: "cold_start" }])).toBeUndefined();
  });
});
