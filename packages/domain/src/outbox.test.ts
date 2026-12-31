import { describe, expect, it } from "vitest";

import { MemoryConsumerReceipts, MemoryOutboxStore, type OutboxEvent } from "./outbox.js";

function pending(eventId: string): OutboxEvent {
  return {
    eventId,
    status: "pending",
    attempt: 0,
    availableAt: 0,
    lockedUntil: null,
    lockedBy: null,
  };
}

describe("outbox claim", () => {
  it("allows only one concurrent claim for the same event_id", async () => {
    const store = new MemoryOutboxStore();
    store.seed(pending("evt_1"));
    const now = 1_000;
    const results = await Promise.all([
      store.claim("evt_1", "worker-a", now),
      store.claim("evt_1", "worker-b", now),
      store.claim("evt_1", "cron", now),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    expect(store.get("evt_1")?.status).toBe("processing");
  });

  it("reclaims expired leases into retry_wait", () => {
    const store = new MemoryOutboxStore();
    store.seed({
      eventId: "evt_2",
      status: "processing",
      attempt: 1,
      availableAt: 0,
      lockedUntil: 10,
      lockedBy: "worker-a",
    });
    expect(store.reclaim(11)).toBe(1);
    expect(store.get("evt_2")?.status).toBe("retry_wait");
  });
});

describe("consumer receipts", () => {
  it("can release a failed delivery so the same warm worker may retry", () => {
    const receipts = new MemoryConsumerReceipts();
    expect(receipts.consumeOnce("evt_1", "worker")).toBe(true);
    expect(receipts.consumeOnce("evt_1", "worker")).toBe(false);
    receipts.release("evt_1", "worker");
    expect(receipts.consumeOnce("evt_1", "worker")).toBe(true);
  });
});
