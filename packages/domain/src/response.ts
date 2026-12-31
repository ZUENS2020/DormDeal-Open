import {
  ERROR_MESSAGES,
  type ErrorCode,
  type MiniappRequest,
  type MiniappResponse,
} from "@dormdeal/contracts";

export function ok<T>(requestId: string, data: T, nextCursor?: string): MiniappResponse<T> {
  return {
    ok: true,
    data,
    meta: nextCursor ? { requestId, nextCursor } : { requestId },
  };
}

export function fail(
  requestId: string,
  code: ErrorCode,
  details?: unknown,
  message?: string,
): MiniappResponse<never> {
  return {
    ok: false,
    error: {
      code,
      message: message ?? ERROR_MESSAGES[code],
      ...(details === undefined ? {} : { details }),
    },
    meta: { requestId },
  };
}

export function domainFail(
  requestId: string,
  result: { ok: false; code: ErrorCode; details?: unknown },
): MiniappResponse<never> {
  return fail(requestId, result.code, result.details);
}

export function requestIdOf(req: MiniappRequest, fallback: string): string {
  return req.requestId || fallback;
}
