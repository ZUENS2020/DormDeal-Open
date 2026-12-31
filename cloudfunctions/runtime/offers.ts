import type {
  ApplyPlanResult,
  DomainPlan,
  ListingRow,
  OfferRecord,
  OfferStatus,
  OfferStore,
  TxStep,
} from "@dormdeal/domain";
import { planExpireOffers, refreshAcceptSiblingSteps, sqlForStep } from "@dormdeal/domain";

import { emitMetric, logJson, METRIC_NAMES } from "@dormdeal/shared";

import { execSql } from "./mysql.js";
import { asMoneyText, sqlAffected, sqlField, sqlRows, asText } from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

/**
 * Two racing guarded `INSERT ... SELECT` creates on the same
 * listing gap can deadlock under InnoDB's default isolation. The victim's
 * single statement is rolled back atomically; since every statement here runs
 * in autocommit, retrying the SAME step is safe (already-applied steps never
 * re-run, and a retried create then loses via the live-offer anti-join guard).
 */
function isDeadlockError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const code = (error as { code?: unknown }).code;
  if (code === "ER_LOCK_DEADLOCK" || code === 1213 || code === "1213") return true;
  const message = (error as { message?: unknown }).message;
  return typeof message === "string" && message.includes("Deadlock found");
}

function asInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return fallback;
}

function asTime(value: unknown): number {
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const normalized = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.\d+)?$/.test(value)
      ? `${value.replace(" ", "T")}Z`
      : value;
    const parsed = Date.parse(normalized);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function asNullableTime(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string" && value.startsWith("1000-01-01")) return null;
  const time = asTime(value);
  return time ? time : null;
}

function datetime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 23).replace("T", " ");
}

const OFFER_COLUMNS =
  "id, listing_id, buyer_id, seller_id, amount, status, version, expires_at, created_at, updated_at";

function offerFromRow(row: Record<string, unknown>): OfferRecord {
  return {
    id: asText(sqlField(row, "id")),
    listingId: asText(sqlField(row, "listing_id")),
    buyerId: asText(sqlField(row, "buyer_id")),
    sellerId: asText(sqlField(row, "seller_id")),
    amount: asMoneyText(sqlField(row, "amount")) ?? "0",
    status: asText(sqlField(row, "status")) as OfferStatus,
    version: asInt(sqlField(row, "version"), 1),
    expiresAt: asNullableTime(sqlField(row, "expires_at")),
    createdAt: asTime(sqlField(row, "created_at")),
    updatedAt: asTime(sqlField(row, "updated_at")),
  };
}

function listingFromRow(row: Record<string, unknown>): ListingRow {
  return {
    id: asText(sqlField(row, "id")),
    sellerId: asText(sqlField(row, "seller_id")),
    status: asText(sqlField(row, "status")) as ListingRow["status"],
    version: asInt(sqlField(row, "version"), 1),
  };
}

/**
 * MySQL OfferStore with the same ordering / CAS / compensation contract as the
 * memory store (see OfferStore in @dormdeal/domain):
 *
 * - steps run in plan order and the listing reserve step is the mutex;
 * - every CAS step and the guarded insert_offer must affect exactly
 *   one row, otherwise the command reports CONFLICT; only an uncommitted
 *   reservation is safely compensated (never an accepted offer/deal);
 * - no multi-statement transaction is used because CloudBase $runSQLRaw
 *   executes single statements; single-row atomicity is enforced by the
 *   WHERE clauses themselves.
 */
export function createMysqlOfferStore(runSql: SqlExecutor = execSql): OfferStore {
  async function releaseUncommitted(reserved: { id: string; version: number }): Promise<void> {
    // Never release a reservation after the winner CAS or deal INSERT committed,
    // including when the driver lost their successful response.
    await runSql(SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION, [reserved.id, reserved.version]);
  }

  async function lose(
    step: TxStep,
    reserved: { id: string; version: number } | null,
  ): Promise<ApplyPlanResult> {
    if (reserved) await releaseUncommitted(reserved);
    return { ok: false, code: "CONFLICT", failed: step };
  }

  return {
    async getOffer(offerId) {
      const rows = sqlRows(
        await runSql(`SELECT ${OFFER_COLUMNS} FROM offers WHERE id = ?`, [offerId]),
      );
      return rows[0] ? offerFromRow(rows[0]) : null;
    },
    async findLiveOffer(listingId, buyerId) {
      const rows = sqlRows(
        await runSql(
          `SELECT ${OFFER_COLUMNS} FROM offers WHERE listing_id = ? AND buyer_id = ? AND status IN ('proposed', 'countered') ORDER BY version DESC, created_at DESC LIMIT 1`,
          [listingId, buyerId],
        ),
      );
      return rows[0] ? offerFromRow(rows[0]) : null;
    },
    async listByListing(listingId) {
      const rows = sqlRows(
        await runSql(
          `SELECT ${OFFER_COLUMNS} FROM offers WHERE listing_id = ? ORDER BY created_at DESC, id DESC`,
          [listingId],
        ),
      );
      return rows.map(offerFromRow);
    },
    async getListing(listingId) {
      const rows = sqlRows(
        await runSql("SELECT id, seller_id, status, version FROM listings WHERE id = ?", [
          listingId,
        ]),
      );
      return rows[0] ? listingFromRow(rows[0]) : null;
    },
    async findDealIdByOffer(offerId) {
      const rows = sqlRows(
        await runSql("SELECT id FROM deals WHERE accepted_offer_id = ? LIMIT 1", [offerId]),
      );
      return rows[0] ? asText(sqlField(rows[0], "id")) || null : null;
    },
    async listExpiredLive(now, limit) {
      const rows = sqlRows(
        await runSql(
          `SELECT ${OFFER_COLUMNS} FROM offers WHERE status IN ('proposed', 'countered') AND NOT (expires_at <=> NULL) AND expires_at <= ? ORDER BY expires_at ASC LIMIT ?`,
          [datetime(now), limit],
        ),
      );
      return rows.map(offerFromRow);
    },
    async applyPlan(plan: DomainPlan): Promise<ApplyPlanResult> {
      let reserved: { id: string; version: number } | null = null;
      let steps = plan.steps;
      let index = 0;
      let retries = 0;
      const skippedRejections = new Set<string>();
      while (index < steps.length) {
        const step = steps[index];
        if (!step) break;
        if (
          step.op === "outbox" &&
          step.eventType === "offer.rejected" &&
          skippedRejections.has(step.aggregateId)
        ) {
          index += 1;
          continue;
        }
        let { sql, params } = sqlForStep(step);
        if (step.op === "update_offer" && step.status === "accepted" && reserved) {
          // A stale invocation must not accept after the orphan reconciler released
          // its lease. Both the offer and listing guard participate in one statement.
          sql =
            "UPDATE offers o JOIN listings l ON l.id = o.listing_id SET o.status = ?, o.version = ? WHERE o.id = ? AND o.version = ? AND l.id = ? AND l.status = 'reserved' AND l.version = ?";
          params = [
            step.status,
            step.version,
            step.id,
            step.version - 1,
            reserved.id,
            reserved.version,
          ];
        }
        let result: unknown;
        let statementSucceeded = false;
        try {
          result = await runSql(sql, params);
          statementSucceeded = true;
          if (
            step.op === "update_listing" &&
            step.status === "reserved" &&
            sqlAffected(result) === 1
          ) {
            reserved = { id: step.id, version: step.version };
            // Create now checks listing active/version in the INSERT statement.
            // Refresh only after this reservation mutex is held so a create that
            // committed after the command snapshot cannot escape rejection.
            const current = sqlRows(
              await runSql(
                `SELECT ${OFFER_COLUMNS} FROM offers WHERE listing_id = ? AND status IN ('proposed', 'countered')`,
                [step.id],
              ),
            ).map(offerFromRow);
            steps = refreshAcceptSiblingSteps({ ...plan, steps }, current).steps;
          }
        } catch (error) {
          if (!statementSucceeded && retries < 3 && isDeadlockError(error)) {
            retries += 1;
            continue;
          }
          if (reserved) {
            try {
              await releaseUncommitted(reserved);
            } catch {
              logJson("error", "offer_reservation_recovery_failed", {
                service: "offer",
                action: "applyPlan",
                aggregateId: reserved.id,
                reason: "compensation_failed",
              });
            }
            logJson("error", "offer_plan_interrupted", {
              service: "offer",
              action: "applyPlan",
              aggregateId: reserved.id,
              reason: "reserved_plan_failed",
            });
            emitMetric(METRIC_NAMES.OFFER_RECOVERY_TOTAL, 1, {
              service: "offer",
              reason: "reserved_plan_failed",
              severity: "high",
            });
          }
          throw error;
        }
        retries = 0;
        if (step.op === "reject_live_offer") {
          if (sqlAffected(result) === 0) skippedRejections.add(step.id);
          index += 1;
          continue;
        }
        if (step.op === "update_listing" || step.op === "update_offer") {
          if (sqlAffected(result) !== 1) return lose(step, reserved);
          if (step.op === "update_listing" && step.status === "reserved") {
            reserved = { id: step.id, version: step.version };
          }
          index += 1;
          continue;
        }
        // insert_offer carries its own locked live-offer anti-join guard: a racing
        // create for the same (listing, buyer) affects 0 rows.
        if (step.op === "insert_offer" && sqlAffected(result) !== 1) {
          return lose(step, reserved);
        }
        index += 1;
      }
      return { ok: true };
    },
  };
}

/**
 * Idempotent worker sweep: expire live offers whose TTL passed. Each offer is
 * expired through its own plan so one concurrently-accepted row does not abort
 * the batch; already-expired rows are skipped by the status CAS.
 */
export async function expireDueOffers(
  runSql: SqlExecutor = execSql,
  now: number,
  limit = 100,
): Promise<OfferRecord[]> {
  const store = createMysqlOfferStore(runSql);
  const due = await store.listExpiredLive(now, limit);
  const expired: OfferRecord[] = [];
  for (const offer of due) {
    const plan = planExpireOffers({ offers: [offer] });
    if (!plan.ok) continue;
    try {
      const applied = await store.applyPlan(plan);
      if (applied.ok) expired.push(offer);
    } catch {
      logJson("error", "offer_expiry_failed", {
        service: "worker",
        action: "offerExpireSweep",
        aggregateId: offer.id,
        reason: "offer_expiry_failed",
      });
      emitMetric(METRIC_NAMES.WORKER_TASK_FAILURE_TOTAL, 1, {
        service: "worker",
        eventType: "offer.expire_sweep",
        reason: "offer_expiry_failed",
      });
    }
  }
  return expired;
}

// SELECT guards are part of the UPDATE, not a read-then-write decision. The
// listing version prevents a delayed compensator releasing a newer owner.
export const SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION =
  "UPDATE listings l LEFT JOIN offers accepted_offer ON accepted_offer.listing_id = l.id AND accepted_offer.status = 'accepted' LEFT JOIN deals d ON d.listing_id = l.id LEFT JOIN im_contexts c ON c.listing_id = l.id AND NOT (c.buyer_confirmed_at <=> NULL) AND NOT (c.seller_confirmed_at <=> NULL) SET l.status = 'active', l.version = l.version + 1 WHERE l.id = ? AND l.status = 'reserved' AND l.version = ? AND (accepted_offer.id <=> NULL) AND (d.id <=> NULL) AND (c.id <=> NULL)";

export const OFFER_ORPHAN_GRACE_MS = 5 * 60 * 1000;

/**
 * Recover an interrupted reserve before the winner CAS. Accepted-without-deal
 * is ambiguous and stays reserved for manual reconciliation, with an alert.
 * A subsequent accept must still pass the listing lease/version JOIN above.
 */
export async function reconcileOfferReservations(
  runSql: SqlExecutor = execSql,
  limit = 100,
): Promise<{ released: number; needsReconciliation: number }> {
  // updated_at is maintained by MySQL CURRENT_TIMESTAMP in its session timezone.
  // Compare with that same database clock, not an application UTC wall clock.
  const graceSeconds = OFFER_ORPHAN_GRACE_MS / 1000;
  // Separate scans keep ambiguous rows from permanently occupying the first
  // page and starving recoverable reservations.
  const common =
    "FROM listings l WHERE l.status = 'reserved' AND l.updated_at <= TIMESTAMPADD(SECOND, -?, CURRENT_TIMESTAMP(3)) AND EXISTS (SELECT 1 FROM offers o WHERE o.listing_id = l.id) AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.listing_id = l.id) AND NOT EXISTS (SELECT 1 FROM im_contexts c WHERE c.listing_id = l.id AND NOT (c.buyer_confirmed_at <=> NULL) AND NOT (c.seller_confirmed_at <=> NULL))";
  const accepted =
    "EXISTS (SELECT 1 FROM offers o WHERE o.listing_id = l.id AND o.status = 'accepted')";
  const candidates = sqlRows(
    await runSql(
      `SELECT l.id, l.version ${common} AND NOT ${accepted} ORDER BY l.updated_at, l.id LIMIT ?`,
      [graceSeconds, limit],
    ),
  );
  const ambiguous = sqlRows(
    await runSql(
      `SELECT l.id, l.version ${common} AND ${accepted} ORDER BY l.updated_at, l.id LIMIT ?`,
      [graceSeconds, limit],
    ),
  );
  let released = 0;
  let needsReconciliation = 0;
  for (const row of candidates) {
    const id = asText(sqlField(row, "id"));
    const version = asInt(sqlField(row, "version"));
    if (!id || version < 1) continue;
    try {
      const result = await runSql(SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION, [id, version]);
      if (sqlAffected(result) === 1) {
        released += 1;
        logJson("warn", "offer_orphan_released", {
          service: "worker",
          action: "offerRecovery",
          aggregateId: id,
          reason: "uncommitted_reservation",
        });
        emitMetric(METRIC_NAMES.OFFER_RECOVERY_TOTAL, 1, {
          service: "worker",
          reason: "uncommitted_reservation",
        });
      }
    } catch {
      logJson("error", "offer_orphan_recovery_failed", {
        service: "worker",
        action: "offerRecovery",
        aggregateId: id,
        reason: "recovery_write_failed",
      });
      emitMetric(METRIC_NAMES.OFFER_RECOVERY_TOTAL, 1, {
        service: "worker",
        reason: "recovery_write_failed",
        severity: "high",
      });
    }
  }
  for (const row of ambiguous) {
    const id = asText(sqlField(row, "id"));
    if (!id) continue;
    needsReconciliation += 1;
    logJson("error", "offer_accepted_without_deal", {
      service: "worker",
      action: "offerRecovery",
      aggregateId: id,
      reason: "accepted_without_deal",
    });
    emitMetric(METRIC_NAMES.OFFER_RECOVERY_TOTAL, 1, {
      service: "worker",
      reason: "accepted_without_deal",
      severity: "critical",
    });
  }
  return { released, needsReconciliation };
}
