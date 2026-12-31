import { describe, expect, it } from "vitest";

import { logJson, sanitizeLogFields } from "./log.js";

describe("log allowlist", () => {
  it("drops event, context and env", () => {
    const sanitized = sanitizeLogFields({
      requestId: "req_1",
      event: { action: "secret" },
      context: { OPENID: "x" },
      env: { OPENID_HMAC_SECRET: "nope" },
      openid: "should-not-log",
    });
    expect(sanitized).toEqual({ requestId: "req_1" });
    const line = logJson("info", "ok", { requestId: "req_1", event: {} });
    expect(line).not.toContain("event");
  });
});
