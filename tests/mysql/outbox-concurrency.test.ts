import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";

import {
  claimNextOutbox,
  SQL_LIST_CLAIMED,
  SQL_RECLAIM_EXPIRED_LOCKS,
} from "../../packages/domain/src/outbox-sql.js";
import { sqlField, sqlRows } from "../../cloudfunctions/runtime/sql-result.js";
import { createMysqlTestClient, createSqlExecutor, withConnection } from "./support/client.js";
import { createOutboxFixture, fixtureId } from "./support/fixtures.js";
import { createRaceBarrier } from "./support/race.js";
import { createWorkerLeaseOwner } from "../../cloudfunctions/worker/src/worker-id.js";

const pool = createMysqlTestClient(inject("mysqlDatabase"));
const execute = createSqlExecutor(pool);

afterAll(async () => pool.end());

beforeEach(async () => {
  await execute("DELETE FROM outbox_events");
});

async function claim(workerId: string): Promise<Record<string, unknown>[]> {
  return withConnection(pool, async (connection) => {
    const connectionExecute = createSqlExecutor(connection);
    await claimNextOutbox(connectionExecute, workerId);
    return sqlRows(await connectionExecute(SQL_LIST_CLAIMED, [workerId]));
  });
}

describe("Outbox concurrency on real MySQL", () => {
  it("never returns one event to two workers under repeated claim races", async () => {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const eventIds = await Promise.all(
        Array.from({ length: 6 }, () => createOutboxFixture(execute)),
      );
      const barrier = createRaceBarrier(6);
      const race = async (workerId: string) => {
        await barrier.arrive();
        return claim(workerId);
      };
      const claimed = (
        await Promise.all(
          Array.from({ length: 6 }, (_, index) => race(`worker_${iteration}_${index}`)),
        )
      ).flat();
      const claimedIds = claimed.map((row) => String(sqlField(row, "id")));
      expect(new Set(claimedIds).size).toBe(claimedIds.length);
      expect(claimedIds.sort()).toEqual(eventIds.sort());
    }
  });

  it("does not return a previous invocation's active lease to the same logical worker", async () => {
    const oldEventId = await createOutboxFixture(execute);
    const newEventId = await createOutboxFixture(execute);
    const oldOwner = createWorkerLeaseOwner("worker", "old-invocation");
    const newOwner = createWorkerLeaseOwner("worker", "new-invocation");
    await execute(
      "UPDATE outbox_events SET status = 'processing', locked_by = ?, locked_until = DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 5 MINUTE) WHERE id = ?",
      [oldOwner, oldEventId],
    );

    const rows = await claim(newOwner);

    expect(rows.map((row) => sqlField(row, "id"))).toEqual([newEventId]);
  });

  it("claims by available_at then id and records lease metadata", async () => {
    const suffix = fixtureId("order").slice(-12);
    const availableAt = new Date(Date.now() - 60_000);
    const ids = [`ob_a_${suffix}`, `ob_b_${suffix}`, `ob_c_${suffix}`];
    for (const id of [...ids].reverse()) {
      await createOutboxFixture(execute, { id, availableAt });
    }

    for (const [index, expectedId] of ids.entries()) {
      const workerId = `ordered_worker_${index}`;
      const rows = await claim(workerId);
      expect(rows.map((row) => sqlField(row, "id"))).toContain(expectedId);
      const stored = sqlRows(
        await execute(
          "SELECT status, attempt, locked_by, locked_until FROM outbox_events WHERE id = ?",
          [expectedId],
        ),
      )[0]!;
      expect(stored).toMatchObject({ status: "processing", attempt: 1, locked_by: workerId });
      expect(sqlField(stored, "locked_until")).toBeInstanceOf(Date);
      expect((sqlField(stored, "locked_until") as Date).getTime()).toBeGreaterThan(Date.now());
    }
  });

  it("retries expired leases below the limit and dead-letters the limit attempt", async () => {
    const retryId = await createOutboxFixture(execute);
    const deadId = await createOutboxFixture(execute);
    await execute(
      "UPDATE outbox_events SET status = 'processing', attempt = 3, locked_by = 'stale', locked_until = DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE id = ?",
      [retryId],
    );
    await execute(
      "UPDATE outbox_events SET status = 'processing', attempt = 8, locked_by = 'stale', locked_until = DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL 1 SECOND) WHERE id = ?",
      [deadId],
    );

    await execute(SQL_RECLAIM_EXPIRED_LOCKS);
    const retry = sqlRows(
      await execute(
        "SELECT status, available_at, locked_by, locked_until FROM outbox_events WHERE id = ?",
        [retryId],
      ),
    )[0]!;
    expect(retry).toMatchObject({ status: "retry_wait", locked_by: null, locked_until: null });
    expect((sqlField(retry, "available_at") as Date).getTime()).toBeGreaterThan(Date.now());

    const dead = sqlRows(
      await execute("SELECT status, locked_by, locked_until FROM outbox_events WHERE id = ?", [
        deadId,
      ]),
    )[0]!;
    expect(dead).toMatchObject({ status: "dead_letter", locked_by: null, locked_until: null });
    await claim("dead_letter_probe");
    const stillDead = sqlRows(
      await execute("SELECT status, attempt, locked_by FROM outbox_events WHERE id = ?", [deadId]),
    )[0]!;
    expect(stillDead).toMatchObject({ status: "dead_letter", attempt: 8, locked_by: null });
  });
});
