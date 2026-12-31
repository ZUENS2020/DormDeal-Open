import type { SessionState } from "../stores/session";

export type SessionWaitResult = "ready" | "error" | "timeout";

type SessionLike = {
  getState(): SessionState;
  refresh(): Promise<void>;
  subscribe(listener: (state: SessionState) => void): () => void;
};

/**
 * Wait until session bootstrap settles. Kick refresh when still anonymous.
 * Never leaves callers hanging forever on error/anonymous.
 */
export function waitForSessionReady(
  store: SessionLike,
  timeoutMs = 12_000,
): Promise<SessionWaitResult> {
  const current = store.getState().status;
  if (current === "ready") return Promise.resolve("ready");
  if (current === "error") return Promise.resolve("error");
  if (current === "anonymous") void store.refresh();

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: SessionWaitResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      unsubscribe();
      resolve(result);
    };
    const timer = setTimeout(() => finish("timeout"), timeoutMs);
    const unsubscribe = store.subscribe((state) => {
      if (state.status === "ready") finish("ready");
      else if (state.status === "error") finish("error");
    });
  });
}

export function sessionWaitErrorMessage(result: SessionWaitResult, errorMessage?: string | null): string {
  if (result === "error") return errorMessage?.trim() || "登录失败，请重试";
  if (result === "timeout") return "登录超时，请下拉重试";
  return "";
}
