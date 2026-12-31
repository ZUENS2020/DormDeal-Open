import { expect, it, vi } from "vitest";
import { claimNextOutbox, SQL_CLAIM_OUTBOX } from "./outbox-sql.js";
it("retries only explicitly rolled-back deadlock victims with a bound", async () => {
  const run = vi
    .fn()
    .mockRejectedValueOnce({ code: "ER_LOCK_DEADLOCK" })
    .mockResolvedValue({ affectedRows: 1 });
  await expect(claimNextOutbox(run, "owner")).resolves.toEqual({ affectedRows: 1 });
  expect(run).toHaveBeenCalledTimes(2);
  expect(run).toHaveBeenLastCalledWith(SQL_CLAIM_OUTBOX, ["owner"]);
  const unavailable = vi.fn().mockRejectedValue(new Error("response_lost"));
  await expect(claimNextOutbox(unavailable, "owner")).rejects.toThrow("response_lost");
  expect(unavailable).toHaveBeenCalledTimes(1);
  const deadlocked = vi.fn().mockRejectedValue({ code: 1213 });
  await expect(claimNextOutbox(deadlocked, "owner")).rejects.toEqual({ code: 1213 });
  expect(deadlocked).toHaveBeenCalledTimes(4);
});
