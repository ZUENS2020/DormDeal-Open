import { describe, expect, it } from "vitest";

import {
  isLiveOfferStatus,
  offerAmountAuthor,
  offerAuthor,
  offerRecipient,
  planAcceptOffer,
  planCounterOffer,
  planCreateOffer,
  planExpireOffers,
  planRejectOffer,
  planWithdrawOffer,
  type ListingRow,
  type OfferRow,
} from "./offer-deal.js";
import { sqlForStep } from "./tx.js";

const seller = "usr_seller";
const buyer = "usr_buyer";
const otherBuyer = "usr_buyer2";

const listing: ListingRow = { id: "lst_1", sellerId: seller, status: "active", version: 7 };

function makeOffer(overrides: Partial<OfferRow> = {}): OfferRow {
  return {
    id: "off_1",
    listingId: listing.id,
    buyerId: buyer,
    sellerId: seller,
    amount: "88.00",
    status: "proposed",
    version: 1,
    expiresAt: 1_800_000_000_000,
    ...overrides,
  };
}

describe("offer role helpers (DOR-34)", () => {
  it("derives author/recipient from status", () => {
    const proposed = makeOffer();
    expect(offerAmountAuthor(proposed.status)).toBe("buyer");
    expect(offerAuthor(proposed)).toBe(buyer);
    expect(offerRecipient(proposed)).toBe(seller);
    const countered = makeOffer({ status: "countered" });
    expect(offerAmountAuthor(countered.status)).toBe("seller");
    expect(offerAuthor(countered)).toBe(seller);
    expect(offerRecipient(countered)).toBe(buyer);
    expect(isLiveOfferStatus("accepted")).toBe(false);
    expect(isLiveOfferStatus("countered")).toBe(true);
  });
});

describe("planCreateOffer (DOR-34)", () => {
  it("inserts a proposed offer and emits offer.created", () => {
    const plan = planCreateOffer({
      actorId: buyer,
      amount: "80",
      listing,
      existingLive: null,
      now: 1_000,
      ttlMs: 48 * 3600 * 1000,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    const insert = plan.steps[0];
    expect(insert).toMatchObject({ op: "insert_offer", buyerId: buyer, sellerId: seller, amount: "80" });
    expect(plan.steps[1]).toMatchObject({
      op: "outbox",
      eventType: "offer.created",
      aggregateType: "offer",
    });
  });

  it("rejects sellers, inactive listings, and duplicate live offers", () => {
    expect(
      planCreateOffer({ actorId: seller, amount: "1", listing, existingLive: null, now: 0, ttlMs: 1 }),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(
      planCreateOffer({
        actorId: buyer,
        amount: "1",
        listing: { ...listing, status: "reserved" },
        existingLive: null,
        now: 0,
        ttlMs: 1,
      }),
    ).toMatchObject({ ok: false, code: "INVALID_STATE" });
    expect(
      planCreateOffer({
        actorId: buyer,
        amount: "1",
        listing,
        existingLive: makeOffer(),
        now: 0,
        ttlMs: 1,
      }),
    ).toMatchObject({ ok: false, code: "CONFLICT" });
  });
});

describe("planCounterOffer (DOR-34)", () => {
  it("flips status per round and refreshes amount + expiry", () => {
    const sellerRound = planCounterOffer({
      actorId: seller,
      amount: "95",
      offer: makeOffer(),
      expectedVersion: 1,
      now: 2_000,
      ttlMs: 1000,
    });
    expect(sellerRound.ok).toBe(true);
    if (sellerRound.ok) {
      expect(sellerRound.steps[0]).toMatchObject({
        op: "update_offer",
        status: "countered",
        version: 2,
        amount: "95",
        expiresAt: 3_000,
      });
    }
    const buyerRound = planCounterOffer({
      actorId: buyer,
      amount: "90",
      offer: makeOffer({ status: "countered", version: 2 }),
      expectedVersion: 2,
      now: 3_000,
      ttlMs: 1000,
    });
    if (buyerRound.ok) {
      expect(buyerRound.steps[0]).toMatchObject({ op: "update_offer", status: "proposed", version: 3 });
    }
  });

  it("only the recipient can counter; terminal and stale-version offers fail", () => {
    expect(
      planCounterOffer({
        actorId: buyer,
        amount: "90",
        offer: makeOffer(),
        expectedVersion: 1,
        now: 0,
        ttlMs: 1,
      }),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(
      planCounterOffer({
        actorId: seller,
        amount: "90",
        offer: makeOffer({ status: "rejected", version: 2 }),
        expectedVersion: 2,
        now: 0,
        ttlMs: 1,
      }),
    ).toMatchObject({ ok: false, code: "INVALID_STATE" });
    expect(
      planCounterOffer({ actorId: seller, amount: "90", offer: makeOffer(), expectedVersion: 5, now: 0, ttlMs: 1 }),
    ).toMatchObject({ ok: false, code: "CONFLICT" });
  });
});

describe("planRejectOffer / planWithdrawOffer (DOR-34)", () => {
  it("recipient rejects; author withdraws", () => {
    expect(
      planRejectOffer({ actorId: seller, offer: makeOffer(), expectedVersion: 1 }),
    ).toMatchObject({ ok: true });
    expect(planRejectOffer({ actorId: buyer, offer: makeOffer(), expectedVersion: 1 })).toMatchObject({
      ok: false,
      code: "FORBIDDEN",
    });
    expect(
      planWithdrawOffer({ actorId: buyer, offer: makeOffer({ status: "countered" }), expectedVersion: 1 }),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });
    const withdrawn = planWithdrawOffer({
      actorId: seller,
      offer: makeOffer({ status: "countered", version: 4 }),
      expectedVersion: 4,
    });
    expect(withdrawn).toMatchObject({ ok: true });
    if (withdrawn.ok) {
      expect(withdrawn.steps[1]).toMatchObject({
        eventType: "offer.withdrawn",
        aggregateType: "offer",
      });
    }
    expect(
      planWithdrawOffer({ actorId: buyer, offer: makeOffer({ status: "accepted", version: 2 }), expectedVersion: 2 }),
    ).toMatchObject({ ok: false, code: "INVALID_STATE" });
  });
});

describe("planAcceptOffer recipient + sibling rules (DOR-34)", () => {
  it("seller accepts buyer's proposal and rejects live siblings with events", () => {
    const sibling = makeOffer({ id: "off_2", buyerId: otherBuyer, version: 1 });
    const plan = planAcceptOffer({
      now: 0,
      actorId: seller,
      expectedListingVersion: 7,
      expectedOfferVersion: 1,
      listing,
      offer: makeOffer(),
      siblingLiveOffers: [sibling, makeOffer({ id: "off_3", status: "rejected", version: 3 })],
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    // Listing reserve mutex executes before any offer mutation.
    expect(plan.steps[0]).toMatchObject({ op: "update_listing", id: "lst_1", status: "reserved" });
    expect(plan.steps[1]).toMatchObject({ op: "update_offer", id: "off_1", status: "accepted" });
    const rejected = plan.steps.filter((s) => s.op === "reject_live_offer" && s.id === "off_2");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]).toEqual({ op: "reject_live_offer", id: "off_2" });
    expect(plan.steps.indexOf(rejected[0]!)).toBeLessThan(plan.steps.findIndex((s) => s.op === "insert_deal"));
    // Terminal sibling offer is not touched.
    expect(plan.steps.some((s) => s.op === "reject_live_offer" && s.id === "off_3")).toBe(false);
    const eventTypes = plan.steps.filter((s) => s.op === "outbox").map((s) => s.eventType);
    expect(eventTypes).toContain("offer.accepted");
    expect(eventTypes).toContain("deal.reserved");
    expect(eventTypes.filter((t) => t === "offer.rejected")).toHaveLength(1);
    const dealReserved = plan.steps.find((s) => s.op === "outbox" && s.eventType === "deal.reserved");
    expect(dealReserved && dealReserved.op === "outbox" ? dealReserved.payload : null).toMatchObject({
      profileId: buyer,
      listingId: listing.id,
    });
  });

  it("buyer accepts seller's counter (recipient flips)", () => {
    const plan = planAcceptOffer({
      now: 0,
      actorId: buyer,
      expectedListingVersion: 7,
      expectedOfferVersion: 2,
      listing,
      offer: makeOffer({ status: "countered", version: 2, amount: "95.00" }),
    });
    expect(plan.ok).toBe(true);
  });

  it("still forbids the current amount's author and stale versions", () => {
    expect(
      planAcceptOffer({
      now: 0,
        actorId: buyer,
        expectedListingVersion: 7,
        expectedOfferVersion: 1,
        listing,
        offer: makeOffer(),
      }),
    ).toMatchObject({ ok: false, code: "FORBIDDEN" });
    expect(
      planAcceptOffer({
      now: 0,
        actorId: seller,
        expectedListingVersion: 7,
        expectedOfferVersion: 9,
        listing,
        offer: makeOffer(),
      }),
    ).toMatchObject({ ok: false, code: "CONFLICT" });
  });
});

describe("planExpireOffers (DOR-34)", () => {
  it("expires only live rows with expiry and emits one event each", () => {
    const plan = planExpireOffers({
      offers: [
        makeOffer(),
        makeOffer({ id: "off_9", status: "countered", version: 3 }),
        makeOffer({ id: "off_10", status: "accepted", version: 2 }),
        makeOffer({ id: "off_11", expiresAt: null }),
      ],
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.steps.filter((s) => s.op === "update_offer")).toHaveLength(2);
    expect(plan.steps.filter((s) => s.op === "outbox")).toHaveLength(2);
    expect(plan.steps.every((s) => s.op !== "update_offer" || s.id !== "off_10")).toBe(true);
    expect(plan.steps.every((s) => s.op !== "update_offer" || s.id !== "off_11")).toBe(true);
  });
});

describe("sqlForStep new renderers (DOR-34)", () => {
  it("renders insert_offer and amount-carrying updates", () => {
    const insert = sqlForStep({
      op: "insert_offer",
      id: "off_1",
      listingId: "lst_1",
      buyerId: buyer,
      sellerId: seller,
      amount: "88.00",
      expiresAt: 1500,
    });
    expect(insert.sql).toContain("INSERT INTO offers");
    expect(insert.sql).toContain("LEFT JOIN offers");
    expect(insert.sql).toContain("(o.id <=> NULL) FOR UPDATE");
    expect(insert.params[5]).toBe("1970-01-01 00:00:01.500");

    const counter = sqlForStep({
      op: "update_offer",
      id: "off_1",
      status: "countered",
      version: 2,
      amount: "95",
      expiresAt: 2500,
    });
    expect(counter.sql).toContain("COALESCE(?, amount)");
    expect(counter.params).toEqual(["countered", 2, "95", "1970-01-01 00:00:02.500", "off_1", 1]);

    const plain = sqlForStep({ op: "update_offer", id: "off_1", status: "accepted", version: 2 });
    expect(plain.sql).not.toContain("COALESCE");
  });

  it("renders outbox with aggregate type and payload", () => {
    const rendered = sqlForStep({
      op: "outbox",
      id: "ox_1",
      eventType: "offer.created",
      aggregateId: "off_1",
      aggregateType: "offer",
      payload: { offerId: "off_1" },
    });
    expect(rendered.sql).toContain("COALESCE(?, JSON_OBJECT())");
    expect(rendered.params[2]).toBe("offer");
    expect(JSON.parse(rendered.params[4] as string)).toEqual({ offerId: "off_1" });
  });
});
