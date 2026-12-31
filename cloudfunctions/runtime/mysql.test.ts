import { describe, expect, it } from "vitest";

import { bindParams, sqlLiteral } from "./sql-bind.js";
import { sqlMoneyParam } from "./sql-result.js";

describe("mysql literals", () => {
  it("escapes chinese text and quotes", () => {
    expect(sqlLiteral("南校老鼠")).toBe("'南校老鼠'");
    expect(sqlLiteral("it's")).toBe("'it\\'s'");
    expect(sqlLiteral(null)).toBe("NULL");
    expect(sqlLiteral(15)).toBe("15");
    expect(sqlLiteral(15.5)).toBe("15.5");
  });

  it("binds mixed listing fields", () => {
    const sql = bindParams(
      "INSERT INTO listings (id, title, price, campus_id) VALUES (?, ?, ?, ?)",
      ["lst_1", "无线鼠标", 45, null],
    );
    expect(sql).toContain("'无线鼠标'");
    expect(sql).toContain("45");
    expect(sql).not.toContain("'45'");
    expect(sql).toContain("NULL");
  });

  it("allows a 4096-dim embedding JSON payload", () => {
    const embedding = JSON.stringify(
      Array.from({ length: 4096 }, () => -0.012345678901234),
    );
    expect(embedding.length).toBeGreaterThan(16384);
    expect(sqlLiteral(embedding).startsWith("'[")).toBe(true);
  });

  it("keeps WeDa DECIMAL updates as unquoted numbers inside IFNULL", () => {
    expect(
      bindParams("UPDATE listings SET price = IFNULL(?, price) WHERE id = ?", [
        sqlMoneyParam({ value: "15.00" }),
        "lst_1",
      ]),
    ).toBe("UPDATE listings SET price = IFNULL(15, price) WHERE id = 'lst_1'");
  });
});
