import { describe, expect, it } from "vitest";

import {
  OFFER_ID_PATTERN,
  OfferAmountSchema,
  OfferCounterInputSchema,
  OfferCreateInputSchema,
  OfferListInputSchema,
  OfferListViewSchema,
  OfferRespondInputSchema,
  OfferViewSchema,
  OfferWithdrawInputSchema,
} from "./offers.js";

const LISTING_ID = "lst_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8";
const OFFER_ID = "off_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8";

describe("OfferCreateInputSchema (DOR-34)", () => {
  it("accepts canonical inputs and normalizes numeric amounts", () => {
    expect(OfferCreateInputSchema.parse({ listingId: LISTING_ID, amount: "88.50" })).toEqual({
      listingId: LISTING_ID,
      amount: "88.5",
    });
    expect(OfferCreateInputSchema.parse({ listingId: LISTING_ID, amount: 120 }).amount).toBe("120");
  });

  it("rejects malformed ids, unknown keys, and bad amounts", () => {
    expect(OfferCreateInputSchema.safeParse({ listingId: "lst_x", amount: "10" }).success).toBe(false);
    expect(
      OfferCreateInputSchema.safeParse({ listingId: LISTING_ID, amount: "10", note: "hi" }).success,
    ).toBe(false);
    // Consistent with DraftMoneyInputSchema: extra decimals are rounded to 2 places.
    expect(OfferCreateInputSchema.parse({ listingId: LISTING_ID, amount: "10.123" }).amount).toBe(
      "10.12",
    );
    expect(OfferCreateInputSchema.safeParse({ listingId: LISTING_ID, amount: "-5" }).success).toBe(false);
    expect(OfferCreateInputSchema.safeParse({ listingId: LISTING_ID, amount: "abc" }).success).toBe(
      false,
    );
    expect(
      OfferCreateInputSchema.safeParse({ listingId: LISTING_ID, amount: "123456789" }).success,
    ).toBe(false);
    expect(OfferCreateInputSchema.safeParse({ listingId: LISTING_ID }).success).toBe(false);
  });
});

describe("OfferAmountSchema (DOR-34)", () => {
  it("coerces decimal-like objects", () => {
    expect(OfferAmountSchema.parse({ d: ["8", "8"], e: [1], s: 1 })).toBe("88");
    expect(OfferAmountSchema.parse("0.01")).toBe("0.01");
  });
  it.each(["0", "0.00", 0, "0.004", { d: ["0"], e: [0], s: 1 }])("rejects zero after decimal normalization: %j", (amount) => {
    expect(OfferAmountSchema.safeParse(amount).success).toBe(false);
    expect(OfferCreateInputSchema.safeParse({ listingId: LISTING_ID, amount }).success).toBe(false);
    expect(OfferCounterInputSchema.safeParse({ offerId: OFFER_ID, amount, expectedVersion: 1 }).success).toBe(false);
  });

  it("retains string-decimal precision and rounding at the positive boundary", () => {
    expect(OfferAmountSchema.parse("0.005")).toBe("0.01");
    expect(OfferAmountSchema.parse("99999999.99")).toBe("99999999.99");
  });

});

describe("OfferCounterInputSchema (DOR-34)", () => {
  it("requires offer id, amount, and expected version", () => {
    expect(
      OfferCounterInputSchema.parse({ offerId: OFFER_ID, amount: "60", expectedVersion: 2 }),
    ).toEqual({ offerId: OFFER_ID, amount: "60", expectedVersion: 2 });
    expect(
      OfferCounterInputSchema.safeParse({ offerId: OFFER_ID, amount: "60", expectedVersion: 0 }).success,
    ).toBe(false);
  });
});

describe("OfferRespondInputSchema (DOR-34)", () => {
  it("requires expectedListingVersion only for accept", () => {
    const reject = OfferRespondInputSchema.safeParse({
      offerId: OFFER_ID,
      decision: "reject",
      expectedVersion: 3,
    });
    expect(reject.success).toBe(true);

    const missing = OfferRespondInputSchema.safeParse({
      offerId: OFFER_ID,
      decision: "accept",
      expectedVersion: 3,
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(missing.error.issues[0].path).toContain("expectedListingVersion");
    }

    const accept = OfferRespondInputSchema.safeParse({
      offerId: OFFER_ID,
      decision: "accept",
      expectedVersion: 3,
      expectedListingVersion: 5,
    });
    expect(accept.success).toBe(true);
  });
});

describe("OfferWithdrawInputSchema (DOR-34)", () => {
  it("requires offer id and expected version", () => {
    expect(OfferWithdrawInputSchema.parse({ offerId: OFFER_ID, expectedVersion: 1 })).toEqual({
      offerId: OFFER_ID,
      expectedVersion: 1,
    });
    expect(OfferWithdrawInputSchema.safeParse({ offerId: OFFER_ID }).success).toBe(false);
  });
});

describe("OfferListInputSchema (DOR-34)", () => {
  it("takes exactly one listing id", () => {
    expect(OfferListInputSchema.parse({ listingId: LISTING_ID })).toEqual({ listingId: LISTING_ID });
    expect(OfferListInputSchema.safeParse({}).success).toBe(false);
    expect(OfferListInputSchema.safeParse({ listingId: LISTING_ID, buyerId: "u" }).success).toBe(false);
  });
});

describe("OfferViewSchema (DOR-34)", () => {
  it("round-trips a full view", () => {
    const view = {
      offerId: OFFER_ID,
      listingId: LISTING_ID,
      buyerId: "usr_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8",
      sellerId: "usr_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z9",
      amount: "88.5",
      status: "proposed",
      amountFrom: "buyer",
      version: 1,
      expiresAt: 1760000000000,
      createdAt: 1759900000000,
      updatedAt: 1759900000000,
      mine: true,
      dealId: null,
    };
    expect(OfferViewSchema.parse(view)).toEqual(view);
    expect(OFFER_ID_PATTERN.test(view.offerId)).toBe(true);
    expect(OFFER_ID_PATTERN.test("off_short")).toBe(false);
  });
});

describe("OfferListViewSchema (DOR-34)", () => {
  const view = {
    offerId: OFFER_ID,
    listingId: LISTING_ID,
    buyerId: "usr_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8",
    sellerId: "usr_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z9",
    amount: "88.5",
    status: "countered",
    amountFrom: "seller",
    version: 2,
    expiresAt: null,
    createdAt: 1759900000000,
    updatedAt: 1759900000000,
    mine: false,
    dealId: null,
  };

  it("accepts arrays of views and rejects polluted entries", () => {
    expect(OfferListViewSchema.parse([view])).toHaveLength(1);
    expect(OfferListViewSchema.parse([])).toEqual([]);
    expect(OfferListViewSchema.safeParse({ items: [view] }).success).toBe(false);
    expect(OfferListViewSchema.safeParse([{ ...view, status: "haggling" }]).success).toBe(false);
  });
});
