import { ERROR_MESSAGES } from "@dormdeal/contracts";
import { handleAdminRequest } from "@dormdeal/domain";
import { emitMetric, logJson, METRIC_NAMES, recordFunctionFailure, decryptUtf8Aes256Gcm, parseAes256GcmKey } from "@dormdeal/shared";
import cloud from "wx-server-sdk";

import { verifyCloudBaseAccessToken } from "../../runtime/auth.js";
import { createMysqlAdminLookup } from "../../runtime/profiles.js";
import { createMysqlSchoolPlaceStore } from "../../runtime/school-places.js";
import { createMysqlAdminOps } from "../../runtime/admin-ops.js";
import { pullImHistory } from "../../runtime/im-admin.js";
import { CloudFileStorageAdapter } from "../../runtime/storage.js";
import { insertCampusNameAudit, loadApprovedNameCiphertext } from "../../runtime/campus-ids.js";
import { campusIdsEnv } from "../../runtime/env.js";

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });

type HttpEvent = {
  httpMethod?: string;
  method?: string;
  path?: string;
  pathName?: string;
  headers?: Record<string, string | undefined>;
  requestId?: string;
  body?: string | Record<string, unknown>;
  queryStringParameters?: Record<string, string | undefined>;
};

const accounts = createMysqlAdminLookup();
const catalog = createMysqlSchoolPlaceStore();
const ops = createMysqlAdminOps({ storage: new CloudFileStorageAdapter(), pullImHistory });

export async function main(event: HttpEvent = {}): Promise<unknown> {
  const started = Date.now();
  try {
    const { action, result } = await handleAdminRequest(event, {
        accounts,
        tokens: { verifyAccessToken: verifyCloudBaseAccessToken },
        catalog,
        ops,
        campusNames: {
          load: loadApprovedNameCiphertext,
          decrypt: (ciphertext) => decryptUtf8Aes256Gcm(parseAes256GcmKey(campusIdsEnv().legalNameKey), ciphertext),
          audit: insertCampusNameAudit,
        },
      });
    logJson(result.statusCode >= 500 ? "error" : "info", "admin-api", {
      service: "admin-api",
      action,
      requestId: event.requestId || event.headers?.["x-request-id"],
    });
    if (result.statusCode === 401 || result.statusCode === 403) {
      emitMetric(METRIC_NAMES.SECURITY_EVENT_TOTAL, 1, {
        service: "admin-api",
        action,
        errorCode: result.statusCode === 401 ? "UNAUTHENTICATED" : "FORBIDDEN",
        severity: "medium",
      });
    }
    emitMetric(METRIC_NAMES.FN_LATENCY_MS, Date.now() - started, {
      service: "admin-api",
      action,
      status: result.statusCode >= 500 ? "error" : "ok",
    });
    return result;
  } catch (error) {
    recordFunctionFailure("admin-api", "unknown", error);
    emitMetric(METRIC_NAMES.FN_LATENCY_MS, Date.now() - started, {
      service: "admin-api",
      action: "unknown",
      status: "error",
    });
    return {
      statusCode: 500,
      headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({
        ok: false,
        error: { code: "INTERNAL", message: ERROR_MESSAGES.INTERNAL },
      }),
    };
  }
}
