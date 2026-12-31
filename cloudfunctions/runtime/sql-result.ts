import { coerceMoneyText } from "@dormdeal/contracts";

export function sqlRows(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value as Record<string, unknown>[];
  if (value && typeof value === "object" && "data" in value) {
    const data = (value as { data?: unknown }).data;
    if (Array.isArray(data)) return data as Record<string, unknown>[];
    if (data && typeof data === "object" && "executeResultList" in data) {
      const list = (data as { executeResultList?: unknown }).executeResultList;
      if (Array.isArray(list)) return list as Record<string, unknown>[];
    }
  }
  if (value && typeof value === "object" && "executeResultList" in value) {
    const list = (value as { executeResultList?: unknown }).executeResultList;
    if (Array.isArray(list)) return list as Record<string, unknown>[];
  }
  return [];
}

export function sqlField(row: Record<string, unknown>, name: string): unknown {
  if (name in row) return row[name];
  const found = Object.entries(row).find(([key]) => key.toLowerCase() === name.toLowerCase());
  return found?.[1];
}

export function sqlAffected(value: unknown): number {
  if (!value || typeof value !== "object") return 0;
  // WeDa wraps a single write result in executeResultList. Do not infer writes
  // from `total` (it also counts SELECT rows), or sum ambiguous multi-results.
  if (Array.isArray(value)) return value.length === 1 ? sqlAffected(value[0]) : 0;
  const row = value as Record<string, unknown>;
  for (const key of ["affectedRows", "affected_rows", "rowCount"]) {
    const count = row[key];
    if (typeof count === "number" && Number.isFinite(count)) return count;
  }
  if (typeof row.data === "object" && row.data) return sqlAffected(row.data);
  if (Array.isArray(row.executeResultList)) return sqlAffected(row.executeResultList);
  return 0;
}

export function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
  }
  if (typeof value === "bigint") return value.toString();
  return "";
}

export function asNullableText(value: unknown): string | null {
  const text = asText(value);
  return text ? text : null;
}

export function asMoneyText(value: unknown): string | null {
  return coerceMoneyText(value);
}

/** Bind DECIMAL columns as unquoted numbers so WeDa does not persist NULL. */
export function sqlMoneyParam(value: unknown): number | null {
  const text = asMoneyText(value);
  if (text == null) return null;
  const amount = Number(text);
  return Number.isFinite(amount) ? amount : null;
}
