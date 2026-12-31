import type { OfferView } from "@dormdeal/contracts";

export type OfferStrip = {
  visible: boolean;
  offerId: string;
  version: number;
  amount: string;
  statusText: string;
  tone: string;
  countdown: string;
  hint: string;
  canAccept: boolean;
  canCounter: boolean;
  canReject: boolean;
  canWithdraw: boolean;
  createRow: boolean;
};

export const EMPTY_OFFER_STRIP: OfferStrip = {
  visible: false,
  offerId: "",
  version: 0,
  amount: "",
  statusText: "",
  tone: "muted",
  countdown: "",
  hint: "",
  canAccept: false,
  canCounter: false,
  canReject: false,
  canWithdraw: false,
  createRow: false,
};

function countdownLabel(expiresAt: number | null, now: number): string {
  if (expiresAt === null) return "";
  const leftMs = expiresAt - now;
  if (leftMs <= 0) return "已到期";
  const hours = Math.floor(leftMs / 3_600_000);
  if (hours >= 1) return `${hours}小时后失效`;
  return `${Math.max(1, Math.floor(leftMs / 60_000))}分钟内失效`;
}

/**
 * DOR-34: one offer row per (listing, buyer) chat. The strip shows the offer
 * this conversation is about — my live offer as the buyer, the freshest live
 * offer from the current peer as the seller, or their accepted fact. Recipients
 * (the party whose number it is NOT) get accept/counter/reject; the author
 * gets withdraw. IM 卡片只投影业务结果，不展示谈判细节。
 */
export function paintOfferStrip(input: {
  offers: OfferView[];
  myRole: "buyer" | "seller";
  peerUserId: string;
  listingActive: boolean;
  now: number;
}): OfferStrip {
  const { myRole, listingActive, now, peerUserId } = input;
  // Filter before selecting either accepted or live facts: sellers receive all
  // buyers' rows from the API, but this strip belongs to one conversation only.
  const offers = input.offers.filter((offer) =>
    myRole === "seller" ? offer.buyerId === peerUserId : offer.mine && offer.sellerId === peerUserId,
  );
  const accepted = offers.find((offer) => offer.status === "accepted");
  if (accepted) {
    return {
      ...EMPTY_OFFER_STRIP,
      visible: true,
      offerId: accepted.offerId,
      version: accepted.version,
      amount: accepted.amount ?? "0",
      statusText: "已按此价成交",
      tone: "accent",
      hint: accepted.dealId ? "商品已为你们锁定，线下当面完成钱货两清。" : "",
    };
  }
  const live = offers.find((offer) => offer.status === "proposed" || offer.status === "countered");
  if (live) {
    const iAmRecipient = live.amountFrom !== myRole;
    const expired = live.expiresAt !== null && live.expiresAt <= now;
    const actionable = listingActive && !expired;
    const incoming = live.status === "countered" ? "对方还价" : "收到出价";
    return {
      visible: true,
      offerId: live.offerId,
      version: live.version,
      amount: live.amount ?? "0",
      statusText: expired ? "出价已到期" : iAmRecipient ? incoming : "等待对方回应",
      tone: "attention",
      countdown: countdownLabel(live.expiresAt, now),
      hint: expired ? "等待刷新出价状态。" : iAmRecipient ? "接受后商品立即锁定给你们俩。" : "对方回复前可撤回或等过期自动结束。",
      canAccept: iAmRecipient && actionable,
      canCounter: iAmRecipient && actionable,
      canReject: iAmRecipient && actionable,
      canWithdraw: !iAmRecipient && actionable,
      createRow: false,
    };
  }
  if (myRole === "buyer" && listingActive) {
    return { ...EMPTY_OFFER_STRIP, createRow: true };
  }
  return { ...EMPTY_OFFER_STRIP };
}
