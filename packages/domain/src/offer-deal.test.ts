import { describe, expect, it } from "vitest";

import {
  planAcceptOffer,
  planCancelDeal,
  planConfirmDealCompletion,
  type DealRow,
  type ListingRow,
  type OfferRow,
} from "./offer-deal.js";

const listing: ListingRow = {
  id: "lst_1",
  sellerId: "usr_seller",
  status: "active",
  version: 3,
};

const offer: OfferRow = {
  id: "ofr_1",
  listingId: "lst_1",
  buyerId: "usr_buyer",
  sellerId: "usr_seller",
  amount: "88.00",
  status: "proposed",
  version: 1,
};

describe("accept_offer", () => {
  it("plans listing reserve + deal insert", () => {
    const plan = planAcceptOffer({
      now: 0,
      actorId: "usr_seller",
      expectedListingVersion: 3,
      expectedOfferVersion: 1,
      listing,
      offer,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      expect(plan.steps.map((s) => s.op)).toContain("insert_deal");
      expect(plan.steps.map((s) => s.op)).toContain("update_listing");
    }
  });

  it("returns CONFLICT on version mismatch", () => {
    const plan = planAcceptOffer({
      now: 0,
      actorId: "usr_seller",
      expectedListingVersion: 2,
      expectedOfferVersion: 1,
      listing,
      offer,
    });
    expect(plan).toMatchObject({ ok: false, code: "CONFLICT" });
  });

  it("forbids non-sellers", () => {
    const plan = planAcceptOffer({
      now: 0,
      actorId: "usr_buyer",
      expectedListingVersion: 3,
      expectedOfferVersion: 1,
      listing,
      offer,
    });
    expect(plan).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});

describe("cancel_deal / confirm_deal_completion", () => {
  const reserved: ListingRow = { ...listing, status: "reserved", version: 4 };
  const deal: DealRow = {
    id: "deal_1",
    listingId: "lst_1",
    buyerId: "usr_buyer",
    sellerId: "usr_seller",
    acceptedOfferId: "ofr_1",
    status: "accepted",
    version: 1,
  };

  it("restores listing to active on cancel", () => {
    const plan = planCancelDeal({
      actorId: "usr_buyer",
      expectedDealVersion: 1,
      expectedListingVersion: 4,
      listing: reserved,
      deal,
    });
    expect(plan.ok).toBe(true);
    if (plan.ok) {
      const listingStep = plan.steps.find((s) => s.op === "update_listing");
      expect(listingStep).toMatchObject({ status: "active" });
    }
  });

  it("only buyer can confirm completion", () => {
    const forbidden = planConfirmDealCompletion({
      actorId: "usr_seller",
      expectedDealVersion: 1,
      expectedListingVersion: 4,
      listing: reserved,
      deal,
    });
    expect(forbidden).toMatchObject({ ok: false, code: "FORBIDDEN" });
    const okPlan = planConfirmDealCompletion({
      actorId: "usr_buyer",
      expectedDealVersion: 1,
      expectedListingVersion: 4,
      listing: reserved,
      deal,
    });
    expect(okPlan.ok).toBe(true);
  });
});
