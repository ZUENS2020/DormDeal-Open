import { listDealCases, resolveDealCase } from "./deal-cases.js";
import { newId } from "@dormdeal/shared";
import type {
  AdminListQuery,
  AdminOps,
  AdminPage,
  AdminWriteContext,
  AdminWriteResult,
  AuditItem,
  ChatMessageAdminItem,
  ChatThreadItem,
  ContentDecision,
  ContentDetail,
  ContentItem,
  FlagItem,
  IdentityItem,
  JobItem,
  ModerationHistoryItem,
  ReportItem,
  SchoolItem,
  UserDossier,
  UserItem,
} from "@dormdeal/domain";
import { campusStatusFromRow } from "./profiles.js";
import {
  capabilityStatus,
  loadAppSettings,
  loadCategories,
  saveAppSettings,
  saveCategories,
} from "./app-settings.js";
import { createMysqlListingStore } from "./listings.js";
import { createMysqlWantedStore } from "./wanted.js";
import { execSql } from "./mysql.js";
import { asMoneyText, asText, sqlField, sqlRows } from "./sql-result.js";
import { mergeAdminMessages } from "./im-admin.js";
import type { ListingSnapshot, StorageAdapter, WantedSnapshot } from "@dormdeal/domain";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

const NOT_DELETED = "IFNULL(deleted_at, '1000-01-01 00:00:00') = '1000-01-01 00:00:00'";

function asInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return fallback;
}

function asDateText(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const text = asText(value);
  return text || new Date(0).toISOString();
}

function asNullable(value: unknown): string | null {
  const text = asText(value);
  return text ? text : null;
}

function datetime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 23).replace("T", " ");
}

function countOf(value: unknown): number {
  const row = sqlRows(value)[0] ?? {};
  return asInt(sqlField(row, "n")) || asInt(sqlField(row, "COUNT(*)"));
}

function schoolSql(column: string, schoolId: string | null, params: unknown[]): string {
  if (!schoolId) return "";
  params.push(schoolId);
  return ` AND ${column} = ?`;
}

function cursorSql(column: string, query: AdminListQuery, params: unknown[]): string {
  if (!query.cursor) return "";
  const decoded = query.cursor.includes("|") ? query.cursor.split("|") : [];
  const createdAt = decoded.slice(0, -1).join("|");
  const id = decoded[decoded.length - 1] ?? "";
  if (!createdAt || !id) return "";
  params.push(createdAt, createdAt, id);
  return ` AND (${column} < ? OR (${column} = ? AND id < ?))`;
}

function searchSql(column: string, query: AdminListQuery, params: unknown[]): string {
  const raw = query.filters.q?.replace(/[%_]/g, "").slice(0, 40);
  if (!raw) return "";
  params.push(`%${raw}%`, `%${raw}%`);
  return ` AND (${column} LIKE ? OR id LIKE ?)`;
}

function nextPage<T extends { id: string; createdAt: string }>(
  rows: T[],
  limit: number,
): AdminPage<T> {
  const extra = rows.length > limit;
  const items = extra ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  return {
    items,
    nextCursor: extra && last ? `${last.createdAt}|${last.id}` : null,
  };
}

async function insertAudit(
  runSql: SqlExecutor,
  ctx: AdminWriteContext,
  action: string,
  targetType: string,
  targetId: string,
): Promise<void> {
  await runSql(
    "INSERT INTO audit_logs (id, actor_type, actor_id, action, target_type, target_id, before_json, after_json, request_id, _openid) VALUES (?, 'admin', ?, ?, ?, ?, JSON_OBJECT('reason', ?), JSON_OBJECT(), ?, '')",
    [newId("aud_"), ctx.actorId, action, targetType, targetId, ctx.reason, ctx.requestId],
  );
}

function mapChatThread(row: Record<string, unknown>): ChatThreadItem {
  const wantedId = asNullable(sqlField(row, "wanted_id"));
  const listingId = asNullable(sqlField(row, "listing_id"));
  const subjectStatus = asText(sqlField(row, "subject_status"));
  return {
    id: asText(sqlField(row, "id")),
    kind: wantedId ? "wanted" : "listing",
    listingId,
    wantedId,
    title: asText(sqlField(row, "title")) || (wantedId ? "求购" : "闲置"),
    subjectStatus,
    buyerId: asText(sqlField(row, "buyer_id")),
    sellerId: asText(sqlField(row, "seller_id")),
    schoolId: asNullable(sqlField(row, "school_id")),
    locked: subjectStatus === "reserved" && Boolean(asText(sqlField(row, "deal_id"))),
    createdAt: asDateText(sqlField(row, "updated_at")),
  };
}

function guardSchool(
  resourceSchool: string | null,
  ctx: AdminWriteContext,
): AdminWriteResult | null {
  if (ctx.schoolId && resourceSchool && resourceSchool !== ctx.schoolId) {
    return { ok: false, code: "FORBIDDEN" };
  }
  return null;
}

async function copyListingPublic(storage: StorageAdapter | undefined, snapshot: ListingSnapshot) {
  if (!storage) return snapshot.media;
  const publicMedia = [];
  for (const item of snapshot.media) {
    if (item.objectPath.startsWith("listing-public/")) {
      publicMedia.push({
        ...item,
        bucketId: "listing-public",
        moderationStatus: "passed" as const,
      });
      continue;
    }
    const toPath = `listing-public/${snapshot.schoolId}/${snapshot.listingId}/${item.mediaId}.jpg`;
    await storage.copy(item.objectPath, toPath);
    publicMedia.push({
      ...item,
      bucketId: "listing-public",
      objectPath: toPath,
      moderationStatus: "passed" as const,
    });
  }
  return publicMedia;
}

export function createMysqlAdminOps(opts?: {
  runSql?: SqlExecutor;
  storage?: StorageAdapter;
  pullImHistory?: (input: {
    contextId: string;
    buyerId: string;
    sellerId: string;
  }) => Promise<ChatMessageAdminItem[]>;
}): AdminOps {
  const runSql = opts?.runSql ?? execSql;
  const listings = createMysqlListingStore(runSql);
  const wanted = createMysqlWantedStore(runSql);
  const storage = opts?.storage;
  const pullImHistory = opts?.pullImHistory;

  return {
    listDealCases: (schoolId) => listDealCases(schoolId, runSql),
    resolveDealCase: (id, decision, version, ctx) =>
      resolveDealCase(id, decision, version, ctx, runSql),
    async dashboard(schoolId) {
      const listingParams: unknown[] = [];
      const listingSchool = schoolSql("school_id", schoolId, listingParams);
      const wantedParams: unknown[] = [];
      const wantedSchool = schoolSql("school_id", schoolId, wantedParams);
      const identityParams: unknown[] = [];
      const identitySchool = schoolSql("cip.school_id", schoolId, identityParams);
      const reportParams: unknown[] = [];
      const reportSchool = schoolId ? " AND (l.school_id = ? OR w.school_id = ?)" : "";
      if (schoolId) reportParams.push(schoolId, schoolId);

      const [
        active,
        pending,
        wantedActive,
        reports,
        identities,
        queuedOutbox,
        deadOutbox,
        queuedAi,
        failedAi,
        blocked,
      ] = await Promise.all([
        runSql(
          `SELECT COUNT(*) AS n FROM listings WHERE status = 'active' AND ${NOT_DELETED}${listingSchool}`,
          listingParams,
        ),
        runSql(
          `SELECT COUNT(*) AS n FROM listings WHERE ${NOT_DELETED} AND (status = 'moderation_pending' OR feedback = 'manual_review')${listingSchool}`,
          listingParams,
        ),
        runSql(
          `SELECT COUNT(*) AS n FROM wanted_requests WHERE status = 'active' AND ${NOT_DELETED}${wantedSchool}`,
          wantedParams,
        ),
        runSql(
          `SELECT COUNT(*) AS n FROM reports r LEFT JOIN listings l ON r.target_type = 'listing' AND r.target_id = l.id LEFT JOIN wanted_requests w ON r.target_type = 'wanted' AND r.target_id = w.id WHERE r.status IN ('pending', 'reviewing')${reportSchool}`,
          reportParams,
        ),
        runSql(
          `SELECT COUNT(*) AS n FROM campus_verifications cv JOIN campus_identity_providers cip ON cip.id = cv.provider_id WHERE cv.status = 'pending'${identitySchool}`,
          identityParams,
        ),
        runSql(
          "SELECT COUNT(*) AS n FROM outbox_events WHERE status IN ('pending', 'retry_wait', 'processing')",
        ),
        runSql("SELECT COUNT(*) AS n FROM outbox_events WHERE status = 'dead_letter'"),
        runSql("SELECT COUNT(*) AS n FROM ai_jobs WHERE status IN ('queued', 'running')"),
        runSql("SELECT COUNT(*) AS n FROM ai_jobs WHERE status = 'failed'"),
        runSql("SELECT COUNT(*) AS n FROM profiles WHERE status = 'blocked'"),
      ]);

      const flagParams: unknown[] = [];
      const flagSql = schoolId ? " WHERE school_key IN ('', ?)" : "";
      if (schoolId) flagParams.push(schoolId);
      const flagRows = sqlRows(
        await runSql(`SELECT * FROM feature_flags${flagSql} ORDER BY flag_key ASC`, flagParams),
      );
      const flags: FlagItem[] = flagRows.map((row) => ({
        key: asText(sqlField(row, "flag_key")),
        schoolId: asNullable(sqlField(row, "school_id")),
        enabled: asInt(sqlField(row, "enabled")) === 1,
        updatedBy: asText(sqlField(row, "updated_by")),
        updatedAt: asDateText(sqlField(row, "updated_at")),
      }));

      return {
        stats: {
          listingsActive: countOf(active),
          listingsPending: countOf(pending),
          wantedActive: countOf(wantedActive),
          reportsPending: countOf(reports),
          identitiesPending: countOf(identities),
          jobsQueued: countOf(queuedOutbox) + countOf(queuedAi),
          jobsDeadLetter: countOf(deadOutbox) + countOf(failedAi),
          usersBlocked: countOf(blocked),
        },
        flags,
      };
    },

    async listContent(query, schoolId) {
      const kind = query.filters.targetType;
      const status = query.filters.status || "pending";
      const ownerId = query.filters.ownerId;
      const listingParams: unknown[] = [];
      let listingWhere = `${NOT_DELETED}${schoolSql("school_id", schoolId, listingParams)}`;
      if (ownerId) {
        listingWhere += " AND seller_id = ?";
        listingParams.push(ownerId);
      }
      if (status === "pending") {
        listingWhere += " AND (status = 'moderation_pending' OR feedback = 'manual_review')";
      } else if (status !== "all") {
        listingWhere += " AND status = ?";
        listingParams.push(status);
      }
      listingWhere += searchSql("title", query, listingParams);
      listingWhere += cursorSql("created_at", query, listingParams);
      listingParams.push(query.limit + 1);

      const wantedParams: unknown[] = [];
      let wantedWhere = `${NOT_DELETED}${schoolSql("school_id", schoolId, wantedParams)}`;
      if (ownerId) {
        wantedWhere += " AND buyer_id = ?";
        wantedParams.push(ownerId);
      }
      if (status === "pending") {
        wantedWhere += " AND status = 'needs_edit'";
      } else if (status !== "all") {
        wantedWhere += " AND status = ?";
        wantedParams.push(status);
      }
      wantedWhere += searchSql("title", query, wantedParams);
      wantedWhere += cursorSql("created_at", query, wantedParams);
      wantedParams.push(query.limit + 1);

      const listingRows =
        kind === "wanted"
          ? []
          : sqlRows(
              await runSql(
                `SELECT id, title, status, feedback, price, school_id, seller_id, created_at FROM listings WHERE ${listingWhere} ORDER BY created_at DESC, id DESC LIMIT ?`,
                listingParams,
              ),
            );
      const wantedRows =
        kind === "listing"
          ? []
          : sqlRows(
              await runSql(
                `SELECT id, title, status, max_price, school_id, buyer_id, created_at FROM wanted_requests WHERE ${wantedWhere} ORDER BY created_at DESC, id DESC LIMIT ?`,
                wantedParams,
              ),
            );

      const listingIds = listingRows.map((row) => asText(sqlField(row, "id"))).filter(Boolean);
      const lastByListing = new Map<string, string>();
      if (listingIds.length) {
        const historyRows = sqlRows(
          await runSql(
            `SELECT target_id, result, created_at FROM moderation_results WHERE target_type = 'listing' AND target_id IN (${listingIds.map(() => "?").join(",")}) ORDER BY created_at DESC`,
            listingIds,
          ),
        );
        for (const row of historyRows) {
          const targetId = asText(sqlField(row, "target_id"));
          if (!lastByListing.has(targetId))
            lastByListing.set(targetId, asText(sqlField(row, "result")));
        }
      }

      const items: ContentItem[] = [
        ...listingRows.map((row) => {
          const id = asText(sqlField(row, "id"));
          return {
            id,
            kind: "listing" as const,
            title: asText(sqlField(row, "title")),
            status: asText(sqlField(row, "status")),
            feedback: asNullable(sqlField(row, "feedback")),
            price: asMoneyText(sqlField(row, "price")),
            schoolId: asText(sqlField(row, "school_id")),
            ownerId: asText(sqlField(row, "seller_id")),
            createdAt: asDateText(sqlField(row, "created_at")),
            lastModerationResult: lastByListing.get(id) ?? null,
          };
        }),
        ...wantedRows.map((row) => ({
          id: asText(sqlField(row, "id")),
          kind: "wanted" as const,
          title: asText(sqlField(row, "title")) || asText(sqlField(row, "raw_text")).slice(0, 40),
          status: asText(sqlField(row, "status")),
          feedback: null,
          price: asMoneyText(sqlField(row, "max_price")),
          schoolId: asText(sqlField(row, "school_id")),
          ownerId: asText(sqlField(row, "buyer_id")),
          createdAt: asDateText(sqlField(row, "created_at")),
          lastModerationResult: null,
        })),
      ].sort((left, right) => {
        const byTime = right.createdAt.localeCompare(left.createdAt);
        return byTime !== 0 ? byTime : right.id.localeCompare(left.id);
      });
      return nextPage(items, query.limit);
    },

    async getContentDetail(id, schoolId) {
      if (id.startsWith("wnt_")) {
        const snapshot = await wanted.get(id);
        if (!snapshot) return null;
        if (schoolId && snapshot.schoolId !== schoolId) return null;
        return {
          id: snapshot.wantedId,
          kind: "wanted" as const,
          title: snapshot.title || snapshot.rawText.slice(0, 40),
          status: snapshot.status,
          feedback: null,
          price: snapshot.maxPrice,
          schoolId: snapshot.schoolId,
          ownerId: snapshot.buyerId,
          createdAt: new Date(snapshot.createdAt).toISOString(),
          lastModerationResult: null,
          description: snapshot.rawText,
          feedbackMessage: null,
          mediaUrls: [],
          history: [],
        } satisfies ContentDetail;
      }
      const snapshot = await listings.get(id);
      if (!snapshot) return null;
      if (schoolId && snapshot.schoolId !== schoolId) return null;
      const historyRows = sqlRows(
        await runSql(
          "SELECT id, provider, result, labels, severity, confidence, message, provider_request_id, decision_json, created_at FROM moderation_results WHERE target_type = 'listing' AND target_id = ? ORDER BY created_at DESC, id DESC LIMIT 50",
          [id],
        ),
      );
      const history: ModerationHistoryItem[] = historyRows.map((row) => {
        const labelsRaw = sqlField(row, "labels");
        let labels: string[] = [];
        if (typeof labelsRaw === "string") {
          try {
            const parsed = JSON.parse(labelsRaw) as unknown;
            labels = Array.isArray(parsed)
              ? parsed.filter((item): item is string => typeof item === "string")
              : [];
          } catch {
            labels = [];
          }
        } else if (Array.isArray(labelsRaw)) {
          labels = labelsRaw.filter((item): item is string => typeof item === "string");
        }
        const decisionRaw = sqlField(row, "decision_json");
        let decisionJson: Record<string, unknown> | null = null;
        if (typeof decisionRaw === "string") {
          try {
            const parsed = JSON.parse(decisionRaw) as unknown;
            decisionJson =
              parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
          } catch {
            decisionJson = null;
          }
        } else if (decisionRaw && typeof decisionRaw === "object") {
          decisionJson = decisionRaw as Record<string, unknown>;
        }
        const confidenceRaw = sqlField(row, "confidence");
        const confidence =
          typeof confidenceRaw === "number" && Number.isFinite(confidenceRaw)
            ? confidenceRaw
            : typeof confidenceRaw === "string" && confidenceRaw
              ? Number(confidenceRaw)
              : null;
        return {
          id: asText(sqlField(row, "id")),
          provider: asText(sqlField(row, "provider")),
          result: asText(sqlField(row, "result")),
          labels,
          severity: asNullable(sqlField(row, "severity")),
          confidence: Number.isFinite(confidence) ? confidence : null,
          message: asNullable(sqlField(row, "message")),
          providerRequestId: asNullable(sqlField(row, "provider_request_id")),
          decisionJson,
          createdAt: asDateText(sqlField(row, "created_at")),
        };
      });
      const mediaUrls: string[] = [];
      if (typeof storage?.tempUrl === "function") {
        for (const item of snapshot.media.slice(0, 8)) {
          const url = await storage.tempUrl(item.objectPath);
          if (url) mediaUrls.push(url);
        }
      }
      const appealRows = sqlRows(
        await runSql(
          "SELECT id, reason, detail, created_at FROM listing_appeals WHERE listing_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1",
          [id],
        ),
      );
      const appealRow = appealRows[0];
      const pendingAppeal = appealRow
        ? {
            appealId: asText(sqlField(appealRow, "id")),
            reason: asText(sqlField(appealRow, "reason")),
            detail: asNullable(sqlField(appealRow, "detail")),
            createdAt: asDateText(sqlField(appealRow, "created_at")),
          }
        : null;
      return {
        id: snapshot.listingId,
        kind: "listing" as const,
        title: snapshot.title,
        status: snapshot.status,
        feedback: snapshot.feedback === "none" ? null : snapshot.feedback,
        price: snapshot.price,
        schoolId: snapshot.schoolId,
        ownerId: snapshot.sellerId,
        createdAt: new Date(snapshot.createdAt).toISOString(),
        lastModerationResult: history[0]?.result ?? null,
        description: snapshot.description,
        feedbackMessage: snapshot.feedbackMessage,
        mediaUrls,
        history,
        pendingAppeal,
      } satisfies ContentDetail;
    },

    async decideContent(id, decision, ctx) {
      if (id.startsWith("wnt_")) {
        return decideWanted(wanted, id, decision, ctx, runSql);
      }
      const snapshot = await listings.get(id);
      if (snapshot) return decideListing(listings, storage, snapshot, decision, ctx, runSql);
      return decideWanted(wanted, id, decision, ctx, runSql);
    },

    async listIdentities(query, schoolId) {
      const params: unknown[] = [];
      const status = query.filters.status || "pending";
      let sql =
        "SELECT cv.id, cv.profile_id, cv.provider_id, cv.status, cv.identity_type, cv.created_at, cip.school_id FROM campus_verifications cv JOIN campus_identity_providers cip ON cip.id = cv.provider_id WHERE 1=1";
      sql += schoolSql("cip.school_id", schoolId, params);
      if (status !== "all") {
        sql += " AND cv.status = ?";
        params.push(status);
      }
      sql += cursorSql("cv.created_at", query, params).replaceAll(" id <", " cv.id <");
      sql += " ORDER BY cv.created_at DESC, cv.id DESC LIMIT ?";
      params.push(query.limit + 1);
      const rows = sqlRows(await runSql(sql, params));
      const items: IdentityItem[] = rows.map((row) => ({
        id: asText(sqlField(row, "id")),
        profileId: asText(sqlField(row, "profile_id")),
        providerId: asText(sqlField(row, "provider_id")),
        schoolId: asText(sqlField(row, "school_id")),
        status: asText(sqlField(row, "status")),
        identityType: asText(sqlField(row, "identity_type")),
        createdAt: asDateText(sqlField(row, "created_at")),
      }));
      return nextPage(items, query.limit);
    },

    async decideIdentity(id, decision, ctx) {
      const rows = sqlRows(
        await runSql(
          "SELECT cv.id, cv.status, cip.school_id FROM campus_verifications cv JOIN campus_identity_providers cip ON cip.id = cv.provider_id WHERE cv.id = ? LIMIT 1",
          [id],
        ),
      );
      const row = rows[0];
      if (!row) return { ok: false, code: "RESOURCE_NOT_FOUND" };
      const blocked = guardSchool(asText(sqlField(row, "school_id")), ctx);
      if (blocked) return blocked;
      if (asText(sqlField(row, "status")) !== "pending")
        return { ok: false, code: "INVALID_STATE" };
      const now = Date.now();
      if (decision === "approve") {
        await runSql(
          "UPDATE campus_verifications SET status = 'approved', reviewed_by = ?, bound_at = ?, expires_at = ? WHERE id = ? AND status = 'pending'",
          [
            ctx.actorId.slice(0, 32),
            datetime(now),
            datetime(now + 4 * 365 * 24 * 60 * 60 * 1000),
            id,
          ],
        );
      } else {
        await runSql(
          "UPDATE campus_verifications SET status = 'rejected', reviewed_by = ? WHERE id = ? AND status = 'pending'",
          [ctx.actorId.slice(0, 32), id],
        );
      }
      await insertAudit(runSql, ctx, `identity.${decision}`, "campus_verification", id);
      return { ok: true };
    },

    async listReports(query, schoolId) {
      const params: unknown[] = [];
      const status = query.filters.status || "pending";
      const targetType = query.filters.targetType;
      const reporterId = query.filters.reporterId;
      const targetId = query.filters.targetId;
      const needle = query.filters.q?.replace(/[%_]/g, "").slice(0, 40);
      let sql =
        "SELECT r.id, r.reporter_id, r.target_type, r.target_id, r.reason, r.detail, r.status, r.created_at, CASE r.target_type WHEN 'listing' THEN l.school_id WHEN 'wanted' THEN w.school_id ELSE '' END AS school_id FROM reports r LEFT JOIN listings l ON r.target_type = 'listing' AND r.target_id = l.id LEFT JOIN wanted_requests w ON r.target_type = 'wanted' AND r.target_id = w.id WHERE 1=1";
      if (schoolId) {
        sql += " AND (l.school_id = ? OR w.school_id = ?)";
        params.push(schoolId, schoolId);
      }
      if (targetType) {
        sql += " AND r.target_type = ?";
        params.push(targetType);
      }
      if (reporterId) {
        sql += " AND r.reporter_id = ?";
        params.push(reporterId);
      }
      if (targetId) {
        sql += " AND r.target_id = ?";
        params.push(targetId);
      }
      if (needle) {
        sql +=
          " AND (r.id LIKE ? OR r.reason LIKE ? OR r.target_id LIKE ? OR r.reporter_id LIKE ?)";
        const like = `%${needle}%`;
        params.push(like, like, like, like);
      }
      if (status === "pending") {
        sql += " AND r.status IN ('pending', 'reviewing')";
      } else if (status !== "all") {
        sql += " AND r.status = ?";
        params.push(status);
      }
      sql += cursorSql("r.created_at", query, params).replaceAll(" id <", " r.id <");
      sql += " ORDER BY r.created_at DESC, r.id DESC LIMIT ?";
      params.push(query.limit + 1);
      const rows = sqlRows(await runSql(sql, params));
      const items: ReportItem[] = rows.map((row) => ({
        id: asText(sqlField(row, "id")),
        reporterId: asText(sqlField(row, "reporter_id")),
        targetType: asText(sqlField(row, "target_type")),
        targetId: asText(sqlField(row, "target_id")),
        reason: asText(sqlField(row, "reason")),
        detail: asNullable(sqlField(row, "detail")),
        status: asText(sqlField(row, "status")),
        schoolId: asNullable(sqlField(row, "school_id")),
        createdAt: asDateText(sqlField(row, "created_at")),
      }));
      return nextPage(items, query.limit);
    },

    async decideReport(id, decision, ctx) {
      const rows = sqlRows(
        await runSql(
          "SELECT r.id, r.status, r.target_type, r.target_id, CASE r.target_type WHEN 'listing' THEN l.school_id WHEN 'wanted' THEN w.school_id ELSE '' END AS school_id FROM reports r LEFT JOIN listings l ON r.target_type = 'listing' AND r.target_id = l.id LEFT JOIN wanted_requests w ON r.target_type = 'wanted' AND r.target_id = w.id WHERE r.id = ? LIMIT 1",
          [id],
        ),
      );
      const row = rows[0];
      if (!row) return { ok: false, code: "RESOURCE_NOT_FOUND" };
      const blocked = guardSchool(asNullable(sqlField(row, "school_id")), ctx);
      if (blocked) return blocked;
      const status = asText(sqlField(row, "status"));
      if (status !== "pending" && status !== "reviewing")
        return { ok: false, code: "INVALID_STATE" };
      const next = decision === "resolve" ? "resolved" : "rejected";
      await runSql("UPDATE reports SET status = ? WHERE id = ?", [next, id]);
      await insertAudit(runSql, ctx, `report.${decision}`, "report", id);
      return { ok: true };
    },

    async listUsers(query, schoolId) {
      const params: unknown[] = [];
      let ids: string[] | null = null;
      if (schoolId) {
        const seller = sqlRows(
          await runSql("SELECT DISTINCT seller_id AS id FROM listings WHERE school_id = ?", [
            schoolId,
          ]),
        );
        const buyer = sqlRows(
          await runSql("SELECT DISTINCT buyer_id AS id FROM wanted_requests WHERE school_id = ?", [
            schoolId,
          ]),
        );
        ids = [
          ...new Set(
            [...seller, ...buyer].map((row) => asText(sqlField(row, "id"))).filter(Boolean),
          ),
        ];
        if (ids.length === 0) return { items: [], nextCursor: null };
      }
      let sql = "SELECT id, nickname, status, created_at FROM profiles WHERE 1=1";
      if (ids) {
        sql += ` AND id IN (${ids.map(() => "?").join(",")})`;
        params.push(...ids);
      }
      const status = query.filters.status;
      if (status) {
        sql += " AND status = ?";
        params.push(status);
      }
      const needle = query.filters.q?.replace(/[%_]/g, "").slice(0, 40);
      if (needle) {
        sql += " AND (id LIKE ? OR IFNULL(nickname, '') LIKE ?)";
        const like = `%${needle}%`;
        params.push(like, like);
      }
      sql += cursorSql("created_at", query, params);
      sql += " ORDER BY created_at DESC, id DESC LIMIT ?";
      params.push(query.limit + 1);
      const rows = sqlRows(await runSql(sql, params));
      const profileIds = rows.map((row) => asText(sqlField(row, "id"))).filter(Boolean);
      const campusByProfile = new Map<string, { status: string; expiresAt: unknown }>();
      if (profileIds.length) {
        const campusRows = sqlRows(
          await runSql(
            `SELECT profile_id, status, expires_at, updated_at FROM campus_verifications WHERE profile_id IN (${profileIds.map(() => "?").join(",")}) ORDER BY updated_at DESC`,
            profileIds,
          ),
        );
        for (const row of campusRows) {
          const profileId = asText(sqlField(row, "profile_id"));
          if (!campusByProfile.has(profileId)) {
            campusByProfile.set(profileId, {
              status: asText(sqlField(row, "status")),
              expiresAt: sqlField(row, "expires_at"),
            });
          }
        }
      }
      const campusFilter = query.filters.campusStatus;
      const items: UserItem[] = [];
      for (const row of rows) {
        const campus = campusByProfile.get(asText(sqlField(row, "id")));
        const campusStatus = campus
          ? campusStatusFromRow(campus.status, campus.expiresAt)
          : "unverified";
        if (campusFilter && campusStatus !== campusFilter) continue;
        items.push({
          id: asText(sqlField(row, "id")),
          nickname: asNullable(sqlField(row, "nickname")),
          status: asText(sqlField(row, "status")),
          campusStatus,
          createdAt: asDateText(sqlField(row, "created_at")),
        });
      }
      return nextPage(items, query.limit);
    },

    async getUser(id, schoolId): Promise<UserDossier | null> {
      const rows = sqlRows(
        await runSql("SELECT id, nickname, status, created_at FROM profiles WHERE id = ? LIMIT 1", [
          id,
        ]),
      );
      const row = rows[0];
      if (!row) return null;
      if (schoolId) {
        const scoped = sqlRows(
          await runSql(
            "SELECT 1 AS ok FROM listings WHERE seller_id = ? AND school_id = ? LIMIT 1 UNION ALL SELECT 1 AS ok FROM wanted_requests WHERE buyer_id = ? AND school_id = ? LIMIT 1",
            [id, schoolId, id, schoolId],
          ),
        );
        if (!scoped.length) return null;
      }
      const campusRows = sqlRows(
        await runSql(
          "SELECT status, expires_at FROM campus_verifications WHERE profile_id = ? ORDER BY updated_at DESC LIMIT 1",
          [id],
        ),
      );
      const campus = campusRows[0];
      const campusStatus = campus
        ? campusStatusFromRow(asText(sqlField(campus, "status")), sqlField(campus, "expires_at"))
        : "unverified";
      const [listingsCount, wantedCount, filed, against, chats] = await Promise.all([
        runSql(`SELECT COUNT(*) AS n FROM listings WHERE seller_id = ? AND ${NOT_DELETED}`, [id]),
        runSql(`SELECT COUNT(*) AS n FROM wanted_requests WHERE buyer_id = ? AND ${NOT_DELETED}`, [
          id,
        ]),
        runSql("SELECT COUNT(*) AS n FROM reports WHERE reporter_id = ?", [id]),
        runSql("SELECT COUNT(*) AS n FROM reports WHERE target_type = 'user' AND target_id = ?", [
          id,
        ]),
        runSql("SELECT COUNT(*) AS n FROM im_contexts WHERE buyer_id = ? OR seller_id = ?", [
          id,
          id,
        ]),
      ]);
      return {
        id: asText(sqlField(row, "id")),
        nickname: asNullable(sqlField(row, "nickname")),
        status: asText(sqlField(row, "status")),
        campusStatus,
        createdAt: asDateText(sqlField(row, "created_at")),
        counts: {
          listings: countOf(listingsCount),
          wanted: countOf(wantedCount),
          reportsFiled: countOf(filed),
          reportsAgainst: countOf(against),
          openChats: countOf(chats),
        },
      };
    },

    async listChats(query, schoolId) {
      const params: unknown[] = [];
      let sql =
        "SELECT c.id, c.listing_id, c.wanted_id, c.buyer_id, c.seller_id, c.deal_id, c.updated_at, COALESCE(l.title, w.title, '') AS title, COALESCE(l.status, w.status, '') AS subject_status, COALESCE(l.school_id, w.school_id, '') AS school_id FROM im_contexts c LEFT JOIN listings l ON l.id = c.listing_id LEFT JOIN wanted_requests w ON w.id = c.wanted_id WHERE 1=1";
      if (schoolId) {
        sql += " AND (l.school_id = ? OR w.school_id = ?)";
        params.push(schoolId, schoolId);
      }
      const listingId = query.filters.listingId;
      if (listingId) {
        sql += " AND c.listing_id = ?";
        params.push(listingId);
      }
      const wantedId = query.filters.wantedId;
      if (wantedId) {
        sql += " AND c.wanted_id = ?";
        params.push(wantedId);
      }
      const userId = query.filters.userId;
      if (userId) {
        sql += " AND (c.buyer_id = ? OR c.seller_id = ?)";
        params.push(userId, userId);
      }
      const kind = query.filters.targetType;
      if (kind === "wanted") sql += " AND IFNULL(c.wanted_id, '') <> ''";
      if (kind === "listing") sql += " AND IFNULL(c.listing_id, '') <> ''";
      const raw = query.filters.q?.replace(/[%_]/g, "").slice(0, 40);
      if (raw) {
        sql +=
          " AND (l.title LIKE ? OR w.title LIKE ? OR c.id LIKE ? OR IFNULL(c.listing_id, '') LIKE ? OR IFNULL(c.wanted_id, '') LIKE ? OR c.buyer_id LIKE ? OR c.seller_id LIKE ?)";
        const like = `%${raw}%`;
        params.push(like, like, like, like, like, like, like);
      }
      if (query.cursor) {
        const decoded = query.cursor.includes("|") ? query.cursor.split("|") : [];
        const createdAt = decoded.slice(0, -1).join("|");
        const id = decoded[decoded.length - 1] ?? "";
        if (createdAt && id) {
          sql += " AND (c.updated_at < ? OR (c.updated_at = ? AND c.id < ?))";
          params.push(createdAt, createdAt, id);
        }
      }
      sql += " ORDER BY c.updated_at DESC, c.id DESC LIMIT ?";
      params.push(query.limit + 1);
      const rows = sqlRows(await runSql(sql, params));
      const items: ChatThreadItem[] = rows.map((row) => mapChatThread(row));
      return nextPage(items, query.limit);
    },

    async getChatMessages(contextId, schoolId) {
      const rows = sqlRows(
        await runSql(
          "SELECT c.id, c.listing_id, c.wanted_id, c.buyer_id, c.seller_id, c.deal_id, c.updated_at, COALESCE(l.title, w.title, '') AS title, COALESCE(l.status, w.status, '') AS subject_status, COALESCE(l.school_id, w.school_id, '') AS school_id FROM im_contexts c LEFT JOIN listings l ON l.id = c.listing_id LEFT JOIN wanted_requests w ON w.id = c.wanted_id WHERE c.id = ? LIMIT 1",
          [contextId],
        ),
      );
      const row = rows[0];
      if (!row) return null;
      const thread = mapChatThread(row);
      if (schoolId && thread.schoolId && thread.schoolId !== schoolId) return null;
      const localRows = sqlRows(
        await runSql(
          "SELECT id, sender_id, body, created_at FROM chat_messages WHERE context_id = ? ORDER BY created_at ASC, id ASC",
          [contextId],
        ),
      );
      const local: ChatMessageAdminItem[] = localRows.map((item) => ({
        messageId: asText(sqlField(item, "id")),
        senderId: asText(sqlField(item, "sender_id")),
        body: asText(sqlField(item, "body")),
        createdAt: asDateText(sqlField(item, "created_at")),
        source: "mysql",
      }));
      let remote: ChatMessageAdminItem[] = [];
      try {
        remote = pullImHistory
          ? await pullImHistory({ contextId, buyerId: thread.buyerId, sellerId: thread.sellerId })
          : [];
      } catch {
        remote = [];
      }
      return { thread, items: mergeAdminMessages(local, remote) };
    },

    async setUserStatus(id, status, ctx) {
      const rows = sqlRows(
        await runSql("SELECT id, status FROM profiles WHERE id = ? LIMIT 1", [id]),
      );
      const row = rows[0];
      if (!row) return { ok: false, code: "RESOURCE_NOT_FOUND" };
      if (asText(sqlField(row, "status")) === "deleted")
        return { ok: false, code: "INVALID_STATE" };
      await runSql("UPDATE profiles SET status = ? WHERE id = ?", [status, id]);
      await insertAudit(runSql, ctx, `user.${status}`, "profile", id);
      return { ok: true };
    },

    async listJobs(query) {
      const status = query.filters.status;
      const type = query.filters.type;
      const outboxParams: unknown[] = [];
      let outboxSql =
        "SELECT id, event_type, status, attempt, aggregate_id, created_at FROM outbox_events WHERE 1=1";
      if (status) {
        outboxSql += " AND status = ?";
        outboxParams.push(status);
      } else {
        outboxSql += " AND status IN ('pending', 'retry_wait', 'processing', 'dead_letter')";
      }
      if (type) {
        outboxSql += " AND event_type = ?";
        outboxParams.push(type);
      }
      outboxSql += cursorSql("created_at", query, outboxParams);
      outboxSql += " ORDER BY created_at DESC, id DESC LIMIT ?";
      outboxParams.push(query.limit + 1);

      const aiParams: unknown[] = [];
      let aiSql = "SELECT id, type, status, attempt, entity_id, created_at FROM ai_jobs WHERE 1=1";
      if (status) {
        aiSql += " AND status = ?";
        aiParams.push(status);
      } else {
        aiSql += " AND status IN ('queued', 'running', 'failed')";
      }
      if (type) {
        aiSql += " AND type = ?";
        aiParams.push(type);
      }
      aiSql += cursorSql("created_at", query, aiParams);
      aiSql += " ORDER BY created_at DESC, id DESC LIMIT ?";
      aiParams.push(query.limit + 1);

      const [outboxRows, aiRows] = await Promise.all([
        sqlRows(await runSql(outboxSql, outboxParams)),
        sqlRows(await runSql(aiSql, aiParams)),
      ]);
      const items: JobItem[] = [
        ...outboxRows.map((row) => ({
          id: asText(sqlField(row, "id")),
          kind: "outbox" as const,
          type: asText(sqlField(row, "event_type")),
          status: asText(sqlField(row, "status")),
          attempt: asInt(sqlField(row, "attempt")),
          aggregateId: asText(sqlField(row, "aggregate_id")),
          createdAt: asDateText(sqlField(row, "created_at")),
        })),
        ...aiRows.map((row) => ({
          id: asText(sqlField(row, "id")),
          kind: "ai_job" as const,
          type: asText(sqlField(row, "type")),
          status: asText(sqlField(row, "status")),
          attempt: asInt(sqlField(row, "attempt")),
          aggregateId: asText(sqlField(row, "entity_id")),
          createdAt: asDateText(sqlField(row, "created_at")),
        })),
      ].sort((left, right) => {
        const byTime = right.createdAt.localeCompare(left.createdAt);
        return byTime !== 0 ? byTime : right.id.localeCompare(left.id);
      });
      return nextPage(items, query.limit);
    },

    async retryJob(id, ctx) {
      const outbox = sqlRows(
        await runSql("SELECT id, status FROM outbox_events WHERE id = ? LIMIT 1", [id]),
      )[0];
      if (outbox) {
        if (asText(sqlField(outbox, "status")) !== "dead_letter")
          return { ok: false, code: "INVALID_STATE" };
        await runSql(
          "UPDATE outbox_events SET status = 'pending', available_at = CURRENT_TIMESTAMP(3), locked_until = NULL, locked_by = NULL WHERE id = ?",
          [id],
        );
        await insertAudit(runSql, ctx, "job.retry", "outbox", id);
        return { ok: true };
      }
      const job = sqlRows(
        await runSql("SELECT id, status FROM ai_jobs WHERE id = ? LIMIT 1", [id]),
      )[0];
      if (!job) return { ok: false, code: "RESOURCE_NOT_FOUND" };
      if (asText(sqlField(job, "status")) !== "failed") return { ok: false, code: "INVALID_STATE" };
      await runSql("UPDATE ai_jobs SET status = 'queued', error_code = NULL WHERE id = ?", [id]);
      await insertAudit(runSql, ctx, "job.retry", "ai_job", id);
      return { ok: true };
    },

    async listAuditLogs(query) {
      const params: unknown[] = [];
      let sql =
        "SELECT id, actor_id, action, target_type, target_id, before_json, created_at FROM audit_logs WHERE 1=1";
      if (query.filters.actorId) {
        sql += " AND actor_id = ?";
        params.push(query.filters.actorId);
      }
      if (query.filters.targetType) {
        sql += " AND target_type = ?";
        params.push(query.filters.targetType);
      }
      if (query.filters.targetId) {
        sql += " AND target_id = ?";
        params.push(query.filters.targetId);
      }
      if (query.filters.action) {
        sql += " AND action = ?";
        params.push(query.filters.action);
      }
      sql += cursorSql("created_at", query, params);
      sql += " ORDER BY created_at DESC, id DESC LIMIT ?";
      params.push(query.limit + 1);
      const rows = sqlRows(await runSql(sql, params));
      const items: AuditItem[] = rows.map((row) => {
        const before = sqlField(row, "before_json");
        let reason: string | null = null;
        if (typeof before === "string") {
          try {
            const parsed = JSON.parse(before) as { reason?: unknown };
            reason = typeof parsed.reason === "string" ? parsed.reason : null;
          } catch {
            reason = null;
          }
        } else if (before && typeof before === "object" && "reason" in before) {
          const value = (before as { reason?: unknown }).reason;
          reason = typeof value === "string" ? value : null;
        }
        return {
          id: asText(sqlField(row, "id")),
          actorId: asText(sqlField(row, "actor_id")),
          action: asText(sqlField(row, "action")),
          targetType: asText(sqlField(row, "target_type")),
          targetId: asText(sqlField(row, "target_id")),
          reason,
          createdAt: asDateText(sqlField(row, "created_at")),
        };
      });
      return nextPage(items, query.limit);
    },

    async listSchools(query) {
      const params: unknown[] = [];
      let sql = "SELECT id, code, name, status, created_at FROM schools WHERE 1=1";
      if (query.filters.status) {
        sql += " AND status = ?";
        params.push(query.filters.status);
      }
      sql += " ORDER BY id ASC LIMIT ?";
      params.push(query.limit + 1);
      const rows = sqlRows(await runSql(sql, params));
      const items: SchoolItem[] = rows.map((row) => ({
        id: asText(sqlField(row, "id")),
        code: asText(sqlField(row, "code")),
        name: asText(sqlField(row, "name")),
        status: asText(sqlField(row, "status")),
      }));
      return { items, nextCursor: null };
    },

    async getSettings() {
      const [settings, categories] = await Promise.all([
        loadAppSettings(runSql),
        loadCategories(runSql),
      ]);
      return { settings, categories, capabilities: capabilityStatus() };
    },

    async saveSettings(settings, ctx) {
      await saveAppSettings(settings, ctx.actorId, runSql);
      await insertAudit(runSql, ctx, "settings.save", "app_settings", "global");
      return { ok: true };
    },

    async saveCategories(items, ctx) {
      const result = await saveCategories(items, runSql);
      if (result !== "ok") return { ok: false, code: "RESOURCE_NOT_FOUND" };
      await insertAudit(runSql, ctx, "categories.save", "category", "all");
      return { ok: true };
    },

    async patchFlag(key, input, ctx) {
      const schoolId = ctx.role === "platform_admin" ? input.schoolId : ctx.schoolId;
      if (ctx.role !== "platform_admin" && !schoolId) return { ok: false, code: "FORBIDDEN" };
      await runSql(
        "INSERT INTO feature_flags (flag_key, school_id, enabled, config_json, updated_by, _openid) VALUES (?, ?, ?, NULL, ?, '') ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), updated_by = VALUES(updated_by)",
        [key.slice(0, 64), schoolId, input.enabled ? 1 : 0, ctx.actorId],
      );
      await insertAudit(runSql, ctx, "flag.patch", "feature_flag", key);
      return { ok: true };
    },
  };
}

async function decideListing(
  listings: ReturnType<typeof createMysqlListingStore>,
  storage: StorageAdapter | undefined,
  snapshot: ListingSnapshot,
  decision: ContentDecision,
  ctx: AdminWriteContext,
  runSql: SqlExecutor,
): Promise<AdminWriteResult> {
  const blocked = guardSchool(snapshot.schoolId, ctx);
  if (blocked) return blocked;
  const allowed = new Set(["moderation_pending", "needs_edit", "blocked", "active", "reserved"]);
  if (!allowed.has(snapshot.status)) return { ok: false, code: "INVALID_STATE" };
  const now = Date.now();
  if (decision === "pass") {
    const publicMedia = await copyListingPublic(storage, snapshot);
    await listings.replaceMedia(snapshot.listingId, publicMedia);
  }
  const toStatus: ListingSnapshot["status"] =
    decision === "pass" ? "active" : decision === "reject" ? "blocked" : "needs_edit";
  const next = {
    ...snapshot,
    status: toStatus,
    feedback:
      decision === "pass"
        ? ("none" as const)
        : toStatus === "blocked"
          ? ("blocked" as const)
          : ("needs_edit" as const),
    feedbackMessage: ctx.reason.slice(0, 200),
    publishedAt: decision === "pass" ? (snapshot.publishedAt ?? now) : snapshot.publishedAt,
    updatedAt: now,
    version: snapshot.version + 1,
  };
  const saved = await listings.save(next);
  if (!saved) return { ok: false, code: "CONFLICT" };
  await listings.appendStatusHistory({
    id: newId("lsh_"),
    listingId: snapshot.listingId,
    fromStatus: snapshot.status,
    toStatus,
    actorId: ctx.actorId.slice(0, 32),
    reason: ctx.reason.slice(0, 128),
    requestId: ctx.requestId,
  });
  await listings.insertModerationResult({
    id: newId("mdr_"),
    listingId: snapshot.listingId,
    provider: "admin",
    result: decision === "pass" ? "passed" : toStatus,
    labels: ["admin", decision],
    severity: decision === "reject" ? "high" : decision === "needs_edit" ? "low" : "none",
    confidence: 1,
    message: ctx.reason.slice(0, 200),
    providerRequestId: ctx.requestId.slice(0, 64),
    decisionJson: {
      result: decision === "pass" ? "passed" : toStatus,
      labels: ["admin", decision],
      severity: decision === "reject" ? "high" : decision === "needs_edit" ? "low" : "none",
      confidence: 1,
      provider: "admin",
      providerRequestId: ctx.requestId.slice(0, 64),
      message: ctx.reason.slice(0, 200),
      actorId: ctx.actorId,
    },
    modelOutput: null,
  });
  await listings.insertOutbox({
    eventId: newId("evt_"),
    eventType: toStatus === "active" ? "listing.activated" : `listing.${toStatus}`,
    aggregateType: "listing",
    aggregateId: snapshot.listingId,
    payload: {
      listingId: snapshot.listingId,
      profileId: snapshot.sellerId,
      requestId: ctx.requestId,
      actorId: ctx.actorId,
    },
  });
  await insertAudit(runSql, ctx, `content.${decision}`, "listing", snapshot.listingId);
  const appealRows = sqlRows(
    await runSql(
      "SELECT id, profile_id FROM listing_appeals WHERE listing_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 1",
      [snapshot.listingId],
    ),
  );
  const pendingAppeal = appealRows[0]
    ? {
        appealId: asText(sqlField(appealRows[0], "id")),
        profileId: asText(sqlField(appealRows[0], "profile_id")),
      }
    : null;
  const appealStatus = decision === "pass" ? "approved" : "rejected";
  await runSql(
    "UPDATE listing_appeals SET status = ?, decision_reason = ?, decided_by = ?, decided_at = FROM_UNIXTIME(? / 1000) WHERE listing_id = ? AND status = 'pending'",
    [appealStatus, ctx.reason.slice(0, 200), ctx.actorId.slice(0, 32), now, snapshot.listingId],
  );
  if (pendingAppeal?.appealId && pendingAppeal.profileId) {
    await listings.insertOutbox({
      eventId: newId("evt_"),
      eventType: "appeal.resolved",
      aggregateType: "appeal",
      aggregateId: pendingAppeal.appealId,
      payload: {
        appealId: pendingAppeal.appealId,
        listingId: snapshot.listingId,
        profileId: pendingAppeal.profileId,
        status: appealStatus,
        requestId: ctx.requestId,
      },
    });
  }
  return { ok: true };
}

async function decideWanted(
  store: ReturnType<typeof createMysqlWantedStore>,
  id: string,
  decision: ContentDecision,
  ctx: AdminWriteContext,
  runSql: SqlExecutor,
): Promise<AdminWriteResult> {
  const snapshot: WantedSnapshot | null = await store.get(id);
  if (!snapshot) return { ok: false, code: "RESOURCE_NOT_FOUND" };
  const blocked = guardSchool(snapshot.schoolId, ctx);
  if (blocked) return blocked;
  const allowed = new Set(["active", "needs_edit", "blocked", "awaiting_confirmation"]);
  if (!allowed.has(snapshot.status)) return { ok: false, code: "INVALID_STATE" };
  const toStatus: ListingSnapshot["status"] =
    decision === "pass" ? "active" : decision === "reject" ? "blocked" : "needs_edit";
  const saved = await store.save({
    ...snapshot,
    status: toStatus,
    updatedAt: Date.now(),
    version: snapshot.version + 1,
  });
  if (!saved) return { ok: false, code: "CONFLICT" };
  await insertAudit(runSql, ctx, `content.${decision}`, "wanted", id);
  return { ok: true };
}
