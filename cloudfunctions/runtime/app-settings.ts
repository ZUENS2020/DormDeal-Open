import {
  APP_SETTINGS_FLAG_KEY,
  defaultAppSettings,
  parseAppSettings,
  type AppSettings,
  type CapabilityStatus,
  type CategorySetting,
} from "@dormdeal/domain";

import { campusEnforced, campusIdsEnv } from "./env.js";
import { execSql } from "./mysql.js";
import { asText, sqlField, sqlRows } from "./sql-result.js";

type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

function asInt(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) return Number(value);
  return fallback;
}

function parseJsonColumn(value: unknown): unknown {
  if (value == null || value === "") return null;
  if (typeof value === "object") return value;
  if (typeof value === "string") {
    try {
      return JSON.parse(value);
    } catch {
      return null;
    }
  }
  return null;
}

export function envAppSettings(env: NodeJS.ProcessEnv = process.env): AppSettings {
  return defaultAppSettings({
    enforceCampus: campusEnforced(env),
    moderationModel: env.MODERATION_MODEL,
  });
}

export function capabilityStatus(env: NodeJS.ProcessEnv = process.env): CapabilityStatus {
  const campus = campusIdsEnv(env);
  return {
    cloudbaseAi: true,
    campusIds: campus.h5PublicUrl.startsWith("https://") && campus.stateSecret.length >= 32,
    im: Boolean(env.IM_SDK_APP_ID?.trim()),
    tokenhubEmbeddings: Boolean(env.TOKENHUB_API_KEY?.trim()),
  };
}

export async function loadAppSettings(
  runSql: SqlExecutor = execSql,
  env: NodeJS.ProcessEnv = process.env,
): Promise<AppSettings> {
  const fallback = envAppSettings(env);
  const rows = sqlRows(
    await runSql(
      "SELECT config_json FROM feature_flags WHERE flag_key = ? AND school_key = '' LIMIT 1",
      [APP_SETTINGS_FLAG_KEY],
    ),
  );
  const raw = parseJsonColumn(sqlField(rows[0] ?? {}, "config_json"));
  return raw ? parseAppSettings(raw, fallback) : fallback;
}

export async function loadCategories(runSql: SqlExecutor = execSql): Promise<CategorySetting[]> {
  const rows = sqlRows(await runSql("SELECT id, code, name, status, sort_order FROM categories ORDER BY sort_order ASC, id ASC"));
  return rows.map((row) => ({
    id: asText(sqlField(row, "id")),
    code: asText(sqlField(row, "code")),
    name: asText(sqlField(row, "name")),
    status: asText(sqlField(row, "status")) === "disabled" ? "disabled" : "active",
    sortOrder: asInt(sqlField(row, "sort_order")),
  }));
}

export async function saveAppSettings(
  settings: AppSettings,
  actorId: string,
  runSql: SqlExecutor = execSql,
): Promise<void> {
  await runSql(
    "INSERT INTO feature_flags (flag_key, school_id, enabled, config_json, updated_by, _openid) VALUES (?, NULL, 1, ?, ?, '') ON DUPLICATE KEY UPDATE config_json = VALUES(config_json), enabled = 1, updated_by = VALUES(updated_by)",
    [APP_SETTINGS_FLAG_KEY, JSON.stringify(settings), actorId],
  );
}

export async function saveCategories(
  items: CategorySetting[],
  runSql: SqlExecutor = execSql,
): Promise<"ok" | "RESOURCE_NOT_FOUND"> {
  const existing = await loadCategories(runSql);
  for (const item of items) {
    if (!existing.some((row) => row.id === item.id)) return "RESOURCE_NOT_FOUND";
  }
  for (const item of items) {
    await runSql("UPDATE categories SET name = ?, status = ?, sort_order = ? WHERE id = ?", [
      item.name,
      item.status,
      item.sortOrder,
      item.id,
    ]);
  }
  return "ok";
}
