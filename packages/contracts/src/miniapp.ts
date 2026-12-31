import { z } from "zod";

import { ERROR_CODES, type ErrorCode } from "./error-codes.js";

export const MiniappRequestSchema = z.object({
  action: z.string().min(1),
  requestId: z.string().min(1),
  idempotencyKey: z.string().min(1).optional(),
  input: z.unknown().optional(),
});

export type MiniappRequest<T = unknown> = {
  action: string;
  requestId: string;
  idempotencyKey?: string;
  input: T;
};

export const MiniappErrorBodySchema = z.object({
  code: z.enum(ERROR_CODES),
  message: z.string(),
  details: z.unknown().optional(),
});

export const MiniappSuccessSchema = z.object({
  ok: z.literal(true),
  data: z.unknown(),
  meta: z.object({
    requestId: z.string(),
    nextCursor: z.string().optional(),
  }),
});

export const MiniappFailureSchema = z.object({
  ok: z.literal(false),
  error: MiniappErrorBodySchema,
  meta: z.object({
    requestId: z.string(),
  }),
});

export const MiniappResponseSchema = z.discriminatedUnion("ok", [
  MiniappSuccessSchema,
  MiniappFailureSchema,
]);

export type MiniappResponse<T = unknown> =
  | { ok: true; data: T; meta: { requestId: string; nextCursor?: string } }
  | {
      ok: false;
      error: { code: ErrorCode; message: string; details?: unknown };
      meta: { requestId: string };
    };

export function parseMiniappRequest(value: unknown): MiniappRequest {
  const parsed = MiniappRequestSchema.parse(value);
  return {
    action: parsed.action,
    requestId: parsed.requestId,
    idempotencyKey: parsed.idempotencyKey,
    input: parsed.input ?? {},
  };
}
