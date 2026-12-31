import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("../services/runtime", () => ({ api: { request } }));

import { createReport } from "../services/report-gateway";

describe("report gateway", () => {
  beforeEach(() => request.mockReset());

  it("submits report.create", async () => {
    request.mockResolvedValue({ reportId: "rpt_1", status: "pending", deduplicated: false });
    await createReport({ targetType: "listing", targetId: "lst_1", reason: "spam" });
    expect(request).toHaveBeenCalledWith(
      "report.create",
      { targetType: "listing", targetId: "lst_1", reason: "spam" },
      expect.objectContaining({ decode: expect.any(Function) }),
    );
  });
});
