import { randomUUID } from "node:crypto";

const MAX_LOCK_OWNER_LENGTH = 64;

/** Give every invocation its own lease owner, even when the logical worker name repeats. */
export function createWorkerLeaseOwner(workerId = "worker", invocationId = randomUUID()): string {
  const suffix = `:${invocationId.slice(-(MAX_LOCK_OWNER_LENGTH - 1))}`;
  const prefixLength = Math.max(0, MAX_LOCK_OWNER_LENGTH - suffix.length);
  return `${workerId.slice(0, prefixLength)}${suffix}`;
}
