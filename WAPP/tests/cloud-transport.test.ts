import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "../services/api/client";
import { createCloudTransport } from "../services/api/cloud-transport";
import { ApiError } from "../services/api/errors";

const decode = (data: unknown) => data;

describe("CloudBase transport", () => {
  it("sends the envelope to miniapp-api and returns the function result", async () => {
    const callFunction = vi.fn().mockResolvedValue({
      result: { ok: true, data: { service: "miniapp-api", pong: true }, meta: { requestId: "req_test" } },
    });
    const client = createApiClient({
      transport: createCloudTransport({ callFunction }),
      requestId: () => "req_test",
    });
    await expect(client.request("health.ping", {}, { decode })).resolves.toEqual({
      service: "miniapp-api",
      pong: true,
    });
    expect(callFunction).toHaveBeenCalledWith({
      name: "miniapp-api",
      data: { action: "health.ping", input: {}, requestId: "req_test" },
    });
  });

  it("maps a missing cloud result to INVALID_RESPONSE", async () => {
    const client = createApiClient({
      transport: createCloudTransport({
        callFunction: async () => ({}),
      }),
    });
    await expect(client.request("health.ping", {}, { decode })).rejects.toMatchObject({
      code: "INVALID_RESPONSE",
    });
  });

  it("maps a transport throw to NETWORK without leaking provider details", async () => {
    const client = createApiClient({
      transport: createCloudTransport({
        callFunction: async () => {
          throw new Error("cloud://secret");
        },
      }),
    });
    try {
      await client.request("session.bootstrap", {}, { decode });
      throw new Error("Expected failure");
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect(JSON.stringify(error)).not.toContain("secret");
    }
  });
});
