import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { trackProtocolErrors } = require("../scripts/e2e-connection.cjs") as {
  trackProtocolErrors: (app: unknown, errors: string[]) => unknown;
};

describe("release E2E connection diagnostics", () => {
  it("records protocol errors for any connected automator session", () => {
    const connection = new EventEmitter();
    const app = { connection };
    const errors: string[] = [];

    expect(trackProtocolErrors(app, errors)).toBe(app);
    connection.emit("error", { code: "PAGE_RPC_FAILED" });

    expect(errors).toEqual(['{"code":"PAGE_RPC_FAILED"}']);
  });

  it("fails closed when a session cannot expose protocol errors", () => {
    expect(() => trackProtocolErrors({}, [])).toThrow("protocol_error_channel_unavailable");
  });
});
