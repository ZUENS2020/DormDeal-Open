import { describe, expect, it } from "vitest";

import { AdminErrorBodySchema, CursorPageQuerySchema } from "@dormdeal/contracts";

describe("admin contracts", () => {
  it("accepts a standard error body", () => {
    const parsed = AdminErrorBodySchema.parse({
      ok: false,
      error: { code: "UNAUTHENTICATED", message: "请先登录" },
      meta: { requestId: "req_1" },
    });
    expect(parsed.error.code).toBe("UNAUTHENTICATED");
  });

  it("parses cursor paging", () => {
    const parsed = CursorPageQuerySchema.parse({ cursor: "abc", limit: "10" });
    expect(parsed.limit).toBe(10);
  });
});
