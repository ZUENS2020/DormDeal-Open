import { describe, expect, it } from "vitest";

import { MemoryIdempotencyStore } from "./idempotency.js";

describe("idempotency store", () => {
  it("replays the first response for the same key", () => {
    const store = new MemoryIdempotencyStore();
    store.put({
      scope: "listing.publish",
      actorId: "usr_1",
      key: "idem_1",
      requestHash: "abc",
      responseJson: "{\"ok\":true}",
      expiresAt: 1000,
    });
    const replay = store.lookup("listing.publish", "usr_1", "idem_1", "abc", 10);
    expect(replay.kind).toBe("replay");
    const conflict = store.lookup("listing.publish", "usr_1", "idem_1", "other", 10);
    expect(conflict.kind).toBe("conflict");
  });
});
