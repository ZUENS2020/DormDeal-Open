import { describe, expect, it } from "vitest";

import { planAcceptOffer, planCreateOffer } from "./offer-deal.js";
import { createMemoryOfferStore, type OfferRecord } from "./offers.js";
import { sqlForStep } from "./tx.js";

const listing = { id: "listing", sellerId: "seller", status: "active" as const, version: 1 };
const winner: OfferRecord = {
  id: "winner", listingId: listing.id, sellerId: "seller", buyerId: "buyer",
  amount: "20.00", status: "proposed", version: 1, expiresAt: 10_000,
  createdAt: 0, updatedAt: 0,
};

describe("create versus listing reserve", () => {
  it("rejects an offer created after the accept snapshot but before reservation", async () => {
    const store = createMemoryOfferStore({ listings: [listing], offers: [winner] });
    const accept = planAcceptOffer({
      now: 0, actorId: "seller", expectedListingVersion: 1, expectedOfferVersion: 1,
      listing, offer: winner, siblingLiveOffers: [],
    });
    const create = planCreateOffer({
      actorId: "other", amount: "15.00", listing, existingLive: null, now: 0, ttlMs: 10_000,
    });
    if (!accept.ok || !create.ok) throw new Error("plan failed");
    expect(await store.applyPlan(create)).toEqual({ ok: true });
    expect(await store.applyPlan(accept)).toEqual({ ok: true });
    const rows = await store.listByListing(listing.id);
    expect(rows.find((row) => row.buyerId === "other")).toMatchObject({ status: "rejected", version: 2 });
    expect(rows.find((row) => row.id === winner.id)).toMatchObject({ status: "accepted" });
    expect(await store.getListing(listing.id)).toMatchObject({ status: "reserved" });
    expect(store.outboxEvents().filter((event) => event.eventType === "offer.rejected")).toHaveLength(1);
  });

  it.each(["reserved", "new_version"] as const)("rejects a stale create after listing %s", async (change) => {
    const store = createMemoryOfferStore({ listings: [listing] });
    const create = planCreateOffer({
      actorId: "other", amount: "15.00", listing, existingLive: null, now: 0, ttlMs: 10_000,
    });
    if (!create.ok) throw new Error("plan failed");
    store.seedListing({ ...listing, status: change === "reserved" ? "reserved" : "active", version: 2 });
    expect(await store.applyPlan(create)).toMatchObject({ ok: false, code: "CONFLICT" });
    expect(await store.listByListing(listing.id)).toEqual([]);
    expect(store.outboxEvents()).toEqual([]);
  });

  it("carries listing CAS into the atomic create SQL", () => {
    const plan = planCreateOffer({
      actorId: "other", amount: "15.00", listing, existingLive: null, now: 0, ttlMs: 10_000,
    });
    if (!plan.ok) throw new Error("plan failed");
    const insert = plan.steps[0];
    if (!insert || insert.op !== "insert_offer") throw new Error("missing insert");
    expect(insert.expectedListingVersion).toBe(1);
    const rendered = sqlForStep(insert);
    expect(rendered.sql).toContain("FROM listings l LEFT JOIN offers o");
    expect(rendered.sql).toContain("WHERE l.id = ? AND l.status = 'active'");
    expect(rendered.sql).toContain("l.version = ?)");
    expect(rendered.sql).toContain("o.listing_id = l.id");
    expect(rendered.sql).toContain("(o.id <=> NULL) FOR UPDATE");
    expect(rendered.params.slice(6)).toEqual(["other", listing.id, 1, 1]);
  });
});
