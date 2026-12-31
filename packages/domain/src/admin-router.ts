import {
  ERROR_MESSAGES,
  PILOT_SCHOOL_CATALOG,
  cloneSchoolCatalog,
  type ErrorCode,
} from "@dormdeal/contracts";

import {
  canAccessSchool,
  extractBearerToken,
  isAdminRole,
  type AccessTokenVerifier,
  type AdminAccountRecord,
} from "./rbac.js";
import {
  catalogValidationError,
  parseReplacePlaces,
  type SchoolPlaceStore,
} from "./school-places.js";
import { parseCategoryWrites, parseSettingsWrite } from "./app-settings.js";
import {
  canManageUsers,
  canPatchFlags,
  canRetryJobs,
  canReviewContent,
  parseAdminListQuery,
  parseContentDecision,
  parseFlagPatch,
  parseIdentityDecision,
  parseReason,
  parseReportDecision,
  parseUserStatus,
  type AdminOps,
  type AdminWriteResult,
} from "./admin-ops.js";

export type AdminHttpEvent = {
  httpMethod?: string;
  method?: string;
  path?: string;
  pathName?: string;
  headers?: Record<string, string | undefined>;
  requestId?: string;
  body?: string | Record<string, unknown>;
  queryStringParameters?: Record<string, string | undefined>;
};

export type AdminHttpResult = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

export type AdminAccountLookup = {
  findByAuthUid: (authUid: string) => Promise<AdminAccountRecord | null>;
};

export type AdminRouterDeps = {
  accounts?: AdminAccountLookup;
  tokens?: AccessTokenVerifier;
  catalog?: SchoolPlaceStore;
  ops?: AdminOps;
  campusNames?: {
    load: (profileId: string) => Promise<{ ciphertext: string; schoolId: string } | null>;
    decrypt: (ciphertext: string) => string;
    audit: (input: {
      actorId: string;
      profileId: string;
      reason: string;
      requestId: string;
    }) => Promise<void>;
  };
};

function header(event: AdminHttpEvent, name: string): string {
  const headers = event.headers ?? {};
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return found?.[1] ?? "";
}

function requestPath(event: AdminHttpEvent): string {
  const raw = event.path ?? event.pathName ?? "/";
  const q = raw.indexOf("?");
  return q >= 0 ? raw.slice(0, q) : raw;
}

function requestSearch(event: AdminHttpEvent): URLSearchParams {
  const raw = event.path ?? event.pathName ?? "";
  const q = raw.indexOf("?");
  const params = new URLSearchParams(q >= 0 ? raw.slice(q + 1) : "");
  const extra = event.queryStringParameters;
  if (extra) {
    for (const [key, value] of Object.entries(extra)) {
      if (typeof value === "string" && value && !params.has(key)) params.set(key, value);
    }
  }
  return params;
}

function json(
  statusCode: number,
  body: {
    ok: boolean;
    error?: { code: ErrorCode; message: string; details?: unknown };
    meta?: { requestId: string };
  } & Record<string, unknown>,
): AdminHttpResult {
  return {
    statusCode,
    headers: { "Content-Type": "application/json; charset=utf-8" },
    body: JSON.stringify(body),
  };
}

function unauthenticated(requestId: string): AdminHttpResult {
  return json(401, {
    ok: false,
    error: { code: "UNAUTHENTICATED", message: ERROR_MESSAGES.UNAUTHENTICATED },
    meta: { requestId },
  });
}

function internal(requestId: string): AdminHttpResult {
  return json(500, {
    ok: false,
    error: { code: "INTERNAL", message: ERROR_MESSAGES.INTERNAL },
    meta: { requestId },
  });
}

function forbidden(requestId: string): AdminHttpResult {
  return json(403, {
    ok: false,
    error: { code: "FORBIDDEN", message: ERROR_MESSAGES.FORBIDDEN },
    meta: { requestId },
  });
}

function invalid(requestId: string, details?: unknown): AdminHttpResult {
  return json(400, {
    ok: false,
    error: { code: "INVALID_INPUT", message: ERROR_MESSAGES.INVALID_INPUT, details },
    meta: { requestId },
  });
}

function notFound(requestId: string): AdminHttpResult {
  return json(404, {
    ok: false,
    error: { code: "RESOURCE_NOT_FOUND", message: ERROR_MESSAGES.RESOURCE_NOT_FOUND },
    meta: { requestId },
  });
}

function notImplemented(requestId: string): AdminHttpResult {
  return json(501, {
    ok: false,
    error: { code: "NOT_IMPLEMENTED", message: ERROR_MESSAGES.NOT_IMPLEMENTED },
    meta: { requestId },
  });
}

function writeHttp(requestId: string, result: AdminWriteResult): AdminHttpResult {
  if (result.ok) return json(200, { ok: true, meta: { requestId } });
  if (result.code === "RESOURCE_NOT_FOUND") return notFound(requestId);
  if (result.code === "FORBIDDEN") return forbidden(requestId);
  if (result.code === "INVALID_STATE" || result.code === "CONFLICT") {
    return json(409, {
      ok: false,
      error: { code: result.code, message: ERROR_MESSAGES[result.code] },
      meta: { requestId },
    });
  }
  return internal(requestId);
}

function parseBody(event: AdminHttpEvent): unknown {
  const raw = event.body;
  if (raw == null || raw === "") return {};
  if (typeof raw === "object") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function canWriteCatalog(account: AdminAccountRecord): boolean {
  return account.role === "school_admin" || account.role === "platform_admin";
}

function scopedSchool(
  account: AdminAccountRecord,
  requested?: string,
): string | null | "forbidden" {
  if (requested && !canAccessSchool(account, requested)) return "forbidden";
  if (account.role === "platform_admin") return requested || null;
  return account.schoolId;
}

function writeContext(
  account: AdminAccountRecord,
  reason: string,
  requestId: string,
  schoolId: string | null,
) {
  return {
    actorId: account.authUid,
    role: account.role,
    schoolId,
    requestId,
    reason,
  };
}

async function schoolCatalog(deps: AdminRouterDeps, schoolId: string) {
  if (!deps.catalog) {
    return schoolId === PILOT_SCHOOL_CATALOG.schoolId
      ? cloneSchoolCatalog(PILOT_SCHOOL_CATALOG)
      : null;
  }
  return deps.catalog.getCatalog(schoolId);
}

export async function handleAdminRequest(
  event: AdminHttpEvent,
  deps: AdminRouterDeps,
): Promise<{ result: AdminHttpResult; action: string }> {
  const method = (event.httpMethod ?? event.method ?? "GET").toUpperCase();
  const path = requestPath(event);
  const search = requestSearch(event);
  const requestId = header(event, "x-request-id") || event.requestId || "";
  const action = `${method} ${path}`;

  if (path === "/health" || path.endsWith("/health")) {
    return {
      action,
      result: json(200, { ok: true, service: "admin-api" }),
    };
  }

  const accessToken = extractBearerToken(header(event, "authorization"));
  if (!accessToken) {
    return { action, result: unauthenticated(requestId) };
  }

  if (!deps.tokens) {
    return { action, result: internal(requestId) };
  }

  const verified = await deps.tokens.verifyAccessToken(accessToken);
  if (verified.kind === "unavailable") {
    return { action, result: internal(requestId) };
  }
  if (verified.kind === "invalid") {
    return { action, result: unauthenticated(requestId) };
  }

  if (!deps.accounts) {
    return { action, result: internal(requestId) };
  }

  const account = await deps.accounts.findByAuthUid(verified.uid);
  if (!account || !isAdminRole(account.role)) {
    return { action, result: unauthenticated(requestId) };
  }
  if (account.status !== "active") {
    return { action, result: forbidden(requestId) };
  }

  if (method === "GET" && (path === "/v1/me" || path.endsWith("/v1/me"))) {
    return {
      action,
      result: json(200, {
        ok: true,
        account: {
          authUid: account.authUid,
          role: account.role,
          schoolId: account.schoolId,
        },
        meta: { requestId },
      }),
    };
  }

  const catalogMatch = /^\/v1\/schools\/([^/]+)\/catalog$/.exec(path);
  if (catalogMatch && method === "GET") {
    const schoolId = decodeURIComponent(catalogMatch[1] ?? "");
    if (!canAccessSchool(account, schoolId)) return { action, result: forbidden(requestId) };
    const catalog = await schoolCatalog(deps, schoolId);
    if (!catalog) {
      return { action, result: notFound(requestId) };
    }
    return { action, result: json(200, { ok: true, catalog, meta: { requestId } }) };
  }

  const placesMatch = /^\/v1\/schools\/([^/]+)\/places$/.exec(path);
  if (placesMatch && method === "PUT") {
    if (!canWriteCatalog(account)) return { action, result: forbidden(requestId) };
    const schoolId = decodeURIComponent(placesMatch[1] ?? "");
    if (!canAccessSchool(account, schoolId)) return { action, result: forbidden(requestId) };
    if (!deps.catalog) return { action, result: internal(requestId) };
    const body = parseBody(event);
    if (body == null) return { action, result: invalid(requestId, { reason: "json" }) };
    const places = parseReplacePlaces(body);
    if (!places) return { action, result: invalid(requestId, { field: "places" }) };
    const current = await deps.catalog.getCatalog(schoolId);
    if (!current) {
      return { action, result: notFound(requestId) };
    }
    const error = catalogValidationError(places, current);
    if (error) return { action, result: invalid(requestId, { reason: error }) };
    const catalog = await deps.catalog.replacePlaces(schoolId, places);
    return { action, result: json(200, { ok: true, catalog, meta: { requestId } }) };
  }

  const nameMatch = /^\/v1\/users\/([^/]+)\/campus-name$/.exec(path);
  if (nameMatch && method === "POST") {
    if (account.role === "reviewer") return { action, result: forbidden(requestId) };
    const profileId = decodeURIComponent(nameMatch[1] ?? "");
    if (!deps.campusNames) return { action, result: internal(requestId) };
    const body = parseBody(event);
    const reason = parseReason(body);
    if (!reason) return { action, result: invalid(requestId, { field: "reason" }) };
    const loaded = await deps.campusNames.load(profileId);
    if (!loaded) {
      return { action, result: notFound(requestId) };
    }
    if (!canAccessSchool(account, loaded.schoolId)) return { action, result: forbidden(requestId) };
    const legalName = deps.campusNames.decrypt(loaded.ciphertext);
    await deps.campusNames.audit({ actorId: account.authUid, profileId, reason, requestId });
    return { action, result: json(200, { ok: true, legalName, meta: { requestId } }) };
  }

  if (!deps.ops) {
    return { action, result: notImplemented(requestId) };
  }

  const ops = deps.ops;

  if (method === "GET" && path === "/v1/dashboard") {
    const school = scopedSchool(account, search.get("schoolId") || undefined);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const data = await ops.dashboard(school);
    return { action, result: json(200, { ok: true, ...data, meta: { requestId } }) };
  }

  if (method === "GET" && (path === "/v1/moderation/content" || path === "/v1/listings")) {
    const query = parseAdminListQuery(
      search,
      path === "/v1/listings" ? "/v1/listings" : "/v1/moderation/content",
    );
    if (path === "/v1/listings" && !query.filters.status) query.filters.status = "all";
    const school = scopedSchool(account, query.filters.schoolId);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const page = await ops.listContent(query, school);
    return { action, result: json(200, { ok: true, ...page, meta: { requestId } }) };
  }

  const contentDetail = /^\/v1\/moderation\/content\/([^/]+)$/.exec(path);
  if (contentDetail && method === "GET") {
    if (!canReviewContent(account.role)) return { action, result: forbidden(requestId) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const detail = await ops.getContentDetail(decodeURIComponent(contentDetail[1] ?? ""), school);
    if (!detail) return { action, result: notFound(requestId) };
    return { action, result: json(200, { ok: true, data: detail, meta: { requestId } }) };
  }

  const contentDecision = /^\/v1\/moderation\/content\/([^/]+)\/decision$/.exec(path);
  if (contentDecision && method === "POST") {
    if (!canReviewContent(account.role)) return { action, result: forbidden(requestId) };
    const body = parseBody(event);
    const reason = parseReason(body);
    const decision = parseContentDecision(body);
    if (!reason) return { action, result: invalid(requestId, { field: "reason" }) };
    if (!decision) return { action, result: invalid(requestId, { field: "decision" }) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const result = await ops.decideContent(
      decodeURIComponent(contentDecision[1] ?? ""),
      decision,
      writeContext(account, reason, requestId, school),
    );
    return { action, result: writeHttp(requestId, result) };
  }

  if (method === "GET" && path === "/v1/moderation/identities") {
    const query = parseAdminListQuery(search, "/v1/moderation/identities");
    const school = scopedSchool(account, query.filters.schoolId);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const page = await ops.listIdentities(query, school);
    return { action, result: json(200, { ok: true, ...page, meta: { requestId } }) };
  }

  const identityDecision = /^\/v1\/moderation\/identities\/([^/]+)\/decision$/.exec(path);
  if (identityDecision && method === "POST") {
    if (!canReviewContent(account.role)) return { action, result: forbidden(requestId) };
    const body = parseBody(event);
    const reason = parseReason(body);
    const decision = parseIdentityDecision(body);
    if (!reason) return { action, result: invalid(requestId, { field: "reason" }) };
    if (!decision) return { action, result: invalid(requestId, { field: "decision" }) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const result = await ops.decideIdentity(
      decodeURIComponent(identityDecision[1] ?? ""),
      decision,
      writeContext(account, reason, requestId, school),
    );
    return { action, result: writeHttp(requestId, result) };
  }

  if (method === "GET" && path === "/v1/reports") {
    const query = parseAdminListQuery(search, "/v1/reports");
    const school = scopedSchool(account, query.filters.schoolId);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const page = await ops.listReports(query, school);
    return { action, result: json(200, { ok: true, ...page, meta: { requestId } }) };
  }

  const reportDecision = /^\/v1\/reports\/([^/]+)\/decision$/.exec(path);
  if (reportDecision && method === "POST") {
    if (!canReviewContent(account.role)) return { action, result: forbidden(requestId) };
    const body = parseBody(event);
    const reason = parseReason(body);
    const decision = parseReportDecision(body);
    if (!reason) return { action, result: invalid(requestId, { field: "reason" }) };
    if (!decision) return { action, result: invalid(requestId, { field: "decision" }) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const result = await ops.decideReport(
      decodeURIComponent(reportDecision[1] ?? ""),
      decision,
      writeContext(account, reason, requestId, school),
    );
    return { action, result: writeHttp(requestId, result) };
  }

  if (method === "GET" && path === "/v1/users") {
    const query = parseAdminListQuery(search, "/v1/users");
    const school = scopedSchool(account, query.filters.schoolId);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const page = await ops.listUsers(query, school);
    return { action, result: json(200, { ok: true, ...page, meta: { requestId } }) };
  }

  const userDetail = /^\/v1\/users\/([^/]+)$/.exec(path);
  if (userDetail && method === "GET") {
    if (!canManageUsers(account.role) && !canReviewContent(account.role)) {
      return { action, result: forbidden(requestId) };
    }
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const dossier = await ops.getUser(decodeURIComponent(userDetail[1] ?? ""), school);
    if (!dossier) return { action, result: notFound(requestId) };
    return { action, result: json(200, { ok: true, data: dossier, meta: { requestId } }) };
  }

  if (method === "GET" && path === "/v1/chats") {
    if (!canReviewContent(account.role)) return { action, result: forbidden(requestId) };
    const query = parseAdminListQuery(search, "/v1/chats");
    const school = scopedSchool(account, query.filters.schoolId);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const page = await ops.listChats(query, school);
    return { action, result: json(200, { ok: true, ...page, meta: { requestId } }) };
  }

  const chatMessages = /^\/v1\/chats\/([^/]+)\/messages$/.exec(path);
  if (chatMessages && method === "GET") {
    if (!canReviewContent(account.role)) return { action, result: forbidden(requestId) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const data = await ops.getChatMessages(decodeURIComponent(chatMessages[1] ?? ""), school);
    if (!data) return { action, result: notFound(requestId) };
    return {
      action,
      result: json(200, { ok: true, thread: data.thread, items: data.items, meta: { requestId } }),
    };
  }

  const userStatus = /^\/v1\/users\/([^/]+)\/status$/.exec(path);
  if (userStatus && method === "POST") {
    if (!canManageUsers(account.role)) return { action, result: forbidden(requestId) };
    const body = parseBody(event);
    const reason = parseReason(body);
    const status = parseUserStatus(body);
    if (!reason) return { action, result: invalid(requestId, { field: "reason" }) };
    if (!status) return { action, result: invalid(requestId, { field: "status" }) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const result = await ops.setUserStatus(
      decodeURIComponent(userStatus[1] ?? ""),
      status,
      writeContext(account, reason, requestId, school),
    );
    return { action, result: writeHttp(requestId, result) };
  }

  if (path === "/v1/deal-cases" && method === "GET") {
    if (
      !["moderator", "school_admin", "platform_admin"].includes(account.role) ||
      (account.role !== "platform_admin" && !account.schoolId)
    )
      return { action, result: forbidden(requestId) };
    if (!ops.listDealCases) return { action, result: notImplemented(requestId) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    return {
      action,
      result: json(200, { ok: true, ...(await ops.listDealCases(school)), meta: { requestId } }),
    };
  }
  const dealCase = /^\/v1\/deal-cases\/([^/]+)\/resolve$/.exec(path);
  if (dealCase && method === "POST") {
    if (
      !["moderator", "school_admin", "platform_admin"].includes(account.role) ||
      (account.role !== "platform_admin" && !account.schoolId)
    )
      return { action, result: forbidden(requestId) };
    if (!ops.resolveDealCase) return { action, result: notImplemented(requestId) };
    const body = parseBody(event) as Record<string, unknown> | null;
    const reason = parseReason(body);
    const decision = body?.decision;
    const version = body?.expectedVersion;
    if (
      !reason ||
      (decision !== "cancel" && decision !== "complete") ||
      typeof version !== "number" ||
      !Number.isInteger(version) ||
      version < 1
    )
      return { action, result: invalid(requestId) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    return {
      action,
      result: writeHttp(
        requestId,
        await ops.resolveDealCase(
          decodeURIComponent(dealCase[1] ?? ""),
          decision,
          version,
          writeContext(account, reason, requestId, school),
        ),
      ),
    };
  }
  if (method === "GET" && path === "/v1/jobs") {
    const query = parseAdminListQuery(search, "/v1/jobs");
    const page = await ops.listJobs(query);
    return { action, result: json(200, { ok: true, ...page, meta: { requestId } }) };
  }

  const jobRetry = /^\/v1\/jobs\/([^/]+)\/retry$/.exec(path);
  if (jobRetry && method === "POST") {
    if (!canRetryJobs(account.role)) return { action, result: forbidden(requestId) };
    const body = parseBody(event);
    const reason = parseReason(body);
    if (!reason) return { action, result: invalid(requestId, { field: "reason" }) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const result = await ops.retryJob(
      decodeURIComponent(jobRetry[1] ?? ""),
      writeContext(account, reason, requestId, school),
    );
    return { action, result: writeHttp(requestId, result) };
  }

  if (method === "GET" && path === "/v1/audit-logs") {
    const query = parseAdminListQuery(search, "/v1/audit-logs");
    const page = await ops.listAuditLogs(query);
    return { action, result: json(200, { ok: true, ...page, meta: { requestId } }) };
  }

  if (method === "GET" && path === "/v1/schools") {
    const query = parseAdminListQuery(search, "/v1/schools");
    const page = await ops.listSchools(query);
    return { action, result: json(200, { ok: true, ...page, meta: { requestId } }) };
  }

  if (method === "GET" && path === "/v1/settings") {
    const data = await ops.getSettings();
    return { action, result: json(200, { ok: true, ...data, meta: { requestId } }) };
  }

  if (method === "PUT" && path === "/v1/settings") {
    if (!canPatchFlags(account.role)) return { action, result: forbidden(requestId) };
    const body = parseBody(event);
    const reason = parseReason(body);
    const settings = parseSettingsWrite(body);
    if (!reason) return { action, result: invalid(requestId, { field: "reason" }) };
    if (!settings) return { action, result: invalid(requestId, { field: "settings" }) };
    const school = scopedSchool(account);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const ctx = writeContext(account, reason, requestId, school);
    const saved = await ops.saveSettings(settings, ctx);
    if (!saved.ok) return { action, result: writeHttp(requestId, saved) };
    const categories = parseCategoryWrites(body);
    if (categories) {
      const cats = await ops.saveCategories(categories, ctx);
      if (!cats.ok) return { action, result: writeHttp(requestId, cats) };
    }
    const data = await ops.getSettings();
    return { action, result: json(200, { ok: true, ...data, meta: { requestId } }) };
  }

  const flagMatch = /^\/v1\/feature-flags\/([^/]+)$/.exec(path);
  if (flagMatch && method === "PATCH") {
    if (!canPatchFlags(account.role)) return { action, result: forbidden(requestId) };
    const body = parseBody(event);
    const reason = parseReason(body);
    const patch = parseFlagPatch(body);
    if (!reason) return { action, result: invalid(requestId, { field: "reason" }) };
    if (!patch) return { action, result: invalid(requestId, { field: "enabled" }) };
    const school = scopedSchool(account, patch.schoolId || undefined);
    if (school === "forbidden") return { action, result: forbidden(requestId) };
    const result = await ops.patchFlag(
      decodeURIComponent(flagMatch[1] ?? ""),
      {
        enabled: patch.enabled,
        schoolId: account.role === "platform_admin" ? patch.schoolId : school,
      },
      writeContext(account, reason, requestId, school),
    );
    return { action, result: writeHttp(requestId, result) };
  }

  return { action, result: notImplemented(requestId) };
}
