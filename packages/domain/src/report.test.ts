import { describe, expect, it } from "vitest";

import { MemoryReportStore, createReport } from "./report.js";

describe("createReport", () => {
  it("creates a pending report and deduplicates active ones", async () => {
    const store = new MemoryReportStore();
    store.existingTargets.add("listing:lst_1");
    const first = await createReport({
      reporterId: "usr_1",
      body: { targetType: "listing", targetId: "lst_1", reason: "spam", detail: "刷屏广告" },
      store,
      nextId: () => "rpt_1",
    });
    expect(first).toEqual({
      ok: true,
      data: { reportId: "rpt_1", status: "pending", deduplicated: false },
    });
    const second = await createReport({
      reporterId: "usr_1",
      body: { targetType: "listing", targetId: "lst_1", reason: "fraud" },
      store,
      nextId: () => "rpt_2",
    });
    expect(second).toEqual({
      ok: true,
      data: { reportId: "rpt_1", status: "pending", deduplicated: true },
    });
    expect(store.rows).toHaveLength(1);
  });

  it("rejects unknown targets", async () => {
    const store = new MemoryReportStore();
    const result = await createReport({
      reporterId: "usr_1",
      body: { targetType: "listing", targetId: "lst_missing", reason: "other" },
      store,
    });
    expect(result).toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" });
  });
});
