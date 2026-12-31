import { z } from "zod";

function formatMoney(n: number): string | null {
  if (!Number.isFinite(n)) return null;
  const rounded = Number(n.toFixed(2));
  if (!Number.isFinite(rounded)) return null;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function decimalJsToMoney(row: Record<string, unknown>): string | null {
  if (!Array.isArray(row.d) || row.d.length === 0) return null;
  const digits = row.d.map((part) => String(part)).join("");
  if (!/^\d+$/.test(digits)) return null;
  const exponent = Number(row.e);
  if (!Number.isFinite(exponent)) return null;
  const sign = row.s === -1 || row.s === "-" ? -1 : 1;
  return formatMoney(sign * Number(`${digits}e${exponent - digits.length + 1}`));
}

/** Normalize MySQL DECIMAL / WeDa objects / numbers into a display string. */
export function coerceMoneyText(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value === "boolean") return null;
  if (typeof value === "number") return formatMoney(value);
  if (typeof value === "bigint") return formatMoney(Number(value));
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    return formatMoney(Number(trimmed));
  }
  if (typeof value === "object") {
    const row = value as Record<string, unknown>;
    if ("value" in row) return coerceMoneyText(row.value);
    if (typeof row.toNumber === "function") {
      try {
        return coerceMoneyText((row as { toNumber: () => unknown }).toNumber());
      } catch {
        return null;
      }
    }
    if (Array.isArray(row.d) && row.e != null) {
      const fromDecimal = decimalJsToMoney(row);
      if (fromDecimal != null) return fromDecimal;
    }
    if (typeof row.toString === "function") {
      const text = row.toString();
      if (text && text !== "[object Object]") return coerceMoneyText(text);
    }
  }
  return null;
}

export const MoneyTextSchema = z.preprocess(
  (value) => coerceMoneyText(value),
  z.string().nullable(),
);

/** Optional write-side amount: numbers/DECIMAL objects become canonical text. */
export const DraftMoneyInputSchema = z.preprocess((value) => {
  if (value === undefined || value === null || value === "") return undefined;
  return coerceMoneyText(value) ?? value;
}, z.string().regex(/^\d{1,8}(?:\.\d{1,2})?$/).optional());
