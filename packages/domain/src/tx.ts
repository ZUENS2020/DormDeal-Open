import type { DomainPlan, TxStep } from "./offer-deal.js";

export type SqlExecutor = {
  execute: (sql: string, params?: unknown[]) => Promise<unknown>;
};

/** DATETIME columns store UTC wall-clock values, independent of SQL session time_zone. */
function utcDateTime(ms: number): string {
  return new Date(ms).toISOString().slice(0, 23).replace("T", " ");
}

export function sqlForStep(step: TxStep): { sql: string; params: unknown[] } {
  switch (step.op) {
    case "reject_live_offer":
      return {
        sql: "UPDATE offers SET status = 'rejected', version = version + 1 WHERE id = ? AND status IN ('proposed', 'countered')",
        params: [step.id],
      };
    case "update_offer": {
      if (step.amount !== undefined || step.expiresAt !== undefined) {
        return {
          sql: "UPDATE offers SET status = ?, version = ?, amount = COALESCE(?, amount), expires_at = COALESCE(?, expires_at) WHERE id = ? AND version = ?",
          params: [
            step.status,
            step.version,
            step.amount ?? null,
            step.expiresAt !== undefined ? utcDateTime(step.expiresAt) : null,
            step.id,
            step.version - 1,
          ],
        };
      }
      return {
        sql: "UPDATE offers SET status = ?, version = ? WHERE id = ? AND version = ?",
        params: [step.status, step.version, step.id, step.version - 1],
      };
    }
    case "insert_offer":
      // Single-statement atomic guard: at most one live offer per (listing, buyer).
      // A racing create affects 0 rows and the store reports CONFLICT.
      // Lock the source listing to serialize creates with creates/reservations,
      // including READ COMMITTED. The anti-join is a current locking read and
      // avoids MySQL's restriction on reading an INSERT target in a subquery.
      return {
        sql: "INSERT INTO offers (id, listing_id, buyer_id, seller_id, amount, status, parent_offer_id, expires_at, version, _openid) SELECT ?, ?, ?, ?, ?, 'proposed', NULL, ?, 1, '' FROM listings l LEFT JOIN offers o ON o.listing_id = l.id AND o.buyer_id = ? AND o.status IN ('proposed', 'countered') WHERE l.id = ? AND l.status = 'active' AND ((? <=> NULL) OR l.version = ?) AND (o.id <=> NULL) FOR UPDATE",
        params: [
          step.id,
          step.listingId,
          step.buyerId,
          step.sellerId,
          step.amount,
          utcDateTime(step.expiresAt),
          step.buyerId,
          step.listingId,
          step.expectedListingVersion ?? null,
          step.expectedListingVersion ?? null,
        ],
      };
    case "update_listing":
      return {
        sql: "UPDATE listings SET status = ?, version = ? WHERE id = ? AND version = ?",
        params: [step.status, step.version, step.id, step.version - 1],
      };
    case "update_deal":
      return {
        sql: "UPDATE deals SET status = ?, version = ? WHERE id = ? AND version = ?",
        params: [step.status, step.version, step.id, step.version - 1],
      };
    case "insert_deal":
      return {
        sql: "INSERT INTO deals (id, listing_id, buyer_id, seller_id, accepted_offer_id, agreed_price, status, version, expires_at, _openid) VALUES (?, ?, ?, ?, ?, ?, 'accepted', 1, TIMESTAMPADD(DAY, 7, UTC_TIMESTAMP(3)), '')",
        params: [step.id, step.listingId, step.buyerId, step.sellerId, step.offerId, step.price],
      };
    case "append_deal_event":
      return {
        sql: "INSERT INTO deal_events (id, deal_id, actor_id, event_type, from_status, to_status, _openid) VALUES (?, ?, ?, ?, ?, ?, '')",
        params: [
          step.id,
          step.dealId,
          step.actorId,
          step.eventType,
          step.fromStatus,
          step.toStatus,
        ],
      };
    case "outbox":
      return {
        sql: "INSERT INTO outbox_events (id, event_type, aggregate_type, aggregate_id, payload, status, attempt, available_at, _openid) VALUES (?, ?, ?, ?, COALESCE(?, JSON_OBJECT()), 'pending', 0, CURRENT_TIMESTAMP(3), '')",
        params: [
          step.id,
          step.eventType,
          step.aggregateType ?? "deal",
          step.aggregateId,
          step.payload ? JSON.stringify(step.payload) : null,
        ],
      };
  }
}

export async function executePlan(tx: SqlExecutor, plan: DomainPlan): Promise<void> {
  for (const step of plan.steps) {
    const { sql, params } = sqlForStep(step);
    await tx.execute(sql, params);
  }
}
