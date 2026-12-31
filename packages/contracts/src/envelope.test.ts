import { describe, expect, it } from "vitest";

import {
  DomainEventEnvelopeSchema,
  ERROR_CODE_SET,
  MiniappRequestSchema,
  MiniappResponseSchema,
  isErrorCode,
  parseMiniappRequest,
} from "./index.js";

describe("miniapp envelope", () => {
  it("accepts a valid request", () => {
    const parsed = parseMiniappRequest({
      action: "health.ping",
      requestId: "req_1",
      input: {},
    });
    expect(parsed.action).toBe("health.ping");
    expect(MiniappRequestSchema.safeParse(parsed).success).toBe(true);
  });

  it("rejects missing requestId", () => {
    expect(MiniappRequestSchema.safeParse({ action: "health.ping" }).success).toBe(false);
  });

  it("accepts success and failure responses", () => {
    const ok = MiniappResponseSchema.parse({
      ok: true,
      data: { pong: true },
      meta: { requestId: "req_1" },
    });
    expect(ok.ok).toBe(true);
    const fail = MiniappResponseSchema.parse({
      ok: false,
      error: { code: "UNAUTHENTICATED", message: "请先登录" },
      meta: { requestId: "req_1" },
    });
    expect(fail.ok).toBe(false);
  });
});

describe("error codes", () => {
  it("rejects unknown error codes", () => {
    expect(isErrorCode("OPERATION_FAILED")).toBe(false);
    expect(ERROR_CODE_SET.has("UNAUTHENTICATED")).toBe(true);
    const parsed = MiniappResponseSchema.safeParse({
      ok: false,
      error: { code: "WEIRD_CODE", message: "nope" },
      meta: { requestId: "req_1" },
    });
    expect(parsed.success).toBe(false);
  });
});

describe("domain event envelope", () => {
  it("requires public fields", () => {
    const parsed = DomainEventEnvelopeSchema.parse({
      event_id: "evt_1",
      occurred_at: "2026-09-10T00:00:00.000Z",
      aggregate_id: "lst_1",
      actor_id: "usr_1",
      request_id: "req_1",
      schema_version: 1,
      event_type: "listing.activated",
    });
    expect(parsed.schema_version).toBe(1);
    expect(
      DomainEventEnvelopeSchema.safeParse({
        event_id: "evt_1",
        aggregate_id: "lst_1",
      }).success,
    ).toBe(false);
  });
});
