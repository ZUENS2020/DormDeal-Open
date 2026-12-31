import { describe, expect, it } from "vitest";

import { planAcceptOffer } from "./offer-deal.js";
import { counterOfferCommand, createMemoryOfferStore, withdrawOfferCommand, type OfferRecord } from "./offers.js";

describe("accept with a stale sibling snapshot", () => {
  it.each(["counter", "withdraw"] as const)("does not partially accept after sibling %s", async (race) => {
    const listing = { id: "listing", sellerId: "seller", status: "active" as const, version: 1 };
    const winner: OfferRecord = {
      id: "winner", listingId: listing.id, sellerId: "seller", buyerId: "buyer",
      amount: "20.00", status: "proposed", version: 1, expiresAt: 10_000,
      createdAt: 0, updatedAt: 0,
    };
    const sibling: OfferRecord = { ...winner, id: "sibling", buyerId: "other" };
    const store = createMemoryOfferStore({ listings: [listing], offers: [winner, sibling] });
    const plan = planAcceptOffer({
      now: 0,
      actorId: "seller", expectedListingVersion: 1, expectedOfferVersion: 1,
      listing, offer: winner, siblingLiveOffers: [sibling],
    });
    if (!plan.ok) throw new Error("accept plan failed");
    const changed = race === "counter"
      ? await counterOfferCommand({ store, actorId: "seller", offerId: sibling.id, amount: "25.00", expectedVersion: 1, now: 0 })
      : await withdrawOfferCommand({ store, actorId: "other", offerId: sibling.id, expectedVersion: 1, now: 0 });
    expect(changed.ok).toBe(true);
    expect(await store.applyPlan(plan)).toEqual({ ok: true });
    expect(await store.getListing(listing.id)).toMatchObject({ status: "reserved", version: 2 });
    expect(await store.getOffer(winner.id)).toMatchObject({ status: "accepted", version: 2 });
    expect(await store.findDealIdByOffer(winner.id)).toBeTruthy();
    expect(await store.getOffer(sibling.id)).toMatchObject({
      status: race === "counter" ? "rejected" : "withdrawn", version: race === "counter" ? 3 : 2,
    });
    const rejected = () => store.outboxEvents().filter((event) => event.eventType === "offer.rejected");
    expect(rejected()).toHaveLength(race === "counter" ? 1 : 0);
    // Repeating the sibling subset cannot resurrect a terminal offer or duplicate its event.
    const siblingSteps = plan.steps.filter((step) =>
      (step.op === "reject_live_offer" && step.id === sibling.id) ||
      (step.op === "outbox" && step.aggregateId === sibling.id));
    expect(await store.applyPlan({ ok: true, steps: siblingSteps })).toEqual({ ok: true });
    expect(rejected()).toHaveLength(race === "counter" ? 1 : 0);
  });
});
