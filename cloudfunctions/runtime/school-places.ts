import {
  PILOT_SCHOOL_ID,
  PILOT_SCHOOL_NAME,
  PILOT_SCHOOL_SHORT_NAME,
  SchoolPlaceViewSchema,
  type SchoolCampusView,
  type SchoolPlaceKind,
  type SchoolPlaceStatus,
  type SchoolPlaceView,
} from "@dormdeal/contracts";
import type { SchoolPlaceStore } from "@dormdeal/domain";

import { execSql } from "./mysql.js";
import { asText, sqlField, sqlRows } from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

function asNullable(value: unknown): string | null {
  const text = asText(value);
  return text ? text : null;
}

function asInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return fallback;
}

function asKind(value: unknown): SchoolPlaceKind {
  const text = asText(value);
  if (
    text === "building_group" ||
    text === "meetup_spot" ||
    text === "college" ||
    text === "feed_tag" ||
    text === "quick_tag" ||
    text === "price_preset"
  ) {
    return text;
  }
  return "meetup_spot";
}

function asStatus(value: unknown): SchoolPlaceStatus {
  return asText(value) === "disabled" ? "disabled" : "active";
}

function placeFromRow(row: Record<string, unknown>): SchoolPlaceView {
  return SchoolPlaceViewSchema.parse({
    id: asText(sqlField(row, "id")),
    schoolId: asText(sqlField(row, "school_id")),
    campusId: asNullable(sqlField(row, "campus_id")),
    kind: asKind(sqlField(row, "kind")),
    code: asText(sqlField(row, "code")),
    name: asText(sqlField(row, "name")),
    hint: asNullable(sqlField(row, "hint")),
    sortOrder: asInt(sqlField(row, "sort_order")),
    status: asStatus(sqlField(row, "status")),
  });
}

function campusFromRow(row: Record<string, unknown>): SchoolCampusView {
  return {
    id: asText(sqlField(row, "id")),
    code: asText(sqlField(row, "code")),
    name: asText(sqlField(row, "name")),
  };
}

export function createMysqlSchoolPlaceStore(runSql: SqlExecutor = execSql): SchoolPlaceStore {
  return {
    async getCatalog(schoolId) {
      const schoolRows = sqlRows(
        await runSql("SELECT id, name FROM schools WHERE id = ? AND status = 'active' LIMIT 1", [schoolId]),
      );
      if (schoolRows.length === 0) return null;
      const campusRows = sqlRows(
        await runSql("SELECT id, code, name FROM campuses WHERE school_id = ? ORDER BY code ASC", [schoolId]),
      );
      const placeRows = sqlRows(
        await runSql(
          "SELECT * FROM school_places WHERE school_id = ? AND status = 'active' ORDER BY sort_order ASC, id ASC",
          [schoolId],
        ),
      );
      const campuses = campusRows.map((row) => campusFromRow(row));
      const places = placeRows.map((row) => placeFromRow(row));
      const schoolName = asText(sqlField(schoolRows[0] ?? {}, "name")) || PILOT_SCHOOL_NAME;
      return {
        schoolId,
        schoolName,
        schoolShortName: schoolId === PILOT_SCHOOL_ID ? PILOT_SCHOOL_SHORT_NAME : schoolName.slice(0, 8),
        campuses,
        places,
      };
    },
    async replacePlaces(schoolId, places) {
      const current = await this.getCatalog(schoolId);
      if (!current) throw new Error("school_not_found");
      const keep = new Set(places.map((item) => item.id));
      for (const place of places) {
        await runSql(
          "INSERT INTO school_places (id, school_id, campus_id, kind, code, name, hint, sort_order, status, _openid) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '') ON DUPLICATE KEY UPDATE campus_id = VALUES(campus_id), kind = VALUES(kind), code = VALUES(code), name = VALUES(name), hint = VALUES(hint), sort_order = VALUES(sort_order), status = VALUES(status)",
          [
            place.id,
            schoolId,
            place.campusId,
            place.kind,
            place.code,
            place.name,
            place.hint,
            place.sortOrder,
            place.status,
          ],
        );
      }
      for (const existing of current.places) {
        if (!keep.has(existing.id)) {
          await runSql("UPDATE school_places SET status = 'disabled' WHERE id = ? AND school_id = ?", [
            existing.id,
            schoolId,
          ]);
        }
      }
      const next = await this.getCatalog(schoolId);
      if (!next) throw new Error("school_not_found");
      return next;
    },
  };
}
