import { describe, expect, it, vi } from "vitest";
vi.mock("./mysql.js", () => ({ execSql: vi.fn() }));
vi.mock("wx-server-sdk", () => ({ default: { openapi: { subscribeMessage: { send: vi.fn() } } } }));
import {
  createSubscriptionService,
  enqueueSubscription,
  processSubscriptions,
  providerOutcome,
} from "./subscriptions.js";
import {
  subscriptionConfig,
  subscriptionFields,
  subscriptionPage,
  type SubscriptionConfig,
} from "./subscription-config.js";
import { decryptUtf8Aes256Gcm, encryptUtf8Aes256Gcm } from "@dormdeal/shared";
const config: SubscriptionConfig = {
  key: Buffer.alloc(32, 7),
  state: "trial",
  templates: [
    {
      kind: "message",
      templateId: "approved-test-template",
      fields: { thing1: "title", time2: "time", thing3: "hint" },
    },
  ],
};
const now = Date.UTC(2026, 9, 31, 2, 0);

describe("WeChat subscription boundaries", () => {
  it("defaults off and validates configuration instead of inventing templates", () => {
    expect(subscriptionConfig({})).toMatchObject({ key: null, templates: [] });
    expect(() =>
      subscriptionConfig({
        WECHAT_SUBSCRIPTION_TEMPLATES: "not json",
        WECHAT_SUBSCRIPTION_ENCRYPTION_KEY: "bad",
      }),
    ).toThrow();
    const env = {
      WECHAT_SUBSCRIPTION_TEMPLATES: JSON.stringify(config.templates),
      WECHAT_SUBSCRIPTION_ENCRYPTION_KEY: config.key!.toString("base64"),
      WECHAT_SUBSCRIPTION_STATE: "trial",
    };
    expect(subscriptionConfig(env).templates).toEqual(config.templates);
    expect(() =>
      subscriptionConfig({
        ...env,
        WECHAT_SUBSCRIPTION_TEMPLATES: JSON.stringify([...config.templates, ...config.templates]),
      }),
    ).toThrow("subscription_duplicate_kind");
  });
  it("keeps encrypted identity server-side and accepts only server-configured template/kind", async () => {
    const run = vi.fn(async () => ({ affectedRows: 1 }));
    const service = createSubscriptionService(run, config);
    expect(
      await service.update("my-profile", "my-private-openid", {
        kind: "message",
        templateId: "wrong",
        status: "accept",
      }),
    ).toMatchObject({ code: "INVALID_STATE" });
    expect(
      await service.update("my-profile", "", {
        kind: "message",
        templateId: "approved-test-template",
        status: "accept",
      }),
    ).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(
      await service.update("my-profile", "my-private-openid", {
        kind: "message",
        templateId: "approved-test-template",
        status: "accept",
      }),
    ).toEqual({ ok: true });
    const params = run.mock.calls[0]?.[1] as unknown as unknown[];
    expect(params[0]).toBe("my-profile");
    expect(String(params[4])).not.toContain("my-private-openid");
    expect(decryptUtf8Aes256Gcm(config.key!, String(params[4]))).toBe("my-private-openid");
    const disabled = createSubscriptionService(run, { ...config, key: null });
    expect(await disabled.view("profile")).toEqual({ configured: false, items: [] });
  });
  it.each(["2026-10-31 02:00:00.000", "2026-10-31T02:00:00.000Z", new Date(now)])(
    "reads persisted consent timestamps without changing timezone: %s",
    async (updated_at) => {
      const run = vi.fn(async () => ({
        data: {
          executeResultList: [
            {
              kind: "message",
              template_id: "approved-test-template",
              status: "accept",
              updated_at,
            },
          ],
        },
      }));
      const view = await createSubscriptionService(run, config).view("profile");
      expect(view.items[0]).toMatchObject({ status: "accept", updatedAt: now });
    },
  );
  it("routes only known business IDs and applies WeChat keyword limits", () => {
    expect(subscriptionPage({ type: "chat", id: "imc_01ARZ3NDEKTSV4RRFFQ69G5FAV" })).toContain(
      "pages/chat/index?contextId=",
    );
    expect(subscriptionPage({ type: "listing", id: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV" })).toContain(
      "plaza=sell",
    );
    expect(subscriptionPage({ type: "wanted", id: "wnt_01ARZ3NDEKTSV4RRFFQ69G5FAV" })).toContain(
      "plaza=want",
    );
    expect(subscriptionPage({ type: "chat", id: "https://example.test/" })).toBe(
      "pages/notifications/index",
    );
    const fields = subscriptionFields(
      {
        ...config.templates[0]!,
        fields: { phrase1: "title", thing2: "hint", date3: "time", time4: "time" },
      },
      "你有一条新的校园通知",
      now,
    );
    expect([...fields.phrase1!.value]).toHaveLength(5);
    expect(fields.date3!.value).toBe("2026-10-31");
    expect(fields.time4!.value).toBe("2026-10-31 10:00");
  });
  it("queues stable event IDs without copying private chat bodies", async () => {
    const run = vi.fn(async (_sql: string, _params?: unknown[]) => ({ affectedRows: 1 }));
    const request = {
      eventId: "event",
      recipientId: "profile",
      kind: "message" as const,
      title: "private title",
      body: "private chat",
      target: { type: "chat" as const, id: "context" },
    };
    await enqueueSubscription(request, run, config);
    await enqueueSubscription(request, run, config);
    expect(run.mock.calls[0]?.[1]?.[0]).toBe(run.mock.calls[1]?.[1]?.[0]);
    expect(JSON.stringify(run.mock.calls)).not.toContain("private chat");
    expect(JSON.stringify(run.mock.calls)).not.toContain("private title");
  });
  it.each([0, -1, 45009, 43101, 47003, null])("classifies provider response %s", (code) => {
    expect(providerOutcome(code)).toBe(
      code === 0
        ? "sent"
        : code === -1 || code === 45009
          ? "retry"
          : code === 43101
            ? "skipped"
            : code === null
              ? "ambiguous"
              : "failed",
    );
  });
  it("claims once across workers, limits retries and never replays ambiguous sends", async () => {
    let pending = true;
    let attempt = 0;
    let lastStatus = "";
    const run = vi.fn(async (sql: string, params: unknown[] = []): Promise<unknown> => {
      if (sql.startsWith("SELECT * FROM wechat_subscription_deliveries"))
        return pending
          ? [
              {
                id: "delivery",
                profile_id: "profile",
                kind: "message",
                attempt,
                payload: {
                  title: "新消息",
                  target: { type: "chat", id: "imc_01ARZ3NDEKTSV4RRFFQ69G5FAV" },
                },
              },
            ]
          : [];
      if (sql.includes("status = 'sending', attempt")) {
        if (!pending) return { affectedRows: 0 };
        pending = false;
        attempt++;
        return { affectedRows: 1 };
      }
      if (sql.startsWith("SELECT template_id"))
        return [
          {
            status: "accept",
            template_id: "approved-test-template",
            receiver_ciphertext: encryptUtf8Aes256Gcm(config.key!, "receiver"),
          },
        ];
      if (sql.startsWith("UPDATE wechat_subscription_deliveries SET status = ?")) {
        lastStatus = String(params[0]);
        pending = lastStatus === "pending";
      }
      return { affectedRows: 1 };
    });
    const sender = vi.fn(async () => ({ errCode: 0 }));
    await Promise.all([
      processSubscriptions(run, config, sender, now),
      processSubscriptions(run, config, sender, now),
    ]);
    expect(sender).toHaveBeenCalledTimes(1);
    expect(lastStatus).toBe("sent");
    pending = true;
    attempt = 0;
    sender.mockResolvedValue({ errCode: -1 });
    for (let i = 0; i < 3; i++) await processSubscriptions(run, config, sender, now + i * 60000);
    expect(attempt).toBe(3);
    expect(lastStatus).toBe("failed");
    pending = true;
    attempt = 0;
    sender.mockRejectedValue(new Error("response lost with private data"));
    await processSubscriptions(run, config, sender, now);
    const calls = sender.mock.calls.length;
    await processSubscriptions(run, config, sender, now + 600000);
    expect(sender).toHaveBeenCalledTimes(calls);
    expect(lastStatus).toBe("ambiguous");
  });
});
