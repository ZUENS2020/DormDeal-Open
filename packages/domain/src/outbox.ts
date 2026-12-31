export type OutboxStatus = "pending" | "processing" | "retry_wait" | "done" | "dead_letter";

export type OutboxEvent = {
  eventId: string;
  status: OutboxStatus;
  attempt: number;
  availableAt: number;
  lockedUntil: number | null;
  lockedBy: string | null;
};

export const OUTBOX_MAX_ATTEMPTS = 8;
export const OUTBOX_LEASE_MS = 5 * 60 * 1000;

export function backoffMs(attempt: number): number {
  const exp = Math.min(attempt, 8);
  return Math.min(30_000 * 2 ** Math.max(exp - 1, 0), 30 * 60 * 1000);
}

export function canClaim(event: OutboxEvent, now: number): boolean {
  if (event.status === "pending" && event.availableAt <= now) return true;
  if (event.status === "retry_wait" && event.availableAt <= now) return true;
  return false;
}

export function applyClaim(event: OutboxEvent, now: number, workerId: string): OutboxEvent {
  return {
    ...event,
    status: "processing",
    attempt: event.attempt + 1,
    lockedUntil: now + OUTBOX_LEASE_MS,
    lockedBy: workerId,
  };
}

export function reclaimExpired(event: OutboxEvent, now: number): OutboxEvent {
  if (event.status !== "processing" || event.lockedUntil === null || event.lockedUntil > now) {
    return event;
  }
  if (event.attempt >= OUTBOX_MAX_ATTEMPTS) {
    return { ...event, status: "dead_letter", lockedUntil: null, lockedBy: null };
  }
  return {
    ...event,
    status: "retry_wait",
    availableAt: now + backoffMs(event.attempt),
    lockedUntil: null,
    lockedBy: null,
  };
}

export class MemoryOutboxStore {
  private readonly events = new Map<string, OutboxEvent>();
  private chain: Promise<void> = Promise.resolve();

  seed(event: OutboxEvent): void {
    this.events.set(event.eventId, { ...event });
  }

  get(eventId: string): OutboxEvent | undefined {
    const row = this.events.get(eventId);
    return row ? { ...row } : undefined;
  }

  async claim(eventId: string, workerId: string, now: number): Promise<boolean> {
    const result = await new Promise<boolean>((resolve, reject) => {
      this.chain = this.chain.then(() => {
        const current = this.events.get(eventId);
        if (!current || !canClaim(current, now)) {
          resolve(false);
          return;
        }
        this.events.set(eventId, applyClaim(current, now, workerId));
        resolve(true);
      }, reject);
    });
    return result;
  }

  reclaim(now: number): number {
    let n = 0;
    for (const [id, event] of this.events) {
      const next = reclaimExpired(event, now);
      if (next !== event) {
        this.events.set(id, next);
        n += 1;
      }
    }
    return n;
  }
}

export class MemoryConsumerReceipts {
  private readonly keys = new Set<string>();

  consumeOnce(eventId: string, consumerId: string): boolean {
    const key = `${eventId}:${consumerId}`;
    if (this.keys.has(key)) return false;
    this.keys.add(key);
    return true;
  }

  release(eventId: string, consumerId: string): void {
    this.keys.delete(`${eventId}:${consumerId}`);
  }
}
