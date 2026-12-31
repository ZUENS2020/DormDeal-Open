import { afterAll, describe, expect, inject, it } from "vitest";

import { sqlAffected, sqlField, sqlRows } from "../../cloudfunctions/runtime/sql-result.js";
import {
  createMysqlTestClient,
  createSqlExecutor,
  withConnection,
  withTransaction,
} from "./support/client.js";
import { createRaceBarrier } from "./support/race.js";

const pool = createMysqlTestClient(inject("mysqlDatabase"));
const execute = createSqlExecutor(pool);

afterAll(async () => pool.end());

describe("real MySQL runtime mapping", () => {
  it("preserves DECIMAL, JSON, and UTC DATETIME values", async () => {
    const timestamp = new Date("2026-09-22T06:07:08.123Z");

    await withConnection(pool, async (connection) => {
      const connectionExecute = createSqlExecutor(connection);
      await connectionExecute(
        "CREATE TEMPORARY TABLE runtime_mapping (amount DECIMAL(12,2), payload JSON, happened_at DATETIME(3))",
      );
      const inserted = await connectionExecute(
        "INSERT INTO runtime_mapping (amount, payload, happened_at) VALUES (?, ?, ?)",
        ["123.45", JSON.stringify({ amount: "123.45", nested: { ok: true } }), timestamp],
      );
      expect(sqlAffected(inserted)).toBe(1);

      const selected = sqlRows(
        await connectionExecute("SELECT amount, payload, happened_at FROM runtime_mapping"),
      );
      expect(selected).toHaveLength(1);
      expect(sqlField(selected[0]!, "amount")).toBe("123.45");
      expect(sqlField(selected[0]!, "payload")).toEqual({
        amount: "123.45",
        nested: { ok: true },
      });
      expect(sqlField(selected[0]!, "happened_at")).toEqual(timestamp);
    });
  });

  it("rolls back failed transactions and releases the connection", async () => {
    const id = `rollback_${Date.now()}`;

    await expect(
      withTransaction(pool, async (connection) => {
        await connection.execute(
          "INSERT INTO schema_migrations (version, applied_at) VALUES (?, CURRENT_TIMESTAMP(3))",
          [id],
        );
        throw new Error("force rollback");
      }),
    ).rejects.toThrow("force rollback");

    const rows = sqlRows(
      await execute("SELECT version FROM schema_migrations WHERE version = ?", [id]),
    );
    expect(rows).toHaveLength(0);
  });
});

describe("race barrier", () => {
  it("releases every participant only after all have arrived", async () => {
    const barrier = createRaceBarrier(3);
    const events: string[] = [];

    const participant = async (name: string) => {
      events.push(`${name}:arrived`);
      await barrier.arrive();
      events.push(`${name}:released`);
    };

    await Promise.all([participant("a"), participant("b"), participant("c")]);
    expect(events.slice(0, 3).every((event) => event.endsWith(":arrived"))).toBe(true);
    expect(events.slice(3).every((event) => event.endsWith(":released"))).toBe(true);
  });
});
