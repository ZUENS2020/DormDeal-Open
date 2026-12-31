import { z } from "zod";

import { ERROR_CODES, type ErrorCode } from "./error-codes.js";

export const AdminErrorBodySchema = z.object({
  ok: z.literal(false),
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    details: z.unknown().optional(),
  }),
  meta: z.object({
    requestId: z.string(),
  }),
});

export type AdminErrorBody = z.infer<typeof AdminErrorBodySchema>;

export const CursorPageQuerySchema = z.object({
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.string().optional(),
});

export type CursorPageQuery = z.infer<typeof CursorPageQuerySchema>;

export const ADMIN_LIST_FILTER_WHITELIST = {
  "/v1/moderation/content": ["status", "schoolId", "targetType", "q", "ownerId"],
  "/v1/moderation/identities": ["status", "schoolId"],
  "/v1/reports": ["status", "targetType", "schoolId", "reporterId", "targetId", "q"],
  "/v1/users": ["status", "schoolId", "campusStatus", "q"],
  "/v1/listings": ["status", "schoolId", "targetType", "q", "ownerId"],
  "/v1/chats": ["listingId", "wantedId", "userId", "targetType", "q"],
  "/v1/jobs": ["status", "type"],
  "/v1/audit-logs": ["actorId", "targetType", "targetId", "action"],
  "/v1/schools": ["status"],
} as const;

export const ADMIN_LIST_SORT_WHITELIST = ["created_at", "updated_at", "id"] as const;

export type AdminErrorCode = ErrorCode;

export const ADMIN_ROUTES = [
  "GET /health",
  "GET /v1/me",
  "GET /v1/dashboard",
  "GET /v1/moderation/content",
  "GET /v1/moderation/content/:id",
  "POST /v1/moderation/content/:id/decision",
  "GET /v1/moderation/identities",
  "POST /v1/moderation/identities/:id/decision",
  "GET /v1/reports",
  "POST /v1/reports/:id/decision",
  "GET /v1/users",
  "GET /v1/users/:id",
  "POST /v1/users/:id/status",
  "GET /v1/listings",
  "GET /v1/chats",
  "GET /v1/chats/:id/messages",
  "POST /v1/users/:id/campus-name",
  "GET /v1/deal-cases",
  "POST /v1/deal-cases/:id/resolve",
  "GET /v1/jobs",
  "POST /v1/jobs/:id/retry",
  "GET /v1/audit-logs",
  "GET /v1/schools",
  "GET /v1/schools/:id/catalog",
  "PUT /v1/schools/:id/places",
  "POST /v1/schools/:id/providers",
  "GET /v1/settings",
  "PUT /v1/settings",
  "PATCH /v1/feature-flags/:key",
] as const;
