import { ERROR_MESSAGES, type ErrorCode } from "@dormdeal/contracts";

export type ClientErrorCode = ErrorCode | "OFFLINE" | "NETWORK" | "TIMEOUT" | "INVALID_RESPONSE";
const LOCAL_MESSAGES = {
  OFFLINE: "网络已断开，请检查网络后重试",
  NETWORK: "连接失败，请稍后重试",
  TIMEOUT: "连接超时，请稍后重试",
  INVALID_RESPONSE: "服务响应异常，请稍后再试",
};
const INPUT_FIELDS = [
  "title",
  "description",
  "price",
  "media",
  "condition",
  "categoryId",
  "campusCode",
  "maxPrice",
  "meetupSpotId",
] as const;

export class ApiError extends Error {
  readonly retryable: boolean;
  constructor(
    readonly code: ClientErrorCode,
    readonly requestId?: string,
    readonly field?: string,
  ) {
    super(
      code in LOCAL_MESSAGES
        ? LOCAL_MESSAGES[code as keyof typeof LOCAL_MESSAGES]
        : ERROR_MESSAGES[code as ErrorCode],
    );
    this.name = "ApiError";
    this.retryable =
      ["OFFLINE", "NETWORK", "TIMEOUT", "INTERNAL", "RATE_LIMITED"].indexOf(code) >= 0;
  }
}

export function inputFieldFromDetails(details: unknown): string | undefined {
  if (!details || typeof details !== "object" || Array.isArray(details)) return undefined;
  const field = (details as { field?: unknown }).field;
  return typeof field === "string" && (INPUT_FIELDS as readonly string[]).includes(field)
    ? field
    : undefined;
}

export function toApiError(error: unknown, requestId?: string): ApiError {
  // Never pass provider messages, details or identity information into the UI/logs.
  return error instanceof ApiError ? error : new ApiError("NETWORK", requestId);
}
