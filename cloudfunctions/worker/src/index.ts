import { ERROR_MESSAGES } from "@dormdeal/contracts";
import {
  MemoryConsumerReceipts,
  processNextAiExtraction,
  claimNextOutbox,
  SQL_COUNT_OUTBOX_DEPTH,
  SQL_LIST_CLAIMED,
  SQL_MARK_OUTBOX_DONE,
  applyListingModeration,
  backfillPlazaEmbeddings,
  listingInterestDocument,
  listingDocumentText,
  rebuildRecommendationProfile,
  recordRecommendationSignal,
  upsertTextEmbedding,
  wantedInterestDocument,
  wantedDocumentText,
  type AppSettings,
  type Embedder,
  type ModerationAdapter,
} from "@dormdeal/domain";
import { execSql } from "@dormdeal/runtime";
import { emitMetric, logJson, METRIC_NAMES, recordFunctionFailure } from "@dormdeal/shared";
import cloud from "wx-server-sdk";
import { CloudbaseAiJobRepository } from "../../runtime/ai-jobs.js";
import { createListingExtractionProvider } from "./ai-provider.js";

import { createCloudBaseModerationAdapter } from "../../runtime/ai-moderation.js";
import { loadAppSettings } from "../../runtime/app-settings.js";
import { createMysqlListingStore } from "../../runtime/listings.js";
import { plazaEmbedder, plazaEmbeddingStore } from "../../runtime/plaza-search-stack.js";
import { CloudFileStorageAdapter } from "../../runtime/storage.js";
import { createMysqlWantedStore } from "../../runtime/wanted.js";
import { pushChatMessageToTim } from "../../runtime/im-push.js";
import { createMysqlRecommendationStore } from "../../runtime/recommendations.js";
import { processSubscriptions } from "../../runtime/subscriptions.js";
import { processDealLifecycle } from "../../runtime/deal-lifecycle.js";
import { expireDueOffers, reconcileOfferReservations } from "../../runtime/offers.js";
import {
  deliverNotificationsForEvent,
  deliverNotificationsWithoutBlocking,
} from "../../runtime/notification-delivery.js";
import { createWorkerLeaseOwner } from "./worker-id.js";

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const receipts = new MemoryConsumerReceipts();
const listings = createMysqlListingStore();
const embeddings = plazaEmbeddingStore();
const wanted = createMysqlWantedStore();
const recommendations = createMysqlRecommendationStore();
const storage = new CloudFileStorageAdapter();

type ClaimedRow = {
  id?: unknown;
  event_type?: unknown;
  aggregate_id?: unknown;
  payload?: unknown;
};

function payloadRecord(value: unknown): Record<string, unknown> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  if (typeof value === "string") {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }
  return {};
}

function rowsOf(value: unknown): ClaimedRow[] {
  if (Array.isArray(value)) return value as ClaimedRow[];
  if (value && typeof value === "object" && "data" in value) {
    const data = value.data;
    if (Array.isArray(data)) return data as ClaimedRow[];
    if (
      data &&
      typeof data === "object" &&
      "executeResultList" in data &&
      Array.isArray(data.executeResultList)
    ) {
      return data.executeResultList as ClaimedRow[];
    }
  }
  if (
    value &&
    typeof value === "object" &&
    "executeResultList" in value &&
    Array.isArray(value.executeResultList)
  ) {
    return value.executeResultList as ClaimedRow[];
  }
  return [];
}

/** Always runs TokenHub vision model — moderationEnabled no longer skips AI. */
function moderationAdapter(settings: AppSettings): ModerationAdapter {
  return createCloudBaseModerationAdapter({
    model: settings.ai.moderationModel,
    prompt: settings.ai.moderationPrompt,
    maxImages: settings.ai.moderationMaxImages,
  });
}

export async function dispatch(
  eventId: string,
  eventType: string,
  aggregateId: string,
  settings: AppSettings,
  embedder: Embedder,
  payload?: unknown,
): Promise<void> {
  const eventPayload = payloadRecord(payload);
  if (eventType === "notification.delivery.retry") {
    const sourceEventId =
      typeof eventPayload.sourceEventId === "string" ? eventPayload.sourceEventId : "";
    const sourceEventType =
      typeof eventPayload.sourceEventType === "string" ? eventPayload.sourceEventType : "";
    const sourceAggregateId =
      typeof eventPayload.sourceAggregateId === "string" ? eventPayload.sourceAggregateId : "";
    if (!sourceEventId || !sourceEventType) throw new Error("notification_retry_payload_invalid");
    try {
      await deliverNotificationsForEvent(
        sourceEventId,
        sourceEventType,
        sourceAggregateId,
        payloadRecord(eventPayload.sourcePayload),
      );
    } catch (error) {
      recordFunctionFailure("worker", "notification.delivery.retry", error);
      throw error;
    }
    await execSql(SQL_MARK_OUTBOX_DONE, [eventId]);
    return;
  }
  await deliverNotificationsWithoutBlocking(eventId, eventType, aggregateId, eventPayload, {
    onFailure: (error) => recordFunctionFailure("worker", "notification.delivery", error),
  });
  if (eventType === "listing.moderation_requested") {
    const result = await applyListingModeration(listings, storage, moderationAdapter(settings), {
      listingId: aggregateId,
      now: Date.now(),
      requestId: eventId,
    });
    if (!result.ok && result.code !== "RESOURCE_NOT_FOUND") {
      throw new Error(`moderation_failed:${result.code}`);
    }
    await execSql(SQL_MARK_OUTBOX_DONE, [eventId]);
    return;
  }
  if (eventType === "listing.activated") {
    const snapshot = await listings.get(aggregateId);
    if (snapshot && !eventPayload.profileId) {
      await deliverNotificationsWithoutBlocking(
        eventId,
        eventType,
        aggregateId,
        {
          ...eventPayload,
          profileId: snapshot.sellerId,
          listingId: snapshot.listingId,
        },
        {
          onFailure: (error) => recordFunctionFailure("worker", "notification.delivery", error),
        },
      );
    }
    if (snapshot?.status === "active" && settings.policy.matchingEnabled) {
      try {
        await upsertTextEmbedding(embeddings, embedder, {
          entityType: "listing",
          entityId: snapshot.listingId,
          text: listingDocumentText(snapshot),
        });
        await upsertTextEmbedding(embeddings, embedder, {
          entityType: "listing_interest",
          entityId: snapshot.listingId,
          text: listingInterestDocument(snapshot),
        });
      } catch (error) {
        emitMetric(METRIC_NAMES.EMBEDDING_FAILURE_TOTAL, 1, {
          service: "worker",
          action: "upsert",
          eventType,
          reason: safeErrorReason(error),
        });
        throw error;
      }
      await recommendations.enqueueProfileDirty(snapshot.sellerId, "listing_activated");
    }
    await execSql(SQL_MARK_OUTBOX_DONE, [eventId]);
    return;
  }
  if (eventType === "wanted.activated") {
    const snapshot = await wanted.get(aggregateId);
    if (snapshot?.status === "active" && settings.policy.matchingEnabled) {
      try {
        await upsertTextEmbedding(embeddings, embedder, {
          entityType: "wanted",
          entityId: snapshot.wantedId,
          text: wantedDocumentText(snapshot),
        });
        await upsertTextEmbedding(embeddings, embedder, {
          entityType: "wanted_interest",
          entityId: snapshot.wantedId,
          text: wantedInterestDocument(snapshot),
        });
      } catch (error) {
        emitMetric(METRIC_NAMES.EMBEDDING_FAILURE_TOTAL, 1, {
          service: "worker",
          action: "upsert",
          eventType,
          reason: safeErrorReason(error),
        });
        throw error;
      }
      await recommendations.enqueueProfileDirty(snapshot.buyerId, "wanted_activated");
    }
    await execSql(SQL_MARK_OUTBOX_DONE, [eventId]);
    return;
  }
  if (eventType === "recommendation.profile.dirty") {
    try {
      await rebuildRecommendationProfile({
        store: recommendations,
        listings,
        wanted,
        embeddings,
        profileId: aggregateId,
        model: embedder.model,
        dimension: embedder.dimension,
        now: Date.now(),
      });
    } catch (error) {
      emitMetric(METRIC_NAMES.PROFILE_REBUILD_FAILURE_TOTAL, 1, {
        service: "worker",
        reason: safeErrorReason(error),
      });
      throw error;
    }
    await execSql(SQL_MARK_OUTBOX_DONE, [eventId]);
    return;
  }
  if (eventType === "deal.reserved" || eventType === "deal.completed") {
    const body = eventPayload;
    const profileId = typeof body.profileId === "string" ? body.profileId : "";
    const listingId = typeof body.listingId === "string" ? body.listingId : "";
    const wantedId = typeof body.wantedId === "string" ? body.wantedId : "";
    if (profileId && (listingId || wantedId)) {
      await recordRecommendationSignal({
        store: recommendations,
        profileId,
        targetType: listingId ? "listing" : "wanted",
        targetId: listingId || wantedId,
        action: eventType === "deal.completed" ? "deal_completed" : "deal_reserved",
        now: Date.now(),
      });
    }
    await execSql(SQL_MARK_OUTBOX_DONE, [eventId]);
    return;
  }
  if (eventType === "chat.message.created") {
    // TIM is optional realtime; missing keys skip; push failure retries via outbox.
    const pushed = await pushChatMessageToTim(payload);
    if (pushed === "skipped") {
      emitMetric(METRIC_NAMES.IM_PUSH_FAILURE_TOTAL, 1, {
        service: "worker",
        reason: "im_disabled",
        kind: "expected",
      });
    } else if (pushed === "failed") {
      emitMetric(METRIC_NAMES.IM_PUSH_FAILURE_TOTAL, 1, {
        service: "worker",
        reason: "push_failed",
        kind: "abnormal",
      });
      throw new Error("tim_push_failed");
    }
    await execSql(SQL_MARK_OUTBOX_DONE, [eventId]);
    return;
  }
  await execSql(SQL_MARK_OUTBOX_DONE, [eventId]);
}

function safeErrorReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const match = message.match(/[a-z0-9_.:-]{3,80}/i);
  return match?.[0] ?? "unknown";
}

export async function main(event: { workerId?: string } = {}): Promise<unknown> {
  const workerId = createWorkerLeaseOwner(event.workerId);
  const started = Date.now();
  const failures: string[] = [];
  try {
    const settings = await loadAppSettings();
    const embedder = plazaEmbedder(settings);
    const ai = settings.ai.extractEnabled
      ? await processNextAiExtraction({
          jobs: new CloudbaseAiJobRepository(),
          provider: createListingExtractionProvider({ model: settings.ai.extractModel }),
          now: () => Date.now(),
        })
      : { status: "idle" as const };
    if (ai.status === "succeeded") {
      const tokens = ai.usage?.totalTokens;
      if (tokens !== undefined)
        emitMetric(METRIC_NAMES.AI_TOKEN_TOTAL, tokens, {
          service: "worker",
          action: "listing.aiExtract",
        });
    }
    await claimNextOutbox(execSql, workerId);
    const claimed = rowsOf(await execSql(SQL_LIST_CLAIMED, [workerId])).slice(0, 4);
    const budgetMs = 80_000;
    for (const row of claimed) {
      if (Date.now() - started > budgetMs) break;
      if (typeof row.id !== "string") continue;
      const eventType = typeof row.event_type === "string" ? row.event_type : "unknown";
      const aggregateId = typeof row.aggregate_id === "string" ? row.aggregate_id : "";
      if (receipts.consumeOnce(row.id, "worker")) {
        try {
          await dispatch(row.id, eventType, aggregateId, settings, embedder, row.payload);
        } catch (error) {
          receipts.release(row.id, "worker");
          const reason = safeErrorReason(error);
          failures.push(reason);
          emitMetric(METRIC_NAMES.WORKER_TASK_FAILURE_TOTAL, 1, {
            service: "worker",
            eventType,
            reason,
          });
        }
      }
    }
    // Idempotent TTL sweep: overdue live offers flip to expired with one
    // outbox event each; concurrent accepts win their status CAS and the row
    // is simply skipped here.
    if (Date.now() - started < budgetMs) {
      try {
        await processDealLifecycle(execSql, Date.now());
      } catch (error) {
        failures.push(safeErrorReason(error));
        recordFunctionFailure("worker", "deal.lifecycle", error);
      }
      try {
        await processSubscriptions(execSql, undefined, (input) =>
          cloud.openapi.subscribeMessage.send(input),
        );
      } catch (error) {
        failures.push(safeErrorReason(error));
        recordFunctionFailure("worker", "subscription.delivery", error);
      }
    }
    let expiredOffers = 0;
    if (Date.now() - started < budgetMs) {
      try {
        await reconcileOfferReservations(execSql, 100);
        const expired = await expireDueOffers(execSql, Date.now(), 100);
        expiredOffers = expired.length;
        if (expiredOffers > 0) {
          emitMetric(METRIC_NAMES.OFFER_EXPIRED_TOTAL, expiredOffers, {
            service: "worker",
            action: "offerExpireSweep",
          });
        }
      } catch (error) {
        const reason = safeErrorReason(error);
        failures.push(reason);
        emitMetric(METRIC_NAMES.WORKER_TASK_FAILURE_TOTAL, 1, {
          service: "worker",
          eventType: "offer.expire_sweep",
          reason,
        });
      }
    }
    let embedded = { listings: 0, wanted: 0, listingInterest: 0, wantedInterest: 0 };
    if (settings.policy.matchingEnabled && Date.now() - started < budgetMs) {
      try {
        embedded = await backfillPlazaEmbeddings({
          listings,
          wanted,
          embeddings,
          embedder,
        });
      } catch (error) {
        failures.push(safeErrorReason(error));
        emitMetric(METRIC_NAMES.EMBEDDING_FAILURE_TOTAL, 1, {
          service: "worker",
          action: "backfill",
          reason: safeErrorReason(error),
        });
      }
    }
    const depth = await execSql(SQL_COUNT_OUTBOX_DEPTH);
    logJson("info", "worker", {
      service: "worker",
      action: "claim",
      requestId: workerId,
    });
    emitMetric(METRIC_NAMES.FN_LATENCY_MS, Date.now() - started, {
      service: "worker",
      action: "claim",
      status: failures.length ? "error" : "ok",
    });
    return {
      ok: failures.length === 0,
      claimed: claimed.length,
      depth,
      embedded,
      expiredOffers,
      ai,
      failures: failures.slice(0, 5),
    };
  } catch (error) {
    recordFunctionFailure("worker", "claim", error);
    emitMetric(METRIC_NAMES.FN_LATENCY_MS, Date.now() - started, {
      service: "worker",
      action: "claim",
      status: "error",
    });
    return {
      ok: false,
      error: { code: "INTERNAL", message: ERROR_MESSAGES.INTERNAL },
      failures: [safeErrorReason(error)],
    };
  }
}
