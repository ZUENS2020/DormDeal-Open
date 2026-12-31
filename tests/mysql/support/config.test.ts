import { describe, expect, it } from "vitest";

import { createMysqlTestDatabaseName, parseMysqlTestConfig } from "./config.js";

describe("MySQL integration safety config", () => {
  it("rejects remote hosts by default", () => {
    expect(() => parseMysqlTestConfig({ DORMDEAL_MYSQL_HOST: "staging-db.example.com" })).toThrow(
      /refusing non-loopback MySQL host/i,
    );
  });

  it("allows a remote host only with the explicit test escape hatch", () => {
    expect(
      parseMysqlTestConfig({
        DORMDEAL_MYSQL_HOST: "mysql",
        DORMDEAL_MYSQL_ALLOW_REMOTE_TEST_HOST: "1",
      }).host,
    ).toBe("mysql");
  });

  it("generates unique identifier-safe database names", () => {
    const first = createMysqlTestDatabaseName(123, 1_700_000_000_000, "a1b2c3");
    const second = createMysqlTestDatabaseName(123, 1_700_000_000_001, "d4e5f6");

    expect(first).toMatch(/^dormdeal_test_[a-z0-9_]+$/);
    expect(second).toMatch(/^dormdeal_test_[a-z0-9_]+$/);
    expect(first).not.toBe(second);
  });
});
