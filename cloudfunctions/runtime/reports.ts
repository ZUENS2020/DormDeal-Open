import type { ReportStore } from "@dormdeal/domain";

import { execSql } from "./mysql.js";
import { asText, sqlField, sqlRows } from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

export function createMysqlReportStore(runSql: SqlExecutor = execSql): ReportStore {
  return {
    async findPending(reporterId, targetType, targetId) {
      const row = sqlRows(
        await runSql(
          "SELECT id FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status = 'pending' LIMIT 1",
          [reporterId, targetType, targetId],
        ),
      )[0];
      const reportId = row ? asText(sqlField(row, "id")) : "";
      return reportId ? { reportId } : null;
    },
    async create(input) {
      await runSql(
        "INSERT INTO reports (id, reporter_id, target_type, target_id, reason, detail, status, _openid) VALUES (?, ?, ?, ?, ?, ?, 'pending', '')",
        [input.reportId, input.reporterId, input.targetType, input.targetId, input.reason, input.detail],
      );
    },
    async targetExists(targetType, targetId) {
      if (targetType === "listing") {
        const row = sqlRows(
          await runSql(
            "SELECT id FROM listings WHERE id = ? AND IFNULL(deleted_at, '1000-01-01 00:00:00') = '1000-01-01 00:00:00' LIMIT 1",
            [targetId],
          ),
        )[0];
        return Boolean(row);
      }
      if (targetType === "wanted") {
        const row = sqlRows(
          await runSql(
            "SELECT id FROM wanted_requests WHERE id = ? AND IFNULL(deleted_at, '1000-01-01 00:00:00') = '1000-01-01 00:00:00' LIMIT 1",
            [targetId],
          ),
        )[0];
        return Boolean(row);
      }
      if (targetType === "user") {
        const row = sqlRows(await runSql("SELECT id FROM profiles WHERE id = ? LIMIT 1", [targetId]))[0];
        return Boolean(row);
      }
      return false;
    },
  };
}
