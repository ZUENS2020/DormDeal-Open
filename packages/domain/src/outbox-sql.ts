export const SQL_CLAIM_OUTBOX = `
UPDATE outbox_events
SET
  status = 'processing',
  attempt = attempt + 1,
  locked_until = DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL 5 MINUTE),
  locked_by = ?
WHERE status IN ('pending', 'retry_wait')
  AND available_at <= CURRENT_TIMESTAMP(3)
ORDER BY available_at ASC, id ASC
LIMIT 1
`.trim();

/** Deadlock victims roll back this one autocommit statement. Never retry a lost response. */
export async function claimNextOutbox(
  run: (sql: string, params?: unknown[]) => Promise<unknown>,
  workerId: string,
): Promise<unknown> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await run(SQL_CLAIM_OUTBOX, [workerId]);
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      if (attempt >= 3 || (code !== "ER_LOCK_DEADLOCK" && code !== 1213 && code !== "1213"))
        throw error;
    }
  }
}

export const SQL_RECLAIM_EXPIRED_LOCKS = `
UPDATE outbox_events
SET
  status = CASE WHEN attempt >= 8 THEN 'dead_letter' ELSE 'retry_wait' END,
  available_at = CASE
    WHEN attempt >= 8 THEN available_at
    ELSE DATE_ADD(CURRENT_TIMESTAMP(3), INTERVAL LEAST(1800, 30 * POW(2, GREATEST(attempt - 1, 0))) SECOND)
  END,
  locked_until = NULL,
  locked_by = NULL
WHERE status = 'processing'
  AND locked_until < CURRENT_TIMESTAMP(3)
`.trim();

export const SQL_LIST_CLAIMED = `
SELECT id, event_type, aggregate_id, payload
FROM outbox_events
WHERE locked_by = ? AND status = 'processing'
ORDER BY available_at ASC
LIMIT 20
`.trim();

export const SQL_COUNT_OUTBOX_DEPTH = `
SELECT status, COUNT(*) AS n
FROM outbox_events
WHERE status IN ('pending', 'retry_wait', 'processing')
GROUP BY status
`.trim();

export const SQL_COUNT_OUTBOX_DEAD_LETTER = `
SELECT 'dead_letter' AS status, COUNT(*) AS n
FROM outbox_events
WHERE status = 'dead_letter'
`.trim();

export const SQL_MARK_OUTBOX_DONE = `
UPDATE outbox_events
SET status = 'done', locked_until = NULL, locked_by = NULL
WHERE id = ?
`.trim();

export const SQL_OUTBOX_OLDEST_AGE_SECONDS = `
SELECT COALESCE(TIMESTAMPDIFF(SECOND, MIN(available_at), CURRENT_TIMESTAMP), 0) AS age_seconds
FROM outbox_events
WHERE status IN ('pending', 'retry_wait', 'processing')
`.trim();
