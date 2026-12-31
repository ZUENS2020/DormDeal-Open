import cloud from "wx-server-sdk";
import { logJson } from "@dormdeal/shared";

/**
 * Fire-and-forget: wake worker so AI extract / moderation outbox do not wait
 * for the next timer tick (currently up to ~1 minute).
 */
export function kickWorker(reason: string): void {
  const workerId = `kick_${reason}_${Date.now().toString(36)}`.slice(0, 48);
  void cloud
    .callFunction({ name: "worker", data: { workerId } })
    .then(() => {
      logJson("info", "kick-worker", { service: "miniapp-api", reason, workerId });
    })
    .catch((error: unknown) => {
      logJson("warn", "kick-worker-failed", {
        service: "miniapp-api",
        reason,
        message: error instanceof Error ? error.message.slice(0, 120) : "unknown",
      });
    });
}
