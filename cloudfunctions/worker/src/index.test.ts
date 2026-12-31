import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AppSettings, Embedder } from "@dormdeal/domain";

const mocks = vi.hoisted(() => ({
  execSql: vi.fn(),
  deliver: vi.fn(),
  deliverWithoutBlocking: vi.fn(),
  pushChatMessageToTim: vi.fn(),
  listingGet: vi.fn(),
  enqueueProfileDirty: vi.fn(),
  upsertTextEmbedding: vi.fn(),
  backfillPlazaEmbeddings: vi.fn(),
  processNextAiExtraction: vi.fn(),
  processDealLifecycle: vi.fn(),
  processSubscriptions: vi.fn(),
}));

vi.mock("wx-server-sdk", () => ({
  default: {
    DYNAMIC_CURRENT_ENV: "test-env",
    init: vi.fn(),
  },
}));

vi.mock("@dormdeal/runtime", () => ({ execSql: mocks.execSql }));

vi.mock("@dormdeal/shared", () => ({
  emitMetric: vi.fn(),
  logJson: vi.fn(),
  METRIC_NAMES: {
    AI_TOKEN_TOTAL: "ai_token_total",
    FN_LATENCY_MS: "fn_latency_ms",
    WORKER_TASK_FAILURE_TOTAL: "worker_task_failure_total",
    EMBEDDING_FAILURE_TOTAL: "embedding_failure_total",
  },
  recordFunctionFailure: vi.fn(),
}));

vi.mock("@dormdeal/domain", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@dormdeal/domain")>()),
  upsertTextEmbedding: mocks.upsertTextEmbedding,
  backfillPlazaEmbeddings: mocks.backfillPlazaEmbeddings,
  processNextAiExtraction: mocks.processNextAiExtraction,
}));

vi.mock("../../runtime/mysql.js", () => ({ execSql: mocks.execSql }));

vi.mock("../../runtime/plaza-search-stack.js", () => ({
  plazaEmbedder: vi.fn(() => ({ model: "test", dimension: 1 })),
  plazaEmbeddingStore: vi.fn(() => ({})),
}));

vi.mock("../../runtime/storage.js", () => ({
  CloudFileStorageAdapter: class {},
}));

vi.mock("../../runtime/listings.js", () => ({
  createMysqlListingStore: vi.fn(() => ({ get: mocks.listingGet })),
}));

vi.mock("../../runtime/wanted.js", () => ({ createMysqlWantedStore: vi.fn(() => ({})) }));

vi.mock("../../runtime/ai-jobs.js", () => ({ CloudbaseAiJobRepository: class {} }));

vi.mock("../../runtime/ai-moderation.js", () => ({
  createCloudBaseModerationAdapter: vi.fn(() => ({})),
}));

vi.mock("../../runtime/app-settings.js", () => ({
  loadAppSettings: vi.fn(async () => ({
    ai: {
      extractEnabled: false,
      extractModel: "test",
      moderationModel: "test",
      moderationPrompt: "test",
      moderationMaxImages: 1,
    },
    policy: { matchingEnabled: false },
  })),
}));

vi.mock("./ai-provider.js", () => ({
  createListingExtractionProvider: vi.fn(() => ({})),
}));

vi.mock("../../runtime/notification-delivery.js", () => ({
  deliverNotificationsForEvent: mocks.deliver,
  deliverNotificationsWithoutBlocking: mocks.deliverWithoutBlocking,
}));

vi.mock("../../runtime/im-push.js", () => ({
  pushChatMessageToTim: mocks.pushChatMessageToTim,
}));

vi.mock("../../runtime/recommendations.js", () => ({
  createMysqlRecommendationStore: vi.fn(() => ({
    enqueueProfileDirty: mocks.enqueueProfileDirty,
  })),
}));

vi.mock("../../runtime/deal-lifecycle.js", () => ({
  processDealLifecycle: mocks.processDealLifecycle,
}));
vi.mock("../../runtime/subscriptions.js", () => ({
  processSubscriptions: mocks.processSubscriptions,
}));
import { dispatch, main } from "./index.js";

const settings = { policy: { matchingEnabled: true } } as AppSettings;
const embedder = { model: "test", dimension: 3 } as Embedder;

beforeEach(() => {
  mocks.execSql.mockReset().mockResolvedValue({ affectedRows: 1 });
  mocks.deliver.mockReset().mockResolvedValue(1);
  mocks.deliverWithoutBlocking.mockReset().mockResolvedValue("delivered");
  mocks.pushChatMessageToTim.mockReset().mockResolvedValue("sent");
  mocks.listingGet.mockReset();
  mocks.enqueueProfileDirty.mockReset().mockResolvedValue(undefined);
  mocks.upsertTextEmbedding.mockReset().mockResolvedValue(undefined);
  mocks.backfillPlazaEmbeddings.mockReset().mockResolvedValue({
    listings: 0,
    wanted: 0,
    listingInterest: 0,
    wantedInterest: 0,
  });
  mocks.processDealLifecycle.mockReset().mockResolvedValue({ repaired: 0, expired: 0 });
  mocks.processSubscriptions.mockReset().mockResolvedValue({ sent: 0, processed: 0 });
  mocks.processNextAiExtraction.mockReset().mockResolvedValue({ status: "idle" });
});

describe("worker notification isolation", () => {
  it("continues the TIM side effect after notification delivery is deferred", async () => {
    mocks.deliverWithoutBlocking.mockResolvedValue("deferred");

    await dispatch("evt_chat", "chat.message.created", "ctx_1", settings, embedder, {
      peerUserId: "usr_peer",
      body: "你好",
    });

    expect(mocks.pushChatMessageToTim).toHaveBeenCalledOnce();
    expect(mocks.execSql).toHaveBeenCalledWith(expect.any(String), ["evt_chat"]);
  });

  it("continues listing embedding and recommendation work after notification is deferred", async () => {
    mocks.deliverWithoutBlocking.mockResolvedValue("deferred");
    mocks.listingGet.mockResolvedValue({
      listingId: "lst_1",
      sellerId: "usr_seller",
      status: "active",
      title: "台灯",
      description: "九成新",
      categoryId: "cat_daily",
      condition: "九成新",
      price: "20",
      media: [],
    });

    await dispatch("evt_listing", "listing.activated", "lst_1", settings, embedder, {
      profileId: "usr_seller",
      listingId: "lst_1",
    });

    expect(mocks.upsertTextEmbedding).toHaveBeenCalledTimes(2);
    expect(mocks.enqueueProfileDirty).toHaveBeenCalledWith("usr_seller", "listing_activated");
    expect(mocks.execSql).toHaveBeenCalledWith(expect.any(String), ["evt_listing"]);
  });

  it("consumes a persisted notification retry only after delivery succeeds", async () => {
    await dispatch("evt_retry", "notification.delivery.retry", "evt_source", settings, embedder, {
      sourceEventId: "evt_source",
      sourceEventType: "listing.needs_edit",
      sourceAggregateId: "lst_1",
      sourcePayload: { profileId: "usr_seller", listingId: "lst_1" },
    });

    expect(mocks.deliver).toHaveBeenCalledWith("evt_source", "listing.needs_edit", "lst_1", {
      profileId: "usr_seller",
      listingId: "lst_1",
    });
    expect(mocks.execSql).toHaveBeenCalledWith(expect.any(String), ["evt_retry"]);
  });

  it("leaves a retry event unfinished when delivery still fails", async () => {
    mocks.deliver.mockRejectedValue(new Error("notification_sql_failed"));

    await expect(
      dispatch("evt_retry", "notification.delivery.retry", "evt_source", settings, embedder, {
        sourceEventId: "evt_source",
        sourceEventType: "listing.needs_edit",
        sourceAggregateId: "lst_1",
        sourcePayload: { profileId: "usr_seller", listingId: "lst_1" },
      }),
    ).rejects.toThrow("notification_sql_failed");

    expect(mocks.execSql).not.toHaveBeenCalled();
  });
});

describe("worker outbox retries", () => {
  it("dispatches a reclaimed event again after the previous dispatch failed", async () => {
    const { main } = await import("./index.js");
    mocks.execSql.mockImplementation(async (sql: string) => {
      if (sql.includes("SELECT id, event_type")) {
        return [
          {
            id: "event-retry-1",
            event_type: "chat.message.created",
            aggregate_id: "chat-1",
            payload: {},
          },
        ];
      }
      if (sql.includes("COUNT(*)")) return [{ depth: 1 }];
      return [];
    });
    mocks.pushChatMessageToTim.mockResolvedValueOnce("failed").mockResolvedValueOnce("sent");

    const first = await main({ workerId: "scheduled-worker" });
    const second = await main({ workerId: "scheduled-worker" });

    expect(first).toMatchObject({ ok: false, failures: ["tim_push_failed"] });
    expect(second).toMatchObject({ ok: true, failures: [] });
    expect(mocks.pushChatMessageToTim).toHaveBeenCalledTimes(2);
  });
});

it("reports a failed lifecycle sweep instead of returning a successful worker result", async () => {
  mocks.processDealLifecycle.mockRejectedValue(new Error("deal_sweep_failed"));
  const result = await main({ workerId: "test-worker" });
  expect(result).toMatchObject({ ok: false, failures: ["deal_sweep_failed"] });
  expect(mocks.processSubscriptions).toHaveBeenCalledOnce();
});
