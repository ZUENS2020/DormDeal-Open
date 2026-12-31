import {
  MiniappResponseSchema,
  type MiniappAction,
  type MiniappRequest,
} from "@dormdeal/contracts";
import { ApiError, inputFieldFromDetails, toApiError } from "./errors";

export type Transport = (request: MiniappRequest) => Promise<unknown>;
export interface RequestOptions<T> {
  decode: (data: unknown) => T;
  idempotencyKey?: string;
}
export interface ApiClientOptions {
  transport: Transport;
  isOffline?: () => boolean;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  requestId?: () => string;
}
let sequence = 0;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

function withTimeout<T>(work: () => Promise<T>, ms: number, requestId: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new ApiError("TIMEOUT", requestId)), ms);
    Promise.resolve()
      .then(work)
      .then(
        (result) => {
          clearTimeout(timer);
          resolve(result);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        },
      );
  });
}

export function createApiClient(config: ApiClientOptions) {
  const timeout = config.timeoutMs ?? 8000;
  const retries = config.maxRetries ?? 1;
  const retryDelay = config.retryDelayMs ?? 400;
  if (
    !Number.isFinite(timeout) ||
    timeout <= 0 ||
    !Number.isInteger(retries) ||
    retries < 0 ||
    retries > 3 ||
    !Number.isFinite(retryDelay) ||
    retryDelay < 0
  ) {
    throw new Error("Invalid API timeout/retry configuration");
  }
  return {
    async request<T>(
      action: MiniappAction,
      input: unknown,
      options: RequestOptions<T>,
    ): Promise<T> {
      const requestId =
        config.requestId?.() ?? `req_${Date.now().toString(36)}_${(++sequence).toString(36)}`;
      const request: MiniappRequest = { action, input, requestId };
      if (options.idempotencyKey) request.idempotencyKey = options.idempotencyKey;
      // Only an implemented read-only action is eligible. Session bootstrap and
      // future commands must not be replayed on ambiguous transport failures.
      const allowedRetries = action === "health.ping" ? retries : 0;
      for (let attempt = 0; ; attempt++) {
        if (config.isOffline?.()) throw new ApiError("OFFLINE", requestId);
        try {
          const raw = await withTimeout(() => config.transport(request), timeout, requestId);
          const parsed = MiniappResponseSchema.safeParse(raw);
          if (!parsed.success) throw new ApiError("INVALID_RESPONSE", requestId);
          const response = parsed.data;
          if (!response.ok) {
            throw new ApiError(
              response.error.code,
              response.meta.requestId || requestId,
              inputFieldFromDetails(response.error.details),
            );
          }
          try {
            return options.decode(response.data);
          } catch {
            throw new ApiError("INVALID_RESPONSE", response.meta.requestId || requestId);
          }
        } catch (error) {
          const failure = toApiError(error, requestId);
          if (
            attempt >= allowedRetries ||
            ["NETWORK", "TIMEOUT", "INTERNAL"].indexOf(failure.code) < 0
          )
            throw failure;
          await delay(retryDelay * Math.pow(2, attempt));
        }
      }
    },
  };
}

export const unavailableTransport: Transport = async () => {
  throw new ApiError("NOT_IMPLEMENTED");
};
