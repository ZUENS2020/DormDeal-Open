import { describe, expect, it } from "vitest";

import { counterOfferCommand, createMemoryOfferStore, respondOfferCommand, type OfferRecord } from "./offers.js";

describe("offer expiry before the worker sweep", () => {
  it.each([
    ["proposed", "seller"],
    ["countered", "buyer"],
  ] as const)("refuses accepting or renewing an overdue %s offer", async (status, actorId) => {
    for (const expiresAt of [999, 1000]) {
      const offer: OfferRecord = {
        id: "offer", listingId: "listing", buyerId: "buyer", sellerId: "seller",
        amount: "20.00", status, version: 1, expiresAt, createdAt: 0, updatedAt: 0,
      };
      const store = createMemoryOfferStore({
        listings: [{ id: "listing", sellerId: "seller", status: "active", version: 1 }],
        offers: [offer],
      });
      const accepted = await respondOfferCommand({
        store, actorId, now: 1000,
        request: { offerId: offer.id, decision: "accept", expectedVersion: 1, expectedListingVersion: 1 },
      });
      expect(accepted).toEqual({ ok: false, code: "INVALID_STATE" });
      const countered = await counterOfferCommand({
        store, actorId, now: 1000, offerId: offer.id, expectedVersion: 1, amount: "25.00",
      });
      expect(countered).toEqual({ ok: false, code: "INVALID_STATE" });
      expect(await store.getOffer(offer.id)).toEqual(offer);
      expect(await store.getListing("listing")).toMatchObject({ status: "active", version: 1 });
      expect(await store.findDealIdByOffer(offer.id)).toBeNull();
      expect(store.outboxEvents()).toEqual([]);
    }
  });

  it.each([null, 1001])("allows accepting an unexpired offer (expiresAt=%s)", async (expiresAt) => {
    const store = createMemoryOfferStore({
      listings: [{ id: "listing", sellerId: "seller", status: "active", version: 1 }],
      offers: [{
        id: "offer", listingId: "listing", buyerId: "buyer", sellerId: "seller",
        amount: "20.00", status: "proposed", version: 1, expiresAt, createdAt: 0, updatedAt: 0,
      }],
    });
    const result = await respondOfferCommand({
      store, actorId: "seller", now: 1000,
      request: { offerId: "offer", decision: "accept", expectedVersion: 1, expectedListingVersion: 1 },
    });
    expect(result.ok).toBe(true);
  });
});
