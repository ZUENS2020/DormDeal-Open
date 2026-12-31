import { describe, expect, it } from "vitest";

import { createWorkerLeaseOwner } from "./worker-id.js";

describe("worker lease owner", () => {
  it("creates a distinct bounded owner for every invocation", () => {
    const first = createWorkerLeaseOwner("scheduled-worker", "invocation-a");
    const second = createWorkerLeaseOwner("scheduled-worker", "invocation-b");

    expect(first).not.toBe(second);
    expect(first).toBe("scheduled-worker:invocation-a");
    expect(createWorkerLeaseOwner("x".repeat(100), "y".repeat(100))).toHaveLength(64);
  });
});
