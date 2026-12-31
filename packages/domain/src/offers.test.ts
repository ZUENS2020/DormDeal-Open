import { describe, expect, it } from "vitest";

import {
  counterOfferCommand,
  createMemoryOfferStore,
  createOfferCommand,
  listOffersCommand,
  respondOfferCommand,
  withdrawOfferCommand,
  type OfferRecord,
} from "./offers.js";
import type { ListingRow } from "./offer-deal.js";

const seller = "usr_seller";
const buyer = "usr_buyer";
const otherBuyer = "usr_buyer2";
const outsider = "usr_outsider";

const listing: ListingRow = { id: "lst_live", sellerId: seller, status: "active", version: 7 };

function seed(overrides: { offers?: OfferRecord[]; listing?: ListingRow } = {}) {
  return createMemoryOfferStore({
    listings: [overrides.listing ?? listing],
    offers: overrides.offers ?? [],
  });
}

function proposedOffer(overrides: Partial<OfferRecord> = {}): OfferRecord {
  return {
    id: "off_seed",
    listingId: listing.id,
    buyerId: buyer,
    sellerId: seller,
    amount: "88.00",
    status: "proposed",
    version: 1,
    expiresAt: Date.now() + 60_000,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

const NOW = 1_750_000_000_000;

describe("offer lifecycle on memory store (DOR-34)", () => {
  it("walks create -> counter -> accept and reserves the listing once", async () => {
    const store = seed();
    const created = await createOfferCommand({
      store,
      actorId: buyer,
      listingId: listing.id,
      amount: "80",
      now: NOW,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.status).toBe("proposed");
    expect(created.data.amountFrom).toBe("buyer");
    expect(created.data.mine).toBe(true);

    const countered = await counterOfferCommand({
      store,
      actorId: seller,
      offerId: created.data.offerId,
      amount: "95",
      expectedVersion: 1,
      now: NOW,
    });
    expect(countered.ok).toBe(true);
    if (!countered.ok) return;
    expect(countered.data.status).toBe("countered");
    expect(countered.data.amountFrom).toBe("seller");

    // Buyer (recipient of seller's number) accepts.
    const accepted = await respondOfferCommand({
      store,
      actorId: buyer,
      request: {
        offerId: created.data.offerId,
        decision: "accept",
        expectedVersion: 2,
        expectedListingVersion: 7,
      },
      now: NOW,
    });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;
    expect(accepted.data.status).toBe("accepted");
    expect(accepted.data.dealId).toMatch(/^deal_/);

    const after = await store.getListing(listing.id);
    expect(after).toMatchObject({ status: "reserved", version: 8 });
    const events = store.outboxEvents().map((e) => e.eventType);
    expect(events).toContain("offer.created");
    expect(events).toContain("offer.countered");
    expect(events).toContain("offer.accepted");
    expect(events).toContain("deal.reserved");
  });

  it("accepting rejects the other buyer's live sibling offer", async () => {
    const store = seed({
      offers: [
        proposedOffer({ id: "off_a", buyerId: buyer }),
        proposedOffer({ id: "off_b", buyerId: otherBuyer, amount: "70.00" }),
      ],
    });
    const result = await respondOfferCommand({
      store,
      actorId: seller,
      request: { offerId: "off_a", decision: "accept", expectedVersion: 1, expectedListingVersion: 7 },
      now: NOW,
    });
    expect(result.ok).toBe(true);
    const sibling = await store.getOffer("off_b");
    expect(sibling?.status).toBe("rejected");
    const rejectedEvents = store
      .outboxEvents()
      .filter((e) => e.eventType === "offer.rejected" && e.aggregateId === "off_b");
    expect(rejectedEvents).toHaveLength(1);
  });

  it("seller accepts the buyer's proposal directly", async () => {
    const store = seed({ offers: [proposedOffer()] });
    const result = await respondOfferCommand({
      store,
      actorId: seller,
      request: { offerId: "off_seed", decision: "accept", expectedVersion: 1, expectedListingVersion: 7 },
      now: NOW,
    });
    expect(result.ok).toBe(true);
    expect((await store.getOffer("off_seed"))?.status).toBe("accepted");
  });

  it("reject and withdraw respect author/recipient authority", async () => {
    const store = seed({ offers: [proposedOffer()] });
    // Buyer (author) cannot reject; only the recipient can.
    expect(
      (
        await respondOfferCommand({
          store,
          actorId: buyer,
          request: { offerId: "off_seed", decision: "reject", expectedVersion: 1 },
          now: NOW,
        })
      ).code,
    ).toBe("FORBIDDEN");
    const rejected = await respondOfferCommand({
      store,
      actorId: seller,
      request: { offerId: "off_seed", decision: "reject", expectedVersion: 1 },
      now: NOW,
    });
    expect(rejected.ok).toBe(true);

    const store2 = seed({ offers: [proposedOffer({ status: "countered", version: 2 })] });
    // Recipient cannot withdraw; author (seller while countered) can.
    expect(
      (
        await withdrawOfferCommand({
          store,
          actorId: seller,
          offerId: "off_seed",
          expectedVersion: 2,
          now: NOW,
        })
      ).code,
    ).toBeOneOf(["FORBIDDEN", "INVALID_STATE"]);
    const withdrawn = await withdrawOfferCommand({
      store: store2,
      actorId: seller,
      offerId: "off_seed",
      expectedVersion: 2,
      now: NOW,
    });
    expect(withdrawn.ok).toBe(true);
    expect((await store2.getOffer("off_seed"))?.status).toBe("withdrawn");
  });

  it("blocks sellers offering on their own listing and duplicate live offers", async () => {
    const store = seed();
    expect(
      (
        await createOfferCommand({ store, actorId: seller, listingId: listing.id, amount: "1", now: NOW })
      ).code,
    ).toBe("FORBIDDEN");
    expect(
      (
        await createOfferCommand({ store, actorId: buyer, listingId: listing.id, amount: "10", now: NOW })
      ).ok,
    ).toBe(true);
    const duplicate = await createOfferCommand({
      store,
      actorId: buyer,
      listingId: listing.id,
      amount: "12",
      now: NOW,
    });
    expect(duplicate.code).toBe("CONFLICT");
  });

  it("stale versions return CONFLICT without mutating anything", async () => {
    const store = seed({ offers: [proposedOffer({ version: 3 })] });
    const result = await respondOfferCommand({
      store,
      actorId: seller,
      request: { offerId: "off_seed", decision: "accept", expectedVersion: 1, expectedListingVersion: 7 },
      now: NOW,
    });
    expect(result.code).toBe("CONFLICT");
    expect(await store.getOffer("off_seed")).toMatchObject({ status: "proposed", version: 3 });
    expect(await store.getListing(listing.id)).toMatchObject({ status: "active", version: 7 });
  });

  it("terminal offers reject every further command", async () => {
    const store = seed({ offers: [proposedOffer({ status: "expired", version: 5 })] });
    for (const command of [
      respondOfferCommand({
        store,
        actorId: seller,
        request: { offerId: "off_seed", decision: "accept", expectedVersion: 5, expectedListingVersion: 7 },
        now: NOW,
      }),
      counterOfferCommand({ store, actorId: seller, offerId: "off_seed", amount: "1", expectedVersion: 5, now: NOW }),
      withdrawOfferCommand({ store, actorId: buyer, offerId: "off_seed", expectedVersion: 5, now: NOW }),
    ]) {
      expect((await command).code).toBe("INVALID_STATE");
    }
  });

  it("compensates the listing reserve when the offer CAS loses after reserve", async () => {
    // Simulate: listing snapshot says version 7 / active, but the offer row was
    // already bumped concurrently (version mismatch on update_offer).
    const store = seed({ offers: [proposedOffer({ version: 4 })] });
    const result = await respondOfferCommand({
      store,
      actorId: seller,
      request: { offerId: "off_seed", decision: "accept", expectedVersion: 1, expectedListingVersion: 7 },
      now: NOW,
    });
    expect(result.code).toBe("CONFLICT");
    // The reserve executed first must be rolled back to active.
    expect(await store.getListing(listing.id)).toMatchObject({ status: "active" });
    expect(await store.getOffer("off_seed")).toMatchObject({ status: "proposed", version: 4 });
    expect(store.dealIdOf("off_seed")).toBeNull();
  });

  it("offer.list scopes rows to seller-all / buyer-own and gives new buyers an empty list", async () => {
    const store = seed({
      offers: [
        proposedOffer({ id: "off_a", buyerId: buyer }),
        proposedOffer({ id: "off_b", buyerId: otherBuyer, amount: "70.00" }),
      ],
    });
    const asSeller = await listOffersCommand({ store, actorId: seller, listingId: listing.id });
    expect(asSeller.ok && asSeller.data).toHaveLength(2);
    const asBuyer = await listOffersCommand({ store, actorId: buyer, listingId: listing.id });
    expect(asBuyer.ok && asBuyer.data.map((v) => v.offerId)).toEqual(["off_a"]);
    const asOutsider = await listOffersCommand({ store, actorId: outsider, listingId: listing.id });
    expect(asOutsider).toEqual({ ok: true, data: [] });
  });

  it("offer.list allows the first offer on an empty listing but still rejects a missing listing", async () => {
    const store = seed();
    expect(await listOffersCommand({ store, actorId: buyer, listingId: listing.id })).toEqual({ ok: true, data: [] });
    expect(await listOffersCommand({ store, actorId: buyer, listingId: "lst_missing" })).toEqual({ ok: false, code: "RESOURCE_NOT_FOUND" });
  });

  it("offer.list does not expose or look up other buyers' accepted deals", async () => {
    const store = seed({ offers: [proposedOffer({ status: "accepted" })] });
    let dealLookups = 0;
    store.findDealIdByOffer = async () => { dealLookups += 1; return "deal_private"; };
    expect(await listOffersCommand({ store, actorId: otherBuyer, listingId: listing.id })).toEqual({ ok: true, data: [] });
    expect(dealLookups).toBe(0);
  });

  it("listExpiredLive returns only overdue live rows", async () => {
    const store = seed({
      offers: [
        proposedOffer({ id: "off_old", expiresAt: NOW - 1 }),
        proposedOffer({ id: "off_new", expiresAt: NOW + 60_000 }),
        proposedOffer({ id: "off_dead", status: "rejected", version: 2, expiresAt: NOW - 1 }),
      ],
    });
    const due = await store.listExpiredLive(NOW, 10);
    expect(due.map((row) => row.id)).toEqual(["off_old"]);
  });
});
