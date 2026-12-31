import { describe, expect, it } from "vitest";

import { extractOutboxMetrics, oldestOutboxAge } from "./outbox-metrics.js";

describe("outbox metric extraction", () => {
  it("excludes dead-letter rows from queue depth while reporting them separately", () => {
    expect(
      extractOutboxMetrics({
        data: {
          executeResultList: [
            { status: "pending", n: 3 },
            { status: "processing", n: "2" },
            { status: "dead_letter", n: 1 },
          ],
        },
      }),
    ).toEqual({ depth: 5, deadLetter: 1 });
  });

  it("does not treat an in-flight-only depth query as dead letters", () => {
    expect(
      extractOutboxMetrics({
        data: [
          { status: "pending", n: 2 },
          { status: "processing", n: 1 },
        ],
      }),
    ).toEqual({ depth: 3, deadLetter: 0 });
  });

  it("reads a dedicated dead-letter count even when the depth query has none", () => {
    expect(
      extractOutboxMetrics(
        { data: [{ status: "pending", n: 2 }] },
        { data: [{ status: "dead_letter", n: 4 }] },
      ),
    ).toEqual({ depth: 2, deadLetter: 4 });
  });

  it("reads a COUNT(*) dead-letter row that only has n", () => {
    expect(extractOutboxMetrics({ data: [] }, { n: "6" })).toEqual({ depth: 0, deadLetter: 6 });
  });

  it("reads the oldest non-dead-letter age", () => {
    expect(
      oldestOutboxAge({
        data: [
          { status: "dead_letter", age_seconds: "999" },
          { status: "pending", age_seconds: "301" },
        ],
      }),
    ).toBe(301);
  });

  it("reads oldest age from a SQL row without status", () => {
    expect(oldestOutboxAge({ data: [{ age_seconds: "12" }] })).toBe(12);
  });
});
