import { describe, expect, it } from "vitest";

import { paintOfferStrip } from "../services/offer-view";
import type { OfferView } from "@dormdeal/contracts";

const NOW = 1_760_000_000_000;

function offer(overrides: Partial<OfferView>): OfferView {
  return {
    offerId: "off_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8",
    listingId: "lst_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8",
    buyerId: "usr_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8",
    sellerId: "usr_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z9",
    amount: "88.5",
    status: "proposed",
    amountFrom: "buyer",
    version: 1,
    expiresAt: NOW + 47 * 3_600_000,
    createdAt: NOW - 3_600_000,
    updatedAt: NOW - 3_600_000,
    mine: true,
    dealId: null,
    ...overrides,
  };
}

describe("paintOfferStrip (DOR-34)", () => {
  it("offers the create entry when the buyer has no live offer yet", () => {
    const strip = paintOfferStrip({ offers: [], myRole: "buyer", peerUserId: offer({}).sellerId, listingActive: true, now: NOW });
    expect(strip.visible).toBe(false);
    expect(strip.createRow).toBe(true);
  });

  it("sellers never see the create entry", () => {
    const strip = paintOfferStrip({ offers: [], myRole: "seller", peerUserId: offer({}).buyerId, listingActive: true, now: NOW });
    expect(strip.visible).toBe(false);
    expect(strip.createRow).toBe(false);
  });

  it("buyer waiting on own proposal: withdraw only, with ttl countdown", () => {
    const strip = paintOfferStrip({
      offers: [offer({ status: "proposed", amountFrom: "buyer", mine: true })],
      myRole: "buyer", peerUserId: offer({}).sellerId,
      listingActive: true,
      now: NOW,
    });
    expect(strip.visible).toBe(true);
    expect(strip.statusText).toBe("等待对方回应");
    expect(strip.canWithdraw).toBe(true);
    expect(strip.canAccept || strip.canCounter || strip.canReject).toBe(false);
    expect(strip.countdown).toBe("47小时后失效");
  });

  it("buyer seeing a counter: accept / counter / reject", () => {
    const strip = paintOfferStrip({
      offers: [offer({ status: "countered", amountFrom: "seller", mine: true, version: 2 })],
      myRole: "buyer", peerUserId: offer({}).sellerId,
      listingActive: true,
      now: NOW,
    });
    expect(strip.statusText).toBe("对方还价");
    expect(strip.canAccept && strip.canCounter && strip.canReject).toBe(true);
    expect(strip.canWithdraw).toBe(false);
  });

  it("seller seeing a fresh proposal: accept / counter / reject", () => {
    const strip = paintOfferStrip({
      offers: [offer({ status: "proposed", amountFrom: "buyer", mine: false })],
      myRole: "seller", peerUserId: offer({}).buyerId,
      listingActive: true,
      now: NOW,
    });
    expect(strip.statusText).toBe("收到出价");
    expect(strip.canAccept && strip.canCounter && strip.canReject).toBe(true);
    expect(strip.canWithdraw).toBe(false);
  });

  it("buyer only tracks own offer; other buyers' rows are ignored", () => {
    const strip = paintOfferStrip({
      offers: [offer({ status: "proposed", amountFrom: "buyer", mine: false })],
      myRole: "buyer", peerUserId: offer({}).sellerId,
      listingActive: true,
      now: NOW,
    });
    expect(strip.visible).toBe(false);
    expect(strip.createRow).toBe(true);
  });

  it("accepted offer renders the locked deal strip with no actions", () => {
    const strip = paintOfferStrip({
      offers: [offer({ status: "accepted", version: 3, dealId: "deal_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8" })],
      myRole: "seller", peerUserId: offer({}).buyerId,
      listingActive: false,
      now: NOW,
    });
    expect(strip.visible).toBe(true);
    expect(strip.statusText).toBe("已按此价成交");
    expect(strip.tone).toBe("accent");
    expect(strip.amount).toBe("88.5");
    expect(strip.canAccept || strip.canCounter || strip.canReject || strip.canWithdraw).toBe(false);
  });

  it("disables every action once the listing is no longer active", () => {
    const strip = paintOfferStrip({
      offers: [offer({ status: "proposed", amountFrom: "buyer", mine: false })],
      myRole: "seller", peerUserId: offer({}).buyerId,
      listingActive: false,
      now: NOW,
    });
    expect(strip.visible).toBe(true);
    expect(strip.canAccept || strip.canCounter || strip.canReject || strip.canWithdraw).toBe(false);
  });

  it("formats near-expiry countdowns in minutes", () => {
    const strip = paintOfferStrip({
      offers: [offer({ status: "proposed", amountFrom: "buyer", mine: true, expiresAt: NOW + 20 * 60_000 })],
      myRole: "buyer", peerUserId: offer({}).sellerId,
      listingActive: true,
      now: NOW,
    });
    expect(strip.countdown).toBe("20分钟内失效");
  });
  it.each(["proposed", "accepted"] as const)("seller ignores another buyer's newer %s offer", (status) => {
    const own = offer({ offerId: "off_peer", mine: false });
    const unrelated = offer({ offerId: "off_other", buyerId: "usr_other", status, mine: false });
    const strip = paintOfferStrip({
      offers: [unrelated, own], myRole: "seller", peerUserId: own.buyerId, listingActive: true, now: NOW,
    });
    expect(strip.offerId).toBe("off_peer");
    expect(strip.statusText).toBe("收到出价");
    expect(strip.canAccept).toBe(true);
  });

  it("does not show a deal accepted with another buyer in the current conversation", () => {
    const strip = paintOfferStrip({
      offers: [offer({ buyerId: "usr_other", status: "accepted", mine: false })],
      myRole: "seller", peerUserId: offer({}).buyerId, listingActive: false, now: NOW,
    });
    expect(strip.visible).toBe(false);
    expect(strip.offerId).toBe("");
  });

  it("buyer ignores accepted offers that are not theirs or belong to a different peer", () => {
    const strip = paintOfferStrip({
      offers: [offer({ status: "accepted", mine: false }), offer({ status: "accepted", sellerId: "usr_other" })],
      myRole: "buyer", peerUserId: offer({}).sellerId, listingActive: true, now: NOW,
    });
    expect(strip.visible).toBe(false);
    expect(strip.createRow).toBe(true);
  });

  it.each(["buyer", "seller"] as const)("disables overdue live-offer actions for the %s before the worker sweep", (myRole) => {
    const row = offer({ expiresAt: NOW, mine: myRole === "buyer" });
    const strip = paintOfferStrip({
      offers: [row], myRole, peerUserId: myRole === "buyer" ? row.sellerId : row.buyerId,
      listingActive: true, now: NOW,
    });
    expect(strip.statusText).toBe("出价已到期");
    expect(strip.countdown).toBe("已到期");
    expect(strip.canAccept || strip.canCounter || strip.canReject || strip.canWithdraw).toBe(false);
    expect(strip.createRow).toBe(false);
  });

});
