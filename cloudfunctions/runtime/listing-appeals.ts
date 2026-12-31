import type { ListingAppealStore } from "@dormdeal/domain";

import { execSql } from "./mysql.js";
import { asText, sqlField, sqlRows } from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

export function createMysqlListingAppealStore(runSql: SqlExecutor = execSql): ListingAppealStore {
  return {
    async findPending(listingId) {
      const rows = sqlRows(
        await runSql(
          "SELECT id, listing_id, profile_id, reason, detail, status, created_at FROM listing_appeals WHERE listing_id = ? AND status = 'pending' LIMIT 1",
          [listingId],
        ),
      );
      const row = rows[0];
      if (!row) return null;
      return {
        appealId: asText(sqlField(row, "id")),
        listingId: asText(sqlField(row, "listing_id")),
        profileId: asText(sqlField(row, "profile_id")),
        reason: asText(sqlField(row, "reason")),
        detail: asText(sqlField(row, "detail")),
        status: "pending",
        createdAt: Date.parse(asText(sqlField(row, "created_at"))) || Date.now(),
      };
    },
    async insert(input) {
      await runSql(
        "INSERT INTO listing_appeals (id, listing_id, profile_id, reason, detail, status, _openid) VALUES (?, ?, ?, ?, ?, 'pending', '')",
        [input.appealId, input.listingId, input.profileId, input.reason, input.detail],
      );
    },
    async resolvePending(input) {
      await runSql(
        "UPDATE listing_appeals SET status = ?, decision_reason = ?, decided_by = ?, decided_at = FROM_UNIXTIME(? / 1000) WHERE listing_id = ? AND status = 'pending'",
        [
          input.status,
          input.decisionReason.slice(0, 200),
          input.decidedBy.slice(0, 32),
          input.now,
          input.listingId,
        ],
      );
    },
  };
}
