import type { SchoolCatalogView, DealCaseItem } from "@dormdeal/contracts";

import { app } from "./cloudbase";
import { sessionAccessToken, type AuthSession } from "./auth";

export type AdminAccount = {
  authUid: string;
  role: string;
  schoolId: string | null;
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

export type FlagItem = {
  key: string;
  schoolId: string | null;
  enabled: boolean;
  updatedBy: string;
  updatedAt: string;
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

export type ChatMessageItem = {
  messageId: string;
  senderId: string;
  body: string;
  createdAt: string;
  source: "im" | "mysql";
};

export type AppSettings = {
  policy: {
    enforceCampus: boolean;
    imEnabled: boolean;
    matchingEnabled: boolean;
  };
  ai: {
    moderationEnabled: boolean;
    moderationModel: string;
    moderationGroup: string;
    moderationPrompt: string;
    moderationMaxImages: number;
    extractEnabled: boolean;
    extractModel: string;
    embeddingEnabled: boolean;
    embeddingModel: string;
    embeddingDimension: number;
  };
  limits: {
    maxListingMedia: number;
    maxWantedMedia: number;
    maxUploadMb: number;
    draftTtlDays: number;
  };
};

export type CategorySetting = {
  id: string;
  code: string;
  name: string;
  status: "active" | "disabled";
  sortOrder: number;
};

export type CapabilityStatus = {
  cloudbaseAi: boolean;
  campusIds: boolean;
  im: boolean;
  tokenhubEmbeddings: boolean;
};

export type ListQuery = {
  status?: string;
  schoolId?: string;
  targetType?: string;
  q?: string;
  listingId?: string;
  wantedId?: string;
  userId?: string;
  ownerId?: string;
  reporterId?: string;
  targetId?: string;
  type?: string;
  campusStatus?: string;
  actorId?: string;
  action?: string;
  limit?: number;
  cursor?: string;
};

export class AdminApiError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

type FunctionResult = {
  result?: unknown;
};

type HttpResult = {
  statusCode?: number;
  body?: string;
};

type Envelope = {
  ok?: boolean;
  error?: { code?: string; message?: string };
  account?: AdminAccount;
  catalog?: SchoolCatalogView;
  stats?: DashboardStats;
  flags?: FlagItem[];
  items?: unknown[];
  data?: unknown;
  thread?: ChatThreadItem;
  nextCursor?: string | null;
  legalName?: string;
  settings?: AppSettings;
  categories?: CategorySetting[];
  capabilities?: CapabilityStatus;
};

function queryPath(path: string, query?: ListQuery): string {
  if (!query) return path;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== "") search.set(key, String(value));
  }
  const suffix = search.toString();
  return suffix ? `${path}?${suffix}` : path;
}

async function invoke(
  session: AuthSession | null,
  method: string,
  path: string,
  body?: unknown,
): Promise<Envelope> {
  const token = sessionAccessToken(session);
  if (!token) throw new AdminApiError(401, "UNAUTHENTICATED", "请先登录");
  const invoked = (await app.callFunction({
    name: "admin-api",
    data: {
      httpMethod: method,
      path,
      headers: {
        authorization: `Bearer ${token}`,
        "x-request-id": crypto.randomUUID(),
      },
      body,
    },
  })) as FunctionResult;
  const payload = invoked.result as HttpResult | Envelope | undefined;
  if (payload && typeof payload === "object" && "statusCode" in payload) {
    const parsed = JSON.parse(typeof payload.body === "string" ? payload.body : "{}") as Envelope;
    if ((payload.statusCode ?? 500) >= 400 || parsed.ok === false) {
      throw new AdminApiError(
        payload.statusCode ?? 500,
        parsed.error?.code || "INTERNAL",
        parsed.error?.message || "请求失败",
      );
    }
    return parsed;
  }
  if (payload && typeof payload === "object" && "ok" in payload) {
    const parsed = payload as Envelope;
    if (parsed.ok === false) {
      throw new AdminApiError(
        400,
        parsed.error?.code || "INTERNAL",
        parsed.error?.message || "请求失败",
      );
    }
    return parsed;
  }
  throw new AdminApiError(500, "INTERNAL", "后台无响应");
}

function asList<T>(res: Envelope): { items: T[]; nextCursor: string | null } {
  return { items: (res.items as T[]) ?? [], nextCursor: res.nextCursor ?? null };
}

export async function fetchAdminMe(session: AuthSession | null): Promise<AdminAccount> {
  const res = await invoke(session, "GET", "/v1/me");
  if (!res.account) throw new AdminApiError(401, "UNAUTHENTICATED", "该账号不是运营账号");
  return res.account;
}

export async function fetchSchoolCatalog(
  session: AuthSession | null,
  schoolId: string,
): Promise<SchoolCatalogView> {
  const res = await invoke(session, "GET", `/v1/schools/${schoolId}/catalog`);
  if (!res.catalog) throw new AdminApiError(404, "RESOURCE_NOT_FOUND", "学校目录不存在");
  return res.catalog;
}

export async function saveSchoolPlaces(
  session: AuthSession | null,
  schoolId: string,
  places: SchoolCatalogView["places"],
): Promise<SchoolCatalogView> {
  const res = await invoke(session, "PUT", `/v1/schools/${schoolId}/places`, { places });
  if (!res.catalog) throw new AdminApiError(500, "INTERNAL", "保存失败");
  return res.catalog;
}

export async function fetchDashboard(session: AuthSession | null, schoolId?: string) {
  const res = await invoke(session, "GET", queryPath("/v1/dashboard", { schoolId }));
  return { stats: res.stats, flags: res.flags ?? [] };
}

export async function fetchContent(session: AuthSession | null, query?: ListQuery) {
  return asList<ContentItem>(
    await invoke(session, "GET", queryPath("/v1/moderation/content", query)),
  );
}

export async function fetchContentDetail(session: AuthSession | null, id: string) {
  const res = await invoke(session, "GET", `/v1/moderation/content/${encodeURIComponent(id)}`);
  if (!res.data) throw new AdminApiError(404, "RESOURCE_NOT_FOUND", "内容不存在");
  return res.data as ContentDetail;
}

export async function decideContent(
  session: AuthSession | null,
  id: string,
  decision: string,
  reason: string,
) {
  await invoke(session, "POST", `/v1/moderation/content/${id}/decision`, { decision, reason });
}

export async function fetchIdentities(session: AuthSession | null, query?: ListQuery) {
  return asList<IdentityItem>(
    await invoke(session, "GET", queryPath("/v1/moderation/identities", query)),
  );
}

export async function decideIdentity(
  session: AuthSession | null,
  id: string,
  decision: string,
  reason: string,
) {
  await invoke(session, "POST", `/v1/moderation/identities/${id}/decision`, { decision, reason });
}

export async function fetchReports(session: AuthSession | null, query?: ListQuery) {
  return asList<ReportItem>(await invoke(session, "GET", queryPath("/v1/reports", query)));
}

export async function decideReport(
  session: AuthSession | null,
  id: string,
  decision: string,
  reason: string,
) {
  await invoke(session, "POST", `/v1/reports/${id}/decision`, { decision, reason });
}

export async function fetchUsers(session: AuthSession | null, query?: ListQuery) {
  return asList<UserItem>(await invoke(session, "GET", queryPath("/v1/users", query)));
}

export async function fetchUser(session: AuthSession | null, id: string) {
  const res = await invoke(session, "GET", `/v1/users/${encodeURIComponent(id)}`);
  if (!res.data) throw new AdminApiError(404, "RESOURCE_NOT_FOUND", "用户不存在");
  return res.data as UserDossier;
}

export async function setUserStatus(
  session: AuthSession | null,
  id: string,
  status: string,
  reason: string,
) {
  await invoke(session, "POST", `/v1/users/${id}/status`, { status, reason });
}

export async function revealCampusName(session: AuthSession | null, id: string, reason: string) {
  const res = await invoke(session, "POST", `/v1/users/${id}/campus-name`, { reason });
  return res.legalName ?? "";
}

export async function fetchListings(session: AuthSession | null, query?: ListQuery) {
  return asList<ContentItem>(await invoke(session, "GET", queryPath("/v1/listings", query)));
}

export async function fetchChats(session: AuthSession | null, query?: ListQuery) {
  return asList<ChatThreadItem>(await invoke(session, "GET", queryPath("/v1/chats", query)));
}

export async function fetchChatMessages(session: AuthSession | null, contextId: string) {
  const res = await invoke(session, "GET", `/v1/chats/${encodeURIComponent(contextId)}/messages`);
  return {
    thread: res.thread ?? null,
    items: (res.items as ChatMessageItem[]) ?? [],
  };
}

export async function fetchJobs(session: AuthSession | null, query?: ListQuery) {
  return asList<JobItem>(await invoke(session, "GET", queryPath("/v1/jobs", query)));
}

export async function retryJob(session: AuthSession | null, id: string, reason: string) {
  await invoke(session, "POST", `/v1/jobs/${id}/retry`, { reason });
}

export async function fetchAuditLogs(session: AuthSession | null, query?: ListQuery) {
  return asList<AuditItem>(await invoke(session, "GET", queryPath("/v1/audit-logs", query)));
}

export async function fetchSettings(session: AuthSession | null) {
  const res = await invoke(session, "GET", "/v1/settings");
  if (!res.settings) throw new AdminApiError(500, "INTERNAL", "设置加载失败");
  return {
    settings: res.settings,
    categories: res.categories ?? [],
    capabilities: res.capabilities ?? {
      cloudbaseAi: false,
      campusIds: false,
      im: false,
      tokenhubEmbeddings: false,
    },
  };
}

export async function saveSettings(
  session: AuthSession | null,
  input: { settings: AppSettings; reason: string },
) {
  const res = await invoke(session, "PUT", "/v1/settings", input);
  if (!res.settings) throw new AdminApiError(500, "INTERNAL", "设置保存失败");
  return {
    settings: res.settings,
    categories: res.categories ?? [],
    capabilities: res.capabilities ?? {
      cloudbaseAi: false,
      campusIds: false,
      im: false,
      tokenhubEmbeddings: false,
    },
  };
}

export async function patchFeatureFlag(
  session: AuthSession | null,
  key: string,
  enabled: boolean,
  reason: string,
  schoolId?: string | null,
) {
  await invoke(session, "PATCH", `/v1/feature-flags/${key}`, {
    enabled,
    reason,
    schoolId: schoolId ?? null,
  });
}

export type { DealCaseItem } from "@dormdeal/contracts";
export async function fetchDealCases(session: AuthSession | null) {
  return asList<DealCaseItem>(await invoke(session, "GET", "/v1/deal-cases"));
}
export async function resolveDealCase(
  session: AuthSession | null,
  id: string,
  decision: "cancel" | "complete",
  expectedVersion: number,
  reason: string,
) {
  return invoke(session, "POST", `/v1/deal-cases/${encodeURIComponent(id)}/resolve`, {
    decision,
    expectedVersion,
    reason,
  });
}
