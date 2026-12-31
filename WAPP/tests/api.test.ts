import { afterEach, describe, expect, it, vi } from "vitest";
import { ERROR_CODES, ERROR_MESSAGES } from "@dormdeal/contracts";
import { createApiClient } from "../services/api/client";
import { createCloudTransport } from "../services/api/cloud-transport";
import { ApiError } from "../services/api/errors";
import { createMockTransport } from "../mocks/transport";

const decode = (data: unknown) => data;
afterEach(() => vi.useRealTimers());
describe("API boundary", () => {
  it("consumes the shared envelope and forwards the exact request", async () => {
    const transport = vi.fn(createMockTransport());
    const client = createApiClient({ transport, requestId: () => "req_test" });
    await expect(client.request("health.ping", {}, { decode })).resolves.toEqual({
      pong: true,
      service: "miniapp-api",
    });
    expect(transport.mock.calls[0][0]).toEqual({
      action: "health.ping",
      requestId: "req_test",
      input: {},
    });
  });
  it.each(ERROR_CODES)("maps %s without surfacing provider details", async (code) => {
    const client = createApiClient({
      transport: async () => ({
        ok: false,
        error: { code, message: "provider-private", details: { openid: "private" } },
        meta: { requestId: "req_server" },
      }),
      maxRetries: 0,
    });
    try {
      await client.request("health.ping", {}, { decode });
      throw new Error("Expected failure");
    } catch (error) {
      expect(error).toMatchObject({ code, message: ERROR_MESSAGES[code], requestId: "req_server" });
      expect(JSON.stringify(error)).not.toContain("private");
    }
  });
  it("keeps an allowlisted INVALID_INPUT field without leaking other details", async () => {
    const client = createApiClient({
      transport: async () => ({
        ok: false,
        error: { code: "INVALID_INPUT", message: "provider-private", details: { field: "price", openid: "private" } },
        meta: { requestId: "req_field" },
      }),
      maxRetries: 0,
    });
    await expect(client.request("health.ping", {}, { decode })).rejects.toMatchObject({
      code: "INVALID_INPUT",
      field: "price",
      message: ERROR_MESSAGES.INVALID_INPUT,
    });
    try {
      await client.request("health.ping", {}, { decode });
    } catch (error) {
      expect(JSON.stringify(error)).not.toContain("private");
    }
  });
  it("rejects malformed envelopes and invalid payload decoders", async () => {
    const invalid = createApiClient({ transport: createMockTransport("malformed") });
    await expect(invalid.request("health.ping", {}, { decode })).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
    const valid = createApiClient({ transport: createMockTransport() });
    await expect(
      valid.request(
        "health.ping",
        {},
        {
          decode: () => {
            throw new Error("secret details");
          },
        },
      ),
    ).rejects.toMatchObject({ code: "INVALID_RESPONSE" });
  });
  it("blocks requests offline without calling the transport", async () => {
    const transport = vi.fn(createMockTransport());
    const client = createApiClient({ transport, isOffline: () => true });
    await expect(client.request("health.ping", {}, { decode })).rejects.toMatchObject({
      code: "OFFLINE",
    });
    expect(transport).not.toHaveBeenCalled();
  });
  it("retries a safe read with bounded attempts and the same request ID", async () => {
    const transport = vi
      .fn()
      .mockRejectedValueOnce(new Error("disconnected"))
      .mockImplementation(createMockTransport());
    const client = createApiClient({ transport, retryDelayMs: 0 });
    await client.request("health.ping", {}, { decode });
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[0][0]).toEqual(transport.mock.calls[1][0]);
  });
  it("never automatically replays bootstrap or a command, even with an idempotency key", async () => {
    const transport = vi.fn().mockRejectedValue(new Error("lost response"));
    const client = createApiClient({ transport, maxRetries: 3, retryDelayMs: 0 });
    for (const action of ["session.bootstrap", "listing.publish"] as const)
      await expect(
        client.request(action, {}, { decode, idempotencyKey: "same-intent" }),
      ).rejects.toBeInstanceOf(ApiError);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(transport.mock.calls[1][0].idempotencyKey).toBe("same-intent");
  });
  it("limits a hanging transport and ignores its late completion", async () => {
    vi.useFakeTimers();
    let complete!: (value: unknown) => void;
    const transport = vi.fn(
      () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
    );
    const client = createApiClient({ transport, timeoutMs: 100, maxRetries: 0 });
    const result = client.request("health.ping", {}, { decode });
    const rejection = expect(result).rejects.toMatchObject({ code: "TIMEOUT" });
    await vi.advanceTimersByTimeAsync(101);
    await rejection;
    complete({ ok: true, data: "too late", meta: { requestId: "late" } });
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("stops retrying after connectivity is lost during backoff", async () => {
    vi.useFakeTimers();
    let offline = false;
    const transport = vi.fn().mockRejectedValue(new Error("failed"));
    const client = createApiClient({ transport, isOffline: () => offline });
    const result = client.request("health.ping", {}, { decode });
    const rejection = expect(result).rejects.toMatchObject({ code: "OFFLINE" });
    await vi.advanceTimersByTimeAsync(10);
    offline = true;
    await vi.advanceTimersByTimeAsync(500);
    await rejection;
    expect(transport).toHaveBeenCalledTimes(1);
  });
  it("maps a missing function result as invalid instead of silently succeeding", async () => {
    const client = createApiClient({
      transport: createCloudTransport({
        callFunction: async () => ({}),
      }),
    });
    await expect(client.request("session.bootstrap", {}, { decode })).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
  });
});
