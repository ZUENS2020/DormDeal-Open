import { ERROR_MESSAGES } from "@dormdeal/contracts";
import {
  SQL_COUNT_OUTBOX_DEAD_LETTER,
  SQL_COUNT_OUTBOX_DEPTH,
  SQL_OUTBOX_OLDEST_AGE_SECONDS,
  SQL_RECLAIM_EXPIRED_LOCKS,
  backfillPlazaEmbeddings,
  rebuildRecommendationProfile,
  purgeExpiredListingArtifacts,
  settingsToLimits,
} from "@dormdeal/domain";
import { execSql } from "@dormdeal/runtime";
import { emitMetric, logJson, METRIC_NAMES, recordFunctionFailure } from "@dormdeal/shared";
import { extractOutboxMetrics, oldestOutboxAge } from "./outbox-metrics.js";
import { loadAppSettings } from "../../runtime/app-settings.js";
import { createMysqlListingStore } from "../../runtime/listings.js";
import { plazaEmbedder, plazaEmbeddingStore } from "../../runtime/plaza-search-stack.js";
import { createMysqlWantedStore } from "../../runtime/wanted.js";
import { createMysqlRecommendationStore } from "../../runtime/recommendations.js";

const listings = createMysqlListingStore();
const wanted = createMysqlWantedStore();
const recommendations = createMysqlRecommendationStore();

/** 提取有界 reason token，避免把完整错误文本放进 metric label。 */
function cronErrorReason(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const match = message.match(/[a-z0-9_.:-]{3,80}/i);
  return match?.[0] ?? "unknown";
}

export async function main(): Promise<unknown> {
  const started = Date.now();
  try {
    const updated = await execSql(SQL_RECLAIM_EXPIRED_LOCKS);
    const settings = await loadAppSettings();
    const purged = await purgeExpiredListingArtifacts(
      listings,
      Date.now(),
      settingsToLimits(settings).draftTtlMs,
    );
    const embedder = plazaEmbedder(settings);
    const embeddings = plazaEmbeddingStore();
    let embedded = { listings: 0, wanted: 0, listingInterest: 0, wantedInterest: 0 };
    if (settings.policy.matchingEnabled) {
      try {
        embedded = await backfillPlazaEmbeddings({
          listings,
          wanted,
          embeddings,
          embedder,
        });
      } catch (error) {
        // Embedding 失败不能中断 cron tick：outbox 指标仍需照常产出
        emitMetric(METRIC_NAMES.EMBEDDING_FAILURE_TOTAL, 1, {
          service: "cron",
          action: "backfill",
          reason: cronErrorReason(error),
        });
      }
    }
    const rebuilt: string[] = [];
    const rebuildFailures: string[] = [];
    if (settings.policy.matchingEnabled && Date.now() - started < 80_000) {
      const profileIds = await recommendations.listProfilesNeedingRebuild(embedder.model, 4);
      for (const profileId of profileIds) {
        if (Date.now() - started >= 80_000) break;
        try {
          await rebuildRecommendationProfile({
            store: recommendations,
            listings,
            wanted,
            embeddings,
            profileId,
            model: embedder.model,
            dimension: embedder.dimension,
            now: Date.now(),
          });
          rebuilt.push(profileId);
        } catch (error) {
          // 单个 profile 失败只计数并继续下一个，不中断本轮 rebuild
          const reason = cronErrorReason(error);
          rebuildFailures.push(reason);
          emitMetric(METRIC_NAMES.PROFILE_REBUILD_FAILURE_TOTAL, 1, {
            service: "cron",
            reason,
          });
        }
      }
    }
    const depthResult = await execSql(SQL_COUNT_OUTBOX_DEPTH);
    const deadLetterResult = await execSql(SQL_COUNT_OUTBOX_DEAD_LETTER);
    const oldest = await execSql(SQL_OUTBOX_OLDEST_AGE_SECONDS);
    const outbox = extractOutboxMetrics(depthResult, deadLetterResult);
    const oldestAge = oldestOutboxAge(oldest);
    logJson("info", "cron", {
      service: "cron",
      action: "reclaim_expired_locks",
    });
    emitMetric(METRIC_NAMES.FN_LATENCY_MS, Date.now() - started, {
      service: "cron",
      action: "reclaim_expired_locks",
      status: "ok",
    });
    emitMetric(METRIC_NAMES.OUTBOX_DEPTH, outbox.depth, {
      service: "cron",
      action: "outbox_gauge",
    });
    emitMetric(METRIC_NAMES.OUTBOX_DEAD_LETTER_TOTAL, outbox.deadLetter, {
      service: "cron",
      action: "outbox_gauge",
    });
    emitMetric(METRIC_NAMES.OUTBOX_OLDEST_AGE_SECONDS, oldestAge, {
      service: "cron",
      action: "outbox_gauge",
    });
    return {
      ok: true,
      service: "cron",
      action: "reclaim_expired_locks",
      updated,
      outbox,
      oldestAge,
      purged,
      embedded,
      recommendationProfilesRebuilt: rebuilt.length,
      rebuildFailures: rebuildFailures.slice(0, 5),
    };
  } catch (error) {
    recordFunctionFailure("cron", "reclaim_expired_locks", error);
    emitMetric(METRIC_NAMES.FN_LATENCY_MS, Date.now() - started, {
      service: "cron",
      action: "reclaim_expired_locks",
      status: "error",
    });
    return { ok: false, error: { code: "INTERNAL", message: ERROR_MESSAGES.INTERNAL } };
  }
}
