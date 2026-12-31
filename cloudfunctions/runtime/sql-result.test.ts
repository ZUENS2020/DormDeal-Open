import { describe, expect, it } from "vitest";

import { asMoneyText, asNullableText, asText, sqlMoneyParam, sqlAffected } from "./sql-result.js";

describe("asText DECIMAL coercion", () => {
  it("keeps numeric strings and turns finite numbers into text", () => {
    expect(asText(15)).toBe("15");
    expect(asText("15.00")).toBe("15.00");
    expect(asText(15.5)).toBe("15.5");
    expect(asText(15.1)).toBe("15.1");
  });

  it("treats nullish and non-numeric values as empty", () => {
    expect(asText(null)).toBe("");
    expect(asText(undefined)).toBe("");
    expect(asText(true)).toBe("");
    expect(asNullableText(null)).toBeNull();
    expect(asNullableText(15)).toBe("15");
  });
});

describe("asMoneyText", () => {
  it("normalizes strings and numbers", () => {
    expect(asMoneyText(15)).toBe("15");
    expect(asMoneyText("15.00")).toBe("15");
    expect(asMoneyText(15.5)).toBe("15.5");
    expect(asMoneyText("15.50")).toBe("15.5");
  });

  it("reads WeDa DECIMAL objects", () => {
    expect(asMoneyText({ value: "15.00" })).toBe("15");
    expect(asMoneyText({ s: 1, e: 1, d: [15] })).toBe("15");
    expect(asMoneyText({ s: 1, e: 1, d: [155] })).toBe("15.5");
  });

  it("returns null for empty values", () => {
    expect(asMoneyText(null)).toBeNull();
    expect(asMoneyText(undefined)).toBeNull();
    expect(asMoneyText("")).toBeNull();
    expect(asMoneyText({})).toBeNull();
  });
});

describe("sqlMoneyParam", () => {
  it("binds canonical amounts as numbers", () => {
    expect(sqlMoneyParam("15.00")).toBe(15);
    expect(sqlMoneyParam({ value: "15.50" })).toBe(15.5);
    expect(sqlMoneyParam(null)).toBeNull();
  });
});

describe("SQL write acknowledgements", () => {
  it("reads the real WeDa single-statement envelope including zero-row CAS", () => {
    expect(
      sqlAffected({
        data: { total: 1, executeResultList: [{ affectedRows: 1 }], backendExecute: "10" },
      }),
    ).toBe(1);
    expect(sqlAffected({ data: { total: 1, executeResultList: [{ affectedRows: 0 }] } })).toBe(0);
    expect(sqlAffected({ data: { executeResultList: [{ affectedRows: 2 }] } })).toBe(2);
  });
  it("keeps direct driver responses and fails closed for missing or multiple acknowledgements", () => {
    expect(sqlAffected({ affectedRows: 1 })).toBe(1);
    expect(sqlAffected({ data: { affectedRows: 1 } })).toBe(1);
    expect(sqlAffected({ data: { total: 1, executeResultList: [{ id: "a" }] } })).toBe(0);
    expect(
      sqlAffected({ data: { executeResultList: [{ affectedRows: 1 }, { affectedRows: 1 }] } }),
    ).toBe(0);
  });
});
