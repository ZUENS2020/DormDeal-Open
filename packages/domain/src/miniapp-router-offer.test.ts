import { describe, expect, it } from "vitest";

import { handleMiniappRequest } from "./miniapp-router.js";
import { createMemoryOfferStore } from "./offers.js";
import type { OfferRecord } from "./offers.js";

const seller = "usr_seller";
const buyer = "usr_buyer";

function verifiedDeps(profileId: string) {
  const actor = {
    profileId,
    created: false,
    accountStatus: "active" as const,
    campusStatus: "verified" as const,
    role: "user" as const,
    nickname: null,
    schoolId: "sch_xidian",
    schoolName: "西安电子科技大学",
  };
  return {
    now: () => 1_750_000_000_000,
    hmacSecret: "test-secret-that-is-at-least-32-bytes",
    hmacKeyVersion: "v1",
    identity: { openid: `openid-${profileId}`, appid: "wx_test" },
    profiles: {
      findByOpenidHmac: async () => actor,
      findOrCreateByOpenidHmac: async () => ({ ...actor, created: true }),
    },
  };
}

function seedOffer(overrides: Partial<OfferRecord> = {}): OfferRecord {
  return {
    id: "off_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8",
    listingId: "lst_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8",
    buyerId: buyer,
    sellerId: seller,
    amount: "88.00",
    status: "proposed",
    version: 1,
    expiresAt: 1_800_000_000_000,
    createdAt: 1_740_000_000_000,
    updatedAt: 1_740_000_000_000,
    ...overrides,
  };
}

const LISTING_ID = "lst_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8";
const OFFER_ID = "off_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8";

describe("offer routes (DOR-34)", () => {
  it("creates an offer through offer.create and rejects invalid amounts", async () => {
    const offers = createMemoryOfferStore();
    offers.seedListing({ id: LISTING_ID, sellerId: seller, status: "active", version: 1 });
    const res = await handleMiniappRequest(
      { action: "offer.create", requestId: "req_offer_create", input: { listingId: LISTING_ID, amount: "80" } },
      { ...verifiedDeps(buyer), offers },
    );
    expect(res).toMatchObject({ ok: true, data: { status: "proposed", amount: "80", mine: true } });

    const bad = await handleMiniappRequest(
      { action: "offer.create", requestId: "req_offer_bad", input: { listingId: LISTING_ID, amount: "abc" } },
      { ...verifiedDeps(buyer), offers },
    );
    expect(bad).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
  });

  it("requires campus verification before creating offers", async () => {
    const offers = createMemoryOfferStore();
    offers.seedListing({ id: LISTING_ID, sellerId: seller, status: "active", version: 1 });
    const deps = verifiedDeps(buyer);
    const unverified = { ...deps, profiles: { ...deps.profiles, findByOpenidHmac: async () => ({ ...deps.profiles.findByOpenidHmac, campusStatus: "unverified" as const }) } };
    const res = await handleMiniappRequest(
      { action: "offer.create", requestId: "req_offer_campus", input: { listingId: LISTING_ID, amount: "80" } },
      { ...unverified, offers },
    );
    expect(res).toMatchObject({ ok: false, error: { code: "CAMPUS_REQUIRED" } });
  });

  it("serves the full respond/withdraw flow with stable error codes", async () => {
    const offers = createMemoryOfferStore({ offers: [seedOffer()] });
    offers.seedListing({ id: LISTING_ID, sellerId: seller, status: "active", version: 1 });

    const wrongActor = await handleMiniappRequest(
      {
        action: "offer.respond",
        requestId: "req_resp_forbidden",
        input: { offerId: OFFER_ID, decision: "accept", expectedVersion: 1, expectedListingVersion: 1 },
      },
      { ...verifiedDeps(buyer), offers },
    );
    expect(wrongActor).toMatchObject({ ok: false, error: { code: "FORBIDDEN" } });

    const accepted = await handleMiniappRequest(
      {
        action: "offer.respond",
        requestId: "req_resp_ok",
        input: { offerId: OFFER_ID, decision: "accept", expectedVersion: 1, expectedListingVersion: 1 },
      },
      { ...verifiedDeps(seller), offers },
    );
    expect(accepted).toMatchObject({ ok: true, data: { status: "accepted" } });

    const repeat = await handleMiniappRequest(
      {
        action: "offer.respond",
        requestId: "req_resp_repeat",
        input: { offerId: OFFER_ID, decision: "accept", expectedVersion: 1, expectedListingVersion: 1 },
      },
      { ...verifiedDeps(seller), offers },
    );
    expect(repeat).toMatchObject({ ok: false, error: { code: "INVALID_STATE" } });
  });

  it("counts, counters, and withdraws via the counter/withdraw routes", async () => {
    const offers = createMemoryOfferStore({ offers: [seedOffer()] });
    offers.seedListing({ id: LISTING_ID, sellerId: seller, status: "active", version: 1 });

    const countered = await handleMiniappRequest(
      {
        action: "offer.counter",
        requestId: "req_counter",
        input: { offerId: OFFER_ID, amount: "95", expectedVersion: 1 },
      },
      { ...verifiedDeps(seller), offers },
    );
    expect(countered).toMatchObject({ ok: true, data: { status: "countered", amount: "95" } });

    // After the seller's counter the current amount is the seller's, so only the
    // seller may withdraw it (the negotiation row turns terminal).
    const withdrawn = await handleMiniappRequest(
      {
        action: "offer.withdraw",
        requestId: "req_withdraw",
        input: { offerId: OFFER_ID, expectedVersion: 2 },
      },
      { ...verifiedDeps(seller), offers },
    );
    expect(withdrawn).toMatchObject({ ok: true, data: { status: "withdrawn" } });
  });

  it("scopes offer.list to the listing participants", async () => {
    const offers = createMemoryOfferStore({ offers: [seedOffer()] });
    offers.seedListing({ id: LISTING_ID, sellerId: seller, status: "active", version: 1 });
    const asSeller = await handleMiniappRequest(
      { action: "offer.list", requestId: "req_list_seller", input: { listingId: LISTING_ID } },
      { ...verifiedDeps(seller), offers },
    );
    expect(asSeller).toMatchObject({ ok: true });
    const asOutsider = await handleMiniappRequest(
      { action: "offer.list", requestId: "req_list_out", input: { listingId: LISTING_ID } },
      { ...verifiedDeps("usr_outsider"), offers },
    );
    expect(asOutsider).toMatchObject({ ok: true, data: [] });
  });

  it("still requires campus verification to list offers", async () => {
    const deps = verifiedDeps(buyer);
    const actor = await deps.profiles.findByOpenidHmac();
    const offers = createMemoryOfferStore();
    offers.seedListing({ id: LISTING_ID, sellerId: seller, status: "active", version: 1 });
    const result = await handleMiniappRequest(
      { action: "offer.list", requestId: "req_list_unverified", input: { listingId: LISTING_ID } },
      { ...deps, offers, profiles: { ...deps.profiles, findByOpenidHmac: async () => ({ ...actor, campusStatus: "unverified" as const }) } },
    );
    expect(result).toMatchObject({ ok: false, error: { code: "CAMPUS_REQUIRED" } });
  });

  it("fails with INTERNAL when no offer store is configured", async () => {
    const res = await handleMiniappRequest(
      { action: "offer.create", requestId: "req_offer_internal", input: { listingId: LISTING_ID, amount: "80" } },
      verifiedDeps(buyer),
    );
    expect(res).toMatchObject({ ok: false, error: { code: "INTERNAL" } });
  });
});
