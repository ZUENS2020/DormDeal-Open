import { afterEach, describe, expect, it, vi } from "vitest";
import { planAcceptOffer, type DomainPlan, type OfferRow } from "@dormdeal/domain";
import {
  createMysqlOfferStore,
  expireDueOffers,
  OFFER_ORPHAN_GRACE_MS,
  reconcileOfferReservations,
  SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION,
} from "./offers.js";

vi.mock("./mysql.js", () => ({ execSql: vi.fn() }));

const winner: OfferRow = {
  id: "off_winner",
  listingId: "lst_1",
  buyerId: "p_buyer",
  sellerId: "p_seller",
  amount: "10.00",
  status: "proposed",
  version: 1,
};
function acceptPlan(siblings: OfferRow[] = []): DomainPlan {
  const plan = planAcceptOffer({
    now: 0,
    actorId: "p_seller",
    expectedListingVersion: 1,
    expectedOfferVersion: 1,
    listing: { id: "lst_1", sellerId: "p_seller", status: "active", version: 1 },
    offer: winner,
    siblingLiveOffers: siblings,
  });
  if (!plan.ok) throw new Error(plan.message);
  return plan;
}

function simulatedExecutor(failure: "before_accept" | "after_accept" | "after_deal" | null) {
  const state = { listing: "active", version: 1, accepted: false, deals: 0 };
  const runSql = vi.fn(async (sql: string) => {
    if (sql === SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION) {
      if (!state.accepted && state.deals === 0 && state.version === 2) {
        state.listing = "active";
        state.version += 1;
        return { affectedRows: 1 };
      }
      return { affectedRows: 0 };
    }
    if (sql.startsWith("UPDATE listings SET")) {
      state.listing = "reserved";
      state.version = 2;
    } else if (sql.startsWith("UPDATE offers o JOIN listings")) {
      if (failure === "before_accept") throw new Error("transport failure before commit");
      state.accepted = true;
      if (failure === "after_accept") throw new Error("lost successful response");
    } else if (sql.startsWith("INSERT INTO deals")) {
      state.deals += 1;
      if (failure === "after_deal") throw new Error("lost deal insert response");
    }
    return { affectedRows: 1 };
  });
  return { state, runSql };
}

afterEach(() => vi.restoreAllMocks());

describe("offer reservation interruption", () => {
  it("compensates a confirmed reserve if winner update throws before commit", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { state, runSql } = simulatedExecutor("before_accept");
    await expect(createMysqlOfferStore(runSql).applyPlan(acceptPlan())).rejects.toThrow(
      "before commit",
    );
    expect(state).toEqual({ listing: "active", version: 3, accepted: false, deals: 0 });
    expect(runSql).toHaveBeenCalledWith(SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION, ["lst_1", 2]);
  });

  it.each(["after_accept", "after_deal"] as const)(
    "never releases an ambiguous committed winner: %s",
    async (failure) => {
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      const { state, runSql } = simulatedExecutor(failure);
      await expect(createMysqlOfferStore(runSql).applyPlan(acceptPlan())).rejects.toThrow();
      expect(state.listing).toBe("reserved");
      expect(state.accepted).toBe(true);
      expect(state.deals).toBe(failure === "after_deal" ? 1 : 0);
    },
  );

  it("guards winner CAS by the listing lease and rejects a resumed stale plan", async () => {
    const runSql = vi.fn(async (sql: string) => ({
      affectedRows: sql.startsWith("UPDATE offers o JOIN listings") ? 0 : 1,
    }));
    const result = await createMysqlOfferStore(runSql).applyPlan(acceptPlan());
    expect(result.ok).toBe(false);
    const winnerCall = runSql.mock.calls.find(([sql]) =>
      sql.startsWith("UPDATE offers o JOIN listings"),
    );
    expect(winnerCall?.[0]).toContain("l.status = 'reserved' AND l.version = ?");
    expect(runSql).not.toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO deals"),
      expect.anything(),
    );
  });

  it("does not mask the original error if safe compensation also fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    let count = 0;
    const runSql = vi.fn(async () => {
      if (++count > 1) throw new Error(count === 2 ? "original" : "compensation failed");
      return { affectedRows: 1 };
    });
    await expect(createMysqlOfferStore(runSql).applyPlan(acceptPlan())).rejects.toThrow("original");
    expect(logged.mock.calls.some(([line]) => String(line).includes("compensation_failed"))).toBe(
      true,
    );
  });

  it("tolerates a terminal sibling and omits its rejection notification", async () => {
    const sibling = { ...winner, id: "off_sibling", buyerId: "p_other" };
    const runSql = vi.fn(async (sql: string) => {
      if (sql.startsWith("SELECT"))
        return [
          {
            id: sibling.id,
            listing_id: sibling.listingId,
            buyer_id: sibling.buyerId,
            seller_id: sibling.sellerId,
            amount: sibling.amount,
            status: "proposed",
            version: 1,
          },
        ];
      return { affectedRows: sql.includes("status IN ('proposed', 'countered')") ? 0 : 1 };
    });
    expect(await createMysqlOfferStore(runSql).applyPlan(acceptPlan([sibling]))).toEqual({
      ok: true,
    });
    expect(runSql.mock.calls.some(([sql]) => sql.startsWith("INSERT INTO deals"))).toBe(true);
    expect(runSql).not.toHaveBeenCalledWith(
      expect.stringContaining("INSERT INTO outbox_events"),
      expect.arrayContaining(["offer.rejected", "off_sibling"]),
    );
  });
  it("refreshes a newly-created sibling after reserving instead of trusting the command snapshot", async () => {
    const runSql = vi.fn(async (sql: string) => {
      if (sql.startsWith("SELECT"))
        return [
          {
            id: "off_late",
            listing_id: "lst_1",
            buyer_id: "p_late",
            seller_id: "p_seller",
            amount: "9.00",
            status: "proposed",
            version: 1,
          },
        ];
      return { affectedRows: 1 };
    });
    expect(await createMysqlOfferStore(runSql).applyPlan(acceptPlan([]))).toEqual({ ok: true });
    const calls = runSql.mock.calls as unknown as [string, unknown[]][];
    const reject = calls.findIndex(
      ([sql, params]) => sql.includes("status = 'rejected'") && params[0] === "off_late",
    );
    const insert = calls.findIndex(([sql]) => sql.startsWith("INSERT INTO deals"));
    expect(reject).toBeGreaterThan(0);
    expect(reject).toBeLessThan(insert);
  });
});

describe("orphan reconciliation", () => {
  it("releases only old uncommitted leases, alerts accepted-without-deal, tolerates stale versions", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const runSql = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.startsWith("SELECT"))
        return sql.includes(
          "AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.listing_id = l.id AND o.status = 'accepted')",
        )
          ? [
              { id: "orphan", version: 2 },
              { id: "new-owner", version: 2 },
            ]
          : [{ id: "accepted", version: 2 }];
      return { affectedRows: params?.[0] === "orphan" ? 1 : 0 };
    });
    expect(await reconcileOfferReservations(runSql)).toEqual({
      released: 1,
      needsReconciliation: 1,
    });
    expect(runSql.mock.calls[0]?.[1]).toEqual([OFFER_ORPHAN_GRACE_MS / 1000, 100]);
    expect(runSql).not.toHaveBeenCalledWith(SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION, [
      "accepted",
      2,
    ]);
    expect(SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION).toContain("AND (c.id <=> NULL)");
    expect(SQL_RELEASE_UNCOMMITTED_OFFER_RESERVATION).toContain(
      "(accepted_offer.id <=> NULL) AND (d.id <=> NULL)",
    );
  });

  it("continues after one recovery write failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const runSql = vi.fn(async (sql: string, params?: unknown[]) => {
      if (sql.startsWith("SELECT"))
        return sql.includes(
          "AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.listing_id = l.id AND o.status = 'accepted')",
        )
          ? [
              { id: "bad", version: 2 },
              { id: "good", version: 2 },
            ]
          : [];
      if (params?.[0] === "bad") throw new Error("offline");
      return { affectedRows: 1 };
    });
    expect((await reconcileOfferReservations(runSql)).released).toBe(1);
  });
});

it("maps timezone-less DATETIME as UTC and keeps sweeping after one item fails", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const row = {
    id: "one",
    listing_id: "lst_1",
    buyer_id: "p_buyer",
    seller_id: "p_seller",
    amount: "1.00",
    status: "proposed",
    version: 1,
    expires_at: "2026-10-30 01:02:03.000",
    created_at: "2026-10-28 01:02:03.000",
    updated_at: "2026-10-28 01:02:03.000",
  };
  const runSql = vi.fn(async (sql: string, params?: unknown[]) => {
    if (sql.startsWith("SELECT")) return [row, { ...row, id: "two" }];
    if (sql.startsWith("UPDATE offers") && params?.includes("one")) throw new Error("bad row");
    return { affectedRows: 1 };
  });
  const mapped = await createMysqlOfferStore(runSql).getOffer("one");
  expect(mapped?.expiresAt).toBe(Date.parse("2026-10-30T01:02:03Z"));
  expect((await expireDueOffers(runSql, Date.now())).map((o) => o.id)).toEqual(["two"]);
});
