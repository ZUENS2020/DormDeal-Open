import { describe, expect, it } from "vitest";

import { planAcceptOffer, type ListingRow, type OfferRow } from "./offer-deal.js";
import { executePlan, sqlForStep } from "./tx.js";

describe("mysql transaction plan", () => {
  it("executes accept_offer steps in order", async () => {
    const listing: ListingRow = {
      id: "lst_1",
      sellerId: "usr_seller",
      status: "active",
      version: 1,
    };
    const offer: OfferRow = {
      id: "ofr_1",
      listingId: "lst_1",
      buyerId: "usr_buyer",
      sellerId: "usr_seller",
      amount: "10.00",
      status: "proposed",
      version: 1,
    };
    const plan = planAcceptOffer({
      now: 0,
      actorId: "usr_seller",
      expectedListingVersion: 1,
      expectedOfferVersion: 1,
      listing,
      offer,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const sql: string[] = [];
    await executePlan(
      {
        execute: async (statement) => {
          sql.push(statement);
        },
      },
      plan,
    );
    expect(sql[0]).toContain("UPDATE listings");
    expect(sql[1]).toContain("UPDATE offers");
    expect(sql.some((s) => s.includes("INSERT INTO deals"))).toBe(true);
    expect(sql.some((s) => s.includes("UPDATE listings"))).toBe(true);
    const insertDeal = plan.steps.find((step) => step.op === "insert_deal");
    expect(insertDeal && insertDeal.op === "insert_deal" ? insertDeal.id : "pending").not.toBe(
      "pending",
    );
  });
});

describe("offer SQL correctness", () => {
  it("rejects siblings by live status with a relative version, never a stale CAS", () => {
    expect(sqlForStep({ op: "reject_live_offer", id: "off_sibling" })).toEqual({
      sql: "UPDATE offers SET status = 'rejected', version = version + 1 WHERE id = ? AND status IN ('proposed', 'countered')",
      params: ["off_sibling"],
    });
  });

  it("binds UTC DATETIME values for creates and counters regardless of SQL session timezone", () => {
    const expiresAt = Date.parse("2026-10-30T09:00:00.123Z");
    const create = sqlForStep({
      op: "insert_offer", id: "off_1", listingId: "lst_1", buyerId: "buyer",
      sellerId: "seller", amount: "10.00", expiresAt,
    });
    const counter = sqlForStep({
      op: "update_offer", id: "off_1", status: "countered", version: 2, expiresAt,
    });
    expect(create.sql).not.toContain("FROM_UNIXTIME");
    expect(counter.sql).not.toContain("FROM_UNIXTIME");
    expect(create.params[5]).toBe("2026-10-30 09:00:00.123");
    expect(counter.params[3]).toBe("2026-10-30 09:00:00.123");
  });
});
