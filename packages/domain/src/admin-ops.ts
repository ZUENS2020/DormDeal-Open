import {
  ADMIN_LIST_FILTER_WHITELIST,
  ADMIN_LIST_SORT_WHITELIST,
  CursorPageQuerySchema,
} from "@dormdeal/contracts";
import { newId } from "@dormdeal/shared";

import {
  defaultAppSettings,
  seedCategorySettings,
  type AppSettings,
  type CapabilityStatus,
  type CategorySetting,
} from "./app-settings.js";
import type { AdminRole } from "./rbac.js";

export const CONTENT_DECISIONS = ["pass", "reject", "needs_edit"] as const;
export const IDENTITY_DECISIONS = ["approve", "reject"] as const;
export const REPORT_DECISIONS = ["resolve", "reject"] as const;
export const USER_STATUSES = ["active", "blocked"] as const;

export type ContentDecision = (typeof CONTENT_DECISIONS)[number];
export type IdentityDecision = (typeof IDENTITY_DECISIONS)[number];
export type ReportDecision = (typeof REPORT_DECISIONS)[number];
export type UserStatusWrite = (typeof USER_STATUSES)[number];

export type AdminListQuery = {
  limit: number;
  cursor?: string;
  filters: Record<string, string>;
  sort: (typeof ADMIN_LIST_SORT_WHITELIST)[number];
};

export type DashboardStats = {
  listingsActive: number;
  listingsPending: number;
  wantedActive: number;
  reportsPending: number;
  identitiesPending: number;
  jobsQueued: number;
  jobsDeadLetter: number;
  usersBlocked: number;
};

export type ContentItem = {
  id: string;
  kind: "listing" | "wanted";
  title: string;
  status: string;
  feedback: string | null;
  price: string | null;
  schoolId: string;
  ownerId: string;
  createdAt: string;
  lastModerationResult?: string | null;
};

export type ModerationHistoryItem = {
  id: string;
  provider: string;
  result: string;
  labels: string[];
  severity: string | null;
  confidence: number | null;
  message: string | null;
  providerRequestId: string | null;
  decisionJson: Record<string, unknown> | null;
  createdAt: string;
};

export type ContentDetail = ContentItem & {
  description: string;
  feedbackMessage: string | null;
  mediaUrls: string[];
  history: ModerationHistoryItem[];
  pendingAppeal?: {
    appealId: string;
    reason: string;
    detail: string | null;
    createdAt: string;
  } | null;
};

export type IdentityItem = {
  id: string;
  profileId: string;
  providerId: string;
  schoolId: string;
  status: string;
  identityType: string;
  createdAt: string;
};

export type ReportItem = {
  id: string;
  reporterId: string;
  targetType: string;
  targetId: string;
  reason: string;
  detail: string | null;
  status: string;
  schoolId: string | null;
  createdAt: string;
};

export type UserItem = {
  id: string;
  nickname: string | null;
  status: string;
  campusStatus: string;
  createdAt: string;
};

export type UserDossier = UserItem & {
  counts: {
    listings: number;
    wanted: number;
    reportsFiled: number;
    reportsAgainst: number;
    openChats: number;
  };
};

export type JobItem = {
  id: string;
  kind: "outbox" | "ai_job";
  type: string;
  status: string;
  attempt: number;
  aggregateId: string;
  createdAt: string;
};

export type AuditItem = {
  id: string;
  actorId: string;
  action: string;
  targetType: string;
  targetId: string;
  reason: string | null;
  createdAt: string;
};

export type SchoolItem = {
  id: string;
  code: string;
  name: string;
  status: string;
};

export type ChatThreadItem = {
  id: string;
  kind: "listing" | "wanted";
  listingId: string | null;
  wantedId: string | null;
  title: string;
  subjectStatus: string;
  buyerId: string;
  sellerId: string;
  schoolId: string | null;
  locked: boolean;
  createdAt: string;
};

export type ChatMessageAdminItem = {
  messageId: string;
  senderId: string;
  body: string;
  createdAt: string;
  source: "im" | "mysql";
};

export type FlagItem = {
  key: string;
  schoolId: string | null;
  enabled: boolean;
  updatedBy: string;
  updatedAt: string;
};

export type AdminPage<T> = { items: T[]; nextCursor: string | null };

export type AdminWriteContext = {
  actorId: string;
  role: AdminRole;
  schoolId: string | null;
  requestId: string;
  reason: string;
};

export type AdminWriteResult =
  | { ok: true }
  | { ok: false; code: "RESOURCE_NOT_FOUND" | "FORBIDDEN" | "INVALID_STATE" | "CONFLICT" };

export type AdminOps = {
  listDealCases?: (
    schoolId: string | null,
  ) => Promise<{ items: unknown[]; nextCursor: string | null }>;
  resolveDealCase?: (
    id: string,
    decision: "cancel" | "complete",
    version: number,
    ctx: AdminWriteContext,
  ) => Promise<AdminWriteResult>;
  dashboard(schoolId: string | null): Promise<{ stats: DashboardStats; flags: FlagItem[] }>;
  listContent(query: AdminListQuery, schoolId: string | null): Promise<AdminPage<ContentItem>>;
  getContentDetail(id: string, schoolId: string | null): Promise<ContentDetail | null>;
  decideContent(
    id: string,
    decision: ContentDecision,
    ctx: AdminWriteContext,
  ): Promise<AdminWriteResult>;
  listIdentities(query: AdminListQuery, schoolId: string | null): Promise<AdminPage<IdentityItem>>;
  decideIdentity(
    id: string,
    decision: IdentityDecision,
    ctx: AdminWriteContext,
  ): Promise<AdminWriteResult>;
  listReports(query: AdminListQuery, schoolId: string | null): Promise<AdminPage<ReportItem>>;
  decideReport(
    id: string,
    decision: ReportDecision,
    ctx: AdminWriteContext,
  ): Promise<AdminWriteResult>;
  listUsers(query: AdminListQuery, schoolId: string | null): Promise<AdminPage<UserItem>>;
  getUser(id: string, schoolId: string | null): Promise<UserDossier | null>;
  listChats(query: AdminListQuery, schoolId: string | null): Promise<AdminPage<ChatThreadItem>>;
  getChatMessages(
    contextId: string,
    schoolId: string | null,
  ): Promise<{
    thread: ChatThreadItem;
    items: ChatMessageAdminItem[];
  } | null>;
  setUserStatus(
    id: string,
    status: UserStatusWrite,
    ctx: AdminWriteContext,
  ): Promise<AdminWriteResult>;
  listJobs(query: AdminListQuery): Promise<AdminPage<JobItem>>;
  retryJob(id: string, ctx: AdminWriteContext): Promise<AdminWriteResult>;
  listAuditLogs(query: AdminListQuery): Promise<AdminPage<AuditItem>>;
  listSchools(query: AdminListQuery): Promise<AdminPage<SchoolItem>>;
  getSettings(): Promise<{
    settings: AppSettings;
    categories: CategorySetting[];
    capabilities: CapabilityStatus;
  }>;
  saveSettings(settings: AppSettings, ctx: AdminWriteContext): Promise<AdminWriteResult>;
  saveCategories(items: CategorySetting[], ctx: AdminWriteContext): Promise<AdminWriteResult>;
  patchFlag(
    key: string,
    input: { enabled: boolean; schoolId: string | null },
    ctx: AdminWriteContext,
  ): Promise<AdminWriteResult>;
};

export function canReviewContent(role: AdminRole): boolean {
  return (
    role === "reviewer" ||
    role === "moderator" ||
    role === "school_admin" ||
    role === "platform_admin"
  );
}

export function canManageUsers(role: AdminRole): boolean {
  return role === "school_admin" || role === "platform_admin";
}

export function canRetryJobs(role: AdminRole): boolean {
  return role === "moderator" || role === "school_admin" || role === "platform_admin";
}

export function canPatchFlags(role: AdminRole): boolean {
  return role === "school_admin" || role === "platform_admin";
}

export function encodeCursor(createdAt: string, id: string): string {
  return `${createdAt}|${id}`;
}

export function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  const index = cursor.lastIndexOf("|");
  if (index <= 0) return null;
  const createdAt = cursor.slice(0, index);
  const id = cursor.slice(index + 1);
  return createdAt && id ? { createdAt, id } : null;
}

export function parseAdminListQuery(search: URLSearchParams, path: string): AdminListQuery {
  const parsed = CursorPageQuerySchema.safeParse({
    cursor: search.get("cursor") || undefined,
    limit: search.get("limit") || 20,
    sort: search.get("sort") || undefined,
  });
  const sortRaw = parsed.success ? parsed.data.sort : undefined;
  const sort = (ADMIN_LIST_SORT_WHITELIST as readonly string[]).includes(sortRaw ?? "")
    ? (sortRaw as AdminListQuery["sort"])
    : "created_at";
  const whitelist =
    ADMIN_LIST_FILTER_WHITELIST[path as keyof typeof ADMIN_LIST_FILTER_WHITELIST] ?? [];
  const filters: Record<string, string> = {};
  for (const key of whitelist) {
    const value = search.get(key)?.trim();
    if (value) filters[key] = value;
  }
  return {
    limit: parsed.success ? parsed.data.limit : 20,
    cursor: parsed.success ? parsed.data.cursor : undefined,
    filters,
    sort,
  };
}

export function parseReason(body: unknown): string | null {
  if (!body || typeof body !== "object" || !("reason" in body) || typeof body.reason !== "string") {
    return null;
  }
  const reason = body.reason.trim();
  return reason.length >= 8 ? reason.slice(0, 200) : null;
}

function parseEnum<T extends string>(
  body: unknown,
  field: string,
  allowed: readonly T[],
): T | null {
  if (!body || typeof body !== "object") return null;
  const rec = body as Record<string, unknown>;
  const value = rec[field];
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

export function parseContentDecision(body: unknown): ContentDecision | null {
  return parseEnum(body, "decision", CONTENT_DECISIONS);
}

export function parseIdentityDecision(body: unknown): IdentityDecision | null {
  return parseEnum(body, "decision", IDENTITY_DECISIONS);
}

export function parseReportDecision(body: unknown): ReportDecision | null {
  return parseEnum(body, "decision", REPORT_DECISIONS);
}

export function parseUserStatus(body: unknown): UserStatusWrite | null {
  return parseEnum(body, "status", USER_STATUSES);
}

export function parseFlagPatch(
  body: unknown,
): { enabled: boolean; schoolId: string | null } | null {
  if (!body || typeof body !== "object" || !("enabled" in body)) return null;
  const enabled = (body as { enabled?: unknown }).enabled;
  if (typeof enabled !== "boolean") return null;
  const schoolRaw = (body as { schoolId?: unknown }).schoolId;
  const schoolId = typeof schoolRaw === "string" && schoolRaw.trim() ? schoolRaw.trim() : null;
  return { enabled, schoolId };
}

function matchesCursor<T extends { id: string; createdAt: string }>(
  item: T,
  cursor?: string,
): boolean {
  if (!cursor) return true;
  const decoded = decodeCursor(cursor);
  if (!decoded) return true;
  if (item.createdAt < decoded.createdAt) return true;
  return item.createdAt === decoded.createdAt && item.id < decoded.id;
}

function pageByCursor<T extends { id: string; createdAt: string }>(
  items: readonly T[],
  query: AdminListQuery,
): AdminPage<T> {
  const sorted = [...items].sort((left, right) => {
    const byTime = right.createdAt.localeCompare(left.createdAt);
    return byTime !== 0 ? byTime : right.id.localeCompare(left.id);
  });
  const filtered = sorted.filter((item) => matchesCursor(item, query.cursor));
  const extra = filtered.length > query.limit;
  const page = extra ? filtered.slice(0, query.limit) : filtered;
  const last = page[page.length - 1];
  return {
    items: page,
    nextCursor: extra && last ? encodeCursor(last.createdAt, last.id) : null,
  };
}

function inSchool<T extends { schoolId?: string | null }>(
  item: T,
  schoolId: string | null,
): boolean {
  if (!schoolId) return true;
  return item.schoolId === schoolId;
}

function contentPending(item: ContentItem): boolean {
  if (item.kind === "listing") {
    return item.status === "moderation_pending" || item.feedback === "manual_review";
  }
  return item.status === "needs_edit";
}

export class MemoryAdminOps implements AdminOps {
  content: ContentItem[] = [];
  identities: IdentityItem[] = [];
  reports: ReportItem[] = [];
  users: UserItem[] = [];
  jobs: JobItem[] = [];
  audits: AuditItem[] = [];
  schools: SchoolItem[] = [
    { id: "sch_xidian", code: "xidian", name: "西安电子科技大学", status: "active" },
  ];
  flags: FlagItem[] = [];
  settings: AppSettings = defaultAppSettings();
  categories: CategorySetting[] = seedCategorySettings();
  capabilities: CapabilityStatus = {
    cloudbaseAi: true,
    campusIds: false,
    im: false,
    tokenhubEmbeddings: false,
  };
  chats: ChatThreadItem[] = [];
  chatMessages: Record<string, ChatMessageAdminItem[]> = {};
  moderationHistory: Record<string, ModerationHistoryItem[]> = {};
  contentDetails: Record<
    string,
    { description: string; feedbackMessage: string | null; mediaUrls: string[] }
  > = {};

  private audit(
    ctx: AdminWriteContext,
    action: string,
    targetType: string,
    targetId: string,
  ): void {
    this.audits.unshift({
      id: newId("aud_"),
      actorId: ctx.actorId,
      action,
      targetType,
      targetId,
      reason: ctx.reason,
      createdAt: new Date().toISOString(),
    });
  }

  async dashboard(schoolId: string | null) {
    const content = this.content.filter((item) => inSchool(item, schoolId));
    const reports = this.reports.filter((item) => inSchool(item, schoolId));
    const identities = this.identities.filter((item) => inSchool(item, schoolId));
    return {
      stats: {
        listingsActive: content.filter(
          (item) => item.kind === "listing" && item.status === "active",
        ).length,
        listingsPending: content.filter((item) => item.kind === "listing" && contentPending(item))
          .length,
        wantedActive: content.filter((item) => item.kind === "wanted" && item.status === "active")
          .length,
        reportsPending: reports.filter(
          (item) => item.status === "pending" || item.status === "reviewing",
        ).length,
        identitiesPending: identities.filter((item) => item.status === "pending").length,
        jobsQueued: this.jobs.filter((item) =>
          ["pending", "retry_wait", "processing", "queued", "running"].includes(item.status),
        ).length,
        jobsDeadLetter: this.jobs.filter(
          (item) => item.status === "dead_letter" || item.status === "failed",
        ).length,
        usersBlocked: this.users.filter((item) => item.status === "blocked").length,
      },
      flags: this.flags.filter((item) => !schoolId || !item.schoolId || item.schoolId === schoolId),
    };
  }

  async listContent(query: AdminListQuery, schoolId: string | null) {
    const kind = query.filters.targetType;
    const status = query.filters.status || "pending";
    const ownerId = query.filters.ownerId;
    const needle = (query.filters.q ?? "").replace(/[%_]/g, "").toLowerCase();
    const items = this.content.filter((item) => {
      if (!inSchool(item, schoolId)) return false;
      if (ownerId && item.ownerId !== ownerId) return false;
      if (kind === "listing" || kind === "wanted") {
        if (item.kind !== kind) return false;
      }
      if (status !== "all") {
        if (status === "pending") {
          if (!contentPending(item)) return false;
        } else if (item.status !== status) {
          return false;
        }
      }
      if (
        needle &&
        !item.title.toLowerCase().includes(needle) &&
        !item.id.toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });
    return pageByCursor(items, query);
  }

  async getContentDetail(id: string, schoolId: string | null): Promise<ContentDetail | null> {
    const item = this.content.find((row) => row.id === id);
    if (!item) return null;
    if (schoolId && item.schoolId !== schoolId) return null;
    const extra = this.contentDetails[id] ?? {
      description: "",
      feedbackMessage: null,
      mediaUrls: [],
    };
    return {
      ...item,
      description: extra.description,
      feedbackMessage: extra.feedbackMessage,
      mediaUrls: extra.mediaUrls,
      history: this.moderationHistory[id] ?? [],
    };
  }

  async decideContent(id: string, decision: ContentDecision, ctx: AdminWriteContext) {
    const item = this.content.find((row) => row.id === id);
    if (!item) return { ok: false, code: "RESOURCE_NOT_FOUND" as const };
    if (ctx.schoolId && item.schoolId !== ctx.schoolId)
      return { ok: false, code: "FORBIDDEN" as const };
    item.status = decision === "pass" ? "active" : decision === "reject" ? "blocked" : "needs_edit";
    item.feedback = decision === "pass" ? "none" : item.status;
    this.audit(ctx, `content.${decision}`, item.kind, id);
    return { ok: true as const };
  }

  async listIdentities(query: AdminListQuery, schoolId: string | null) {
    const status = query.filters.status || "pending";
    const items = this.identities.filter((item) => {
      if (!inSchool(item, schoolId)) return false;
      if (status !== "all" && item.status !== status) return false;
      return true;
    });
    return pageByCursor(items, query);
  }

  async decideIdentity(id: string, decision: IdentityDecision, ctx: AdminWriteContext) {
    const item = this.identities.find((row) => row.id === id);
    if (!item) return { ok: false, code: "RESOURCE_NOT_FOUND" as const };
    if (ctx.schoolId && item.schoolId !== ctx.schoolId)
      return { ok: false, code: "FORBIDDEN" as const };
    if (item.status !== "pending") return { ok: false, code: "INVALID_STATE" as const };
    item.status = decision === "approve" ? "approved" : "rejected";
    this.audit(ctx, `identity.${decision}`, "campus_verification", id);
    return { ok: true as const };
  }

  async listReports(query: AdminListQuery, schoolId: string | null) {
    const status = query.filters.status || "pending";
    const targetType = query.filters.targetType;
    const reporterId = query.filters.reporterId;
    const targetId = query.filters.targetId;
    const needle = (query.filters.q ?? "").replace(/[%_]/g, "").toLowerCase();
    const items = this.reports.filter((item) => {
      if (!inSchool(item, schoolId)) return false;
      if (targetType && item.targetType !== targetType) return false;
      if (reporterId && item.reporterId !== reporterId) return false;
      if (targetId && item.targetId !== targetId) return false;
      if (
        needle &&
        !item.id.toLowerCase().includes(needle) &&
        !item.reason.toLowerCase().includes(needle) &&
        !item.targetId.toLowerCase().includes(needle) &&
        !item.reporterId.toLowerCase().includes(needle)
      ) {
        return false;
      }
      if (status === "pending") return item.status === "pending" || item.status === "reviewing";
      if (status !== "all" && item.status !== status) return false;
      return true;
    });
    return pageByCursor(items, query);
  }

  async decideReport(id: string, decision: ReportDecision, ctx: AdminWriteContext) {
    const item = this.reports.find((row) => row.id === id);
    if (!item) return { ok: false, code: "RESOURCE_NOT_FOUND" as const };
    if (ctx.schoolId && item.schoolId && item.schoolId !== ctx.schoolId) {
      return { ok: false, code: "FORBIDDEN" as const };
    }
    if (item.status !== "pending" && item.status !== "reviewing") {
      return { ok: false, code: "INVALID_STATE" as const };
    }
    item.status = decision === "resolve" ? "resolved" : "rejected";
    this.audit(ctx, `report.${decision}`, "report", id);
    return { ok: true as const };
  }

  async listUsers(query: AdminListQuery, schoolId: string | null) {
    const status = query.filters.status;
    const campusStatus = query.filters.campusStatus;
    const needle = (query.filters.q ?? "").replace(/[%_]/g, "").toLowerCase();
    const items = this.users.filter((item) => {
      if (
        schoolId &&
        !this.content.some((row) => row.ownerId === item.id && row.schoolId === schoolId)
      ) {
        return false;
      }
      if (status && item.status !== status) return false;
      if (campusStatus && item.campusStatus !== campusStatus) return false;
      if (
        needle &&
        !item.id.toLowerCase().includes(needle) &&
        !(item.nickname ?? "").toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });
    return pageByCursor(items, query);
  }

  async getUser(id: string, schoolId: string | null): Promise<UserDossier | null> {
    const item = this.users.find((row) => row.id === id);
    if (!item) return null;
    if (schoolId && !this.content.some((row) => row.ownerId === id && row.schoolId === schoolId)) {
      return null;
    }
    return {
      ...item,
      counts: {
        listings: this.content.filter((row) => row.kind === "listing" && row.ownerId === id).length,
        wanted: this.content.filter((row) => row.kind === "wanted" && row.ownerId === id).length,
        reportsFiled: this.reports.filter((row) => row.reporterId === id).length,
        reportsAgainst: this.reports.filter(
          (row) => row.targetType === "user" && row.targetId === id,
        ).length,
        openChats: this.chats.filter((row) => row.buyerId === id || row.sellerId === id).length,
      },
    };
  }

  async listChats(query: AdminListQuery, schoolId: string | null) {
    const listingId = query.filters.listingId;
    const wantedId = query.filters.wantedId;
    const userId = query.filters.userId;
    const kind = query.filters.targetType;
    const needle = (query.filters.q ?? "").replace(/[%_]/g, "").toLowerCase();
    const items = this.chats.filter((item) => {
      if (!inSchool(item, schoolId)) return false;
      if (listingId && item.listingId !== listingId) return false;
      if (wantedId && item.wantedId !== wantedId) return false;
      if (userId && item.buyerId !== userId && item.sellerId !== userId) return false;
      if (kind === "listing" || kind === "wanted") {
        if (item.kind !== kind) return false;
      }
      if (
        needle &&
        !item.title.toLowerCase().includes(needle) &&
        !item.id.toLowerCase().includes(needle) &&
        !(item.listingId ?? "").toLowerCase().includes(needle) &&
        !(item.wantedId ?? "").toLowerCase().includes(needle) &&
        !item.buyerId.toLowerCase().includes(needle) &&
        !item.sellerId.toLowerCase().includes(needle)
      ) {
        return false;
      }
      return true;
    });
    return pageByCursor(items, query);
  }

  async getChatMessages(contextId: string, schoolId: string | null) {
    const thread = this.chats.find((item) => item.id === contextId);
    if (!thread) return null;
    if (schoolId && thread.schoolId && thread.schoolId !== schoolId) return null;
    return { thread, items: this.chatMessages[contextId] ?? [] };
  }

  async setUserStatus(id: string, status: UserStatusWrite, ctx: AdminWriteContext) {
    const item = this.users.find((row) => row.id === id);
    if (!item) return { ok: false, code: "RESOURCE_NOT_FOUND" as const };
    if (item.status === "deleted") return { ok: false, code: "INVALID_STATE" as const };
    item.status = status;
    this.audit(ctx, `user.${status}`, "profile", id);
    return { ok: true as const };
  }

  async listJobs(query: AdminListQuery) {
    const status = query.filters.status;
    const type = query.filters.type;
    const items = this.jobs.filter((item) => {
      if (status && item.status !== status) return false;
      if (type && item.type !== type) return false;
      return true;
    });
    return pageByCursor(items, query);
  }

  async retryJob(id: string, ctx: AdminWriteContext) {
    const item = this.jobs.find((row) => row.id === id);
    if (!item) return { ok: false, code: "RESOURCE_NOT_FOUND" as const };
    if (item.kind === "outbox" && item.status !== "dead_letter") {
      return { ok: false, code: "INVALID_STATE" as const };
    }
    if (item.kind === "ai_job" && item.status !== "failed") {
      return { ok: false, code: "INVALID_STATE" as const };
    }
    item.status = item.kind === "ai_job" ? "queued" : "pending";
    this.audit(ctx, "job.retry", item.kind, id);
    return { ok: true as const };
  }

  async listAuditLogs(query: AdminListQuery) {
    const actorId = query.filters.actorId;
    const targetType = query.filters.targetType;
    const targetId = query.filters.targetId;
    const action = query.filters.action;
    const items = this.audits.filter((item) => {
      if (actorId && item.actorId !== actorId) return false;
      if (targetType && item.targetType !== targetType) return false;
      if (targetId && item.targetId !== targetId) return false;
      if (action && item.action !== action) return false;
      return true;
    });
    return pageByCursor(items, query);
  }

  async listSchools(query: AdminListQuery) {
    const status = query.filters.status;
    const items = this.schools.filter((item) => !status || item.status === status);
    return pageByCursor(
      items.map((item) => ({ ...item, createdAt: item.id })),
      query,
    );
  }

  async getSettings() {
    return {
      settings: this.settings,
      categories: this.categories,
      capabilities: this.capabilities,
    };
  }

  async saveSettings(settings: AppSettings, ctx: AdminWriteContext) {
    this.settings = settings;
    this.audit(ctx, "settings.save", "app_settings", "global");
    return { ok: true as const };
  }

  async saveCategories(items: CategorySetting[], ctx: AdminWriteContext) {
    const next = [...this.categories];
    for (const item of items) {
      const index = next.findIndex((row) => row.id === item.id);
      if (index < 0) return { ok: false, code: "RESOURCE_NOT_FOUND" as const };
      next[index] = {
        ...next[index],
        name: item.name,
        status: item.status,
        sortOrder: item.sortOrder,
      };
    }
    this.categories = next;
    this.audit(ctx, "categories.save", "category", "all");
    return { ok: true as const };
  }

  async patchFlag(
    key: string,
    input: { enabled: boolean; schoolId: string | null },
    ctx: AdminWriteContext,
  ) {
    if (
      ctx.role !== "platform_admin" &&
      input.schoolId &&
      ctx.schoolId &&
      input.schoolId !== ctx.schoolId
    ) {
      return { ok: false, code: "FORBIDDEN" as const };
    }
    const schoolId = ctx.role === "platform_admin" ? input.schoolId : ctx.schoolId;
    const existing = this.flags.find((item) => item.key === key && item.schoolId === schoolId);
    const next: FlagItem = {
      key,
      schoolId,
      enabled: input.enabled,
      updatedBy: ctx.actorId,
      updatedAt: new Date().toISOString(),
    };
    if (existing) Object.assign(existing, next);
    else this.flags.push(next);
    this.audit(ctx, "flag.patch", "feature_flag", key);
    return { ok: true as const };
  }
}
