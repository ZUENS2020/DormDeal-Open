import { describe, expect, inject, it } from "vitest";

import { connectMysqlTestClient } from "./support/client.js";

describe("real MySQL smoke", () => {
  it("connects to the pinned MySQL 8 service", async () => {
    const client = await connectMysqlTestClient(inject("mysqlDatabase"));
    try {
      const [result] = await client.query("SELECT VERSION() AS version");
      const rows = result as Array<{ version: string }>;

      expect(rows[0]?.version).toMatch(/^8\.4\./);
    } finally {
      await client.end();
    }
  });
});
