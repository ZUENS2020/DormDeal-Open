import cloud from "wx-server-sdk";
import { randomBytes } from "node:crypto";
import { ERROR_MESSAGES } from "@dormdeal/contracts";
import { handleMiniappRequest, settingsToLimits } from "@dormdeal/domain";
import {
  emitMetric,
  feedDegradationKind,
  isServerFailureCode,
  logJson,
  METRIC_NAMES,
  readDegradedReason,
  recordFunctionFailure,
} from "@dormdeal/shared";

import { createMysqlProfileDirectory, createMysqlProfileLookup } from "../../runtime/profiles.js";
import { campusIdsEnv } from "../../runtime/env.js";
import { loadAppSettings } from "../../runtime/app-settings.js";
import { plazaEmbedder, plazaEmbeddingStore } from "../../runtime/plaza-search-stack.js";
import { createMysqlListingStore } from "../../runtime/listings.js";
import { CloudFileStorageAdapter } from "../../runtime/storage.js";
import { createMysqlSchoolPlaceStore } from "../../runtime/school-places.js";
import { createMysqlCampusIdsStore } from "../../runtime/campus-ids.js";
import { createMysqlWantedStore } from "../../runtime/wanted.js";
import { createMysqlImDealStore } from "../../runtime/im-deal.js";
import { createSubscriptionService } from "../../runtime/subscriptions.js";
import { createMysqlDealLifecycleStore } from "../../runtime/deal-lifecycle.js";
import { createMysqlOfferStore } from "../../runtime/offers.js";
import { createMysqlReportStore } from "../../runtime/reports.js";
import { createMysqlListingAppealStore } from "../../runtime/listing-appeals.js";
import { createMysqlRecommendationStore } from "../../runtime/recommendations.js";
import { createMysqlNotificationStore } from "../../runtime/notifications.js";
import { CloudbaseAiJobRepository } from "../../runtime/ai-jobs.js";
import { kickWorker } from "../../runtime/kick-worker.js";

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

const KICK_WORKER_ACTIONS = new Set(["listing.aiExtract.request", "listing.publish"]);

type FnContext = {
  request_id?: string;
  requestId?: string;
};

function contextRequestId(context: FnContext | undefined): string | undefined {
  if (context?.request_id) return context.request_id;
  if (context?.requestId) return context.requestId;
  return undefined;
}

const profiles = createMysqlProfileLookup();
const profileDirectory = createMysqlProfileDirectory();
const listings = createMysqlListingStore();
const storage = new CloudFileStorageAdapter();
const catalog = createMysqlSchoolPlaceStore();
const embeddings = plazaEmbeddingStore();
const wanted = createMysqlWantedStore();
const im = createMysqlImDealStore();
const offers = createMysqlOfferStore();
const reports = createMysqlReportStore();
const listingAppeals = createMysqlListingAppealStore();
const recommendations = createMysqlRecommendationStore();
const notifications = createMysqlNotificationStore();
const campusEnv = campusIdsEnv();
const campusIds =
  campusEnv.h5PublicUrl.startsWith("https://") && campusEnv.stateSecret.length >= 32
    ? {
        h5PublicUrl: campusEnv.h5PublicUrl,
        stateSecret: campusEnv.stateSecret,
        store: createMysqlCampusIdsStore(),
      }
    : undefined;

export async function main(event: unknown, context?: FnContext): Promise<unknown> {
  const wx = cloud.getWXContext();
  const started = Date.now();
  const action =
    event && typeof event === "object" && "action" in event && typeof event.action === "string"
      ? event.action
      : undefined;

  try {
    const settings = await loadAppSettings();
    const limits = settingsToLimits(settings);
    const result = await handleMiniappRequest(event, {
      now: () => Date.now(),
      hmacSecret: process.env.OPENID_HMAC_SECRET,
      hmacKeyVersion: process.env.OPENID_HMAC_KEY_VERSION,
      previousHmacSecret: process.env.OPENID_HMAC_PREVIOUS_SECRET,
      previousHmacKeyVersion: process.env.OPENID_HMAC_PREVIOUS_KEY_VERSION,
      identity: { openid: wx.OPENID, appid: wx.APPID },
      profiles,
      profileDirectory,
      listings,
      storage,
      catalog,
      embeddings,
      embedder: plazaEmbedder(settings),
      wanted,
      offers,
      deals: createMysqlDealLifecycleStore(),
      recommendations,
      notifications,
      subscriptions: createSubscriptionService(),
      im,
      reports,
      nextReportId: () => `rpt_${randomBytes(10).toString("hex")}`,
      listingAppeals,
      nextAppealId: () => `apl_${randomBytes(10).toString("hex")}`,
      imCredentials: {
        enabled: settings.policy.imEnabled,
        sdkAppId: process.env.IM_SDK_APP_ID,
        secretKey: process.env.IM_SECRET_KEY,
      },
      campusIds,
      enforceCampus: settings.policy.enforceCampus,
      limits,
      aiJobs: new CloudbaseAiJobRepository(),
      nextAiJobId: () => `aijob_${randomBytes(10).toString("hex")}`,
      aiExtractEnabled: settings.ai.extractEnabled,
      contextRequestId: contextRequestId(context),
    });

    logJson(result.ok ? "info" : "warn", "miniapp-api", {
      service: "miniapp-api",
      action,
      requestId: result.meta.requestId,
      errorCode: result.ok ? undefined : result.error.code,
      latencyMs: Date.now() - started,
    });
    if (result.ok) {
      const degradedReason = readDegradedReason(result.data);
      if (degradedReason) {
        emitMetric(METRIC_NAMES.FEED_DEGRADED_TOTAL, 1, {
          service: "miniapp-api",
          action,
          reason: degradedReason,
          kind: feedDegradationKind(degradedReason),
        });
      }
    }
    if (result.ok && action && KICK_WORKER_ACTIONS.has(action)) {
      kickWorker(action);
    }
    const latencyMs = Date.now() - started;
    emitMetric(METRIC_NAMES.FN_LATENCY_MS, latencyMs, {
      service: "miniapp-api",
      action,
      status: result.ok || !isServerFailureCode(result.error.code) ? "ok" : "error",
    });
    if (!result.ok && isServerFailureCode(result.error.code)) {
      emitMetric(METRIC_NAMES.FN_ERROR_TOTAL, 1, {
        service: "miniapp-api",
        action,
        errorCode: result.error.code,
      });
    }
    if (
      !result.ok &&
      (result.error.code === "UNAUTHENTICATED" || result.error.code === "FORBIDDEN")
    ) {
      emitMetric(METRIC_NAMES.SECURITY_EVENT_TOTAL, 1, {
        service: "miniapp-api",
        action,
        errorCode: result.error.code,
        severity: "medium",
      });
    }

    return result;
  } catch (error) {
    recordFunctionFailure("miniapp-api", action ?? "unknown", error);
    emitMetric(METRIC_NAMES.FN_LATENCY_MS, Date.now() - started, {
      service: "miniapp-api",
      action,
      status: "error",
    });
    return {
      ok: false,
      error: { code: "INTERNAL", message: ERROR_MESSAGES.INTERNAL },
      meta: { requestId: contextRequestId(context) || `req_${Date.now().toString(36)}` },
    };
  }
}
