import { newId } from "@dormdeal/shared";

export type OfferStatus =
  | "proposed"
  | "countered"
  | "accepted"
  | "rejected"
  | "withdrawn"
  | "expired";

export type DealStatus =
  | "proposed"
  | "accepted"
  | "payment_held"
  | "meeting"
  | "completed"
  | "cancelled"
  | "disputed"
  | "refunded"
  | "expired";

export type ListingTradeStatus = "active" | "reserved" | "sold";

export type TxStep =
  | { op: "reject_live_offer"; id: string }
  | { op: "update_offer"; id: string; status: OfferStatus; version: number; amount?: string; expiresAt?: number }
  | {
      op: "insert_offer";
      expectedListingVersion?: number;
      id: string;
      listingId: string;
      buyerId: string;
      sellerId: string;
      amount: string;
      expiresAt: number;
    }
  | {
      op: "insert_deal";
      id: string;
      listingId: string;
      offerId: string;
      buyerId: string;
      sellerId: string;
      price: string;
    }
  | { op: "update_listing"; id: string; status: ListingTradeStatus; version: number }
  | { op: "update_deal"; id: string; status: DealStatus; version: number }
  | {
      op: "append_deal_event";
      id: string;
      dealId: string;
      actorId: string;
      eventType: string;
      fromStatus: string;
      toStatus: string;
    }
  | {
      op: "outbox";
      id: string;
      eventType: string;
      aggregateId: string;
      aggregateType?: "offer" | "deal" | "listing";
      payload?: Record<string, unknown>;
    };

export type DomainFailure = {
  ok: false;
  code: "FORBIDDEN" | "INVALID_STATE" | "CONFLICT" | "RESOURCE_NOT_FOUND";
  message: string;
};

export type DomainPlan = { ok: true; steps: TxStep[] };

export type OfferRow = {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  amount: string;
  status: OfferStatus;
  version: number;
  /** Epoch ms; null when the offer has no expiry. Additive for DOR-34. */
  expiresAt?: number | null;
};

export type ListingRow = {
  id: string;
  sellerId: string;
  status: ListingTradeStatus | "draft" | "removed" | "blocked" | "expired";
  version: number;
};

export type DealRow = {
  id: string;
  listingId: string;
  buyerId: string;
  sellerId: string;
  acceptedOfferId: string;
  status: DealStatus;
  version: number;
};

function conflict(message: string): DomainFailure {
  return { ok: false, code: "CONFLICT", message };
}

function invalid(message: string): DomainFailure {
  return { ok: false, code: "INVALID_STATE", message };
}

/**
 * Whose number the current amount is: "buyer" while proposed, "seller" while countered.
 * Terminal statuses keep the last setter.
 */
export function offerAmountAuthor(status: OfferStatus): "buyer" | "seller" {
  return status === "countered" ? "seller" : "buyer";
}

/** The party who may accept / reject / counter the current amount. */
export function offerRecipient(offer: Pick<OfferRow, "buyerId" | "sellerId" | "status">): string {
  return offerAmountAuthor(offer.status) === "buyer" ? offer.sellerId : offer.buyerId;
}

/** The party who set the current amount and may withdraw it. */
export function offerAuthor(offer: Pick<OfferRow, "buyerId" | "sellerId" | "status">): string {
  return offerAmountAuthor(offer.status) === "buyer" ? offer.buyerId : offer.sellerId;
}

export function isLiveOfferStatus(status: OfferStatus): boolean {
  return status === "proposed" || status === "countered";
}

export function planAcceptOffer(input: {
  now: number;
  actorId: string;
  expectedListingVersion: number;
  expectedOfferVersion: number;
  listing: ListingRow | null;
  offer: OfferRow | null;
  /** Other live offers on the same listing (any buyer) that must be rejected. */
  siblingLiveOffers?: OfferRow[];
}): DomainPlan | DomainFailure {
  if (!input.listing || !input.offer) {
    return { ok: false, code: "RESOURCE_NOT_FOUND", message: "listing or offer missing" };
  }
  const { listing, offer } = input;
  if (listing.id !== offer.listingId || listing.sellerId !== offer.sellerId) {
    return { ok: false, code: "RESOURCE_NOT_FOUND", message: "offer does not belong to listing" };
  }
  if (input.actorId !== offerRecipient(offer)) {
    return { ok: false, code: "FORBIDDEN", message: "only the recipient of the current amount can accept" };
  }
  if (listing.status !== "active") {
    return invalid("listing is not active");
  }
  if (!isLiveOfferStatus(offer.status) || (offer.expiresAt != null && offer.expiresAt <= input.now)) {
    return invalid("offer cannot be accepted");
  }
  if (
    input.listing.version !== input.expectedListingVersion ||
    input.offer.version !== input.expectedOfferVersion
  ) {
    return conflict("version mismatch");
  }
  const dealId = newId("deal_");
  const base: TxStep[] = [
    // Reserve step runs first: it is the cross-aggregate mutex. If any later CAS
    // step loses a race, the store compensates by un-reserving this exact version.
    {
      op: "update_listing",
      id: listing.id,
      status: "reserved",
      version: listing.version + 1,
    },
    {
      op: "update_offer",
      id: offer.id,
      status: "accepted",
      version: offer.version + 1,
    },
    {
      op: "insert_deal",
      id: dealId,
      listingId: listing.id,
      offerId: offer.id,
      buyerId: offer.buyerId,
      sellerId: offer.sellerId,
      price: offer.amount,
    },
    {
      op: "append_deal_event",
      id: newId("ev_"),
      dealId,
      actorId: input.actorId,
      eventType: "reserved",
      fromStatus: "none",
      toStatus: "accepted",
    },
    {
      op: "outbox",
      id: newId("ox_"),
      eventType: "offer.accepted",
      aggregateId: offer.id,
      aggregateType: "offer",
      payload: {
        offerId: offer.id,
        listingId: listing.id,
        buyerId: offer.buyerId,
        sellerId: offer.sellerId,
        amount: offer.amount,
        actorId: input.actorId,
      },
    },
    {
      op: "outbox",
      id: newId("ox_"),
      eventType: "deal.reserved",
      aggregateId: listing.id,
      aggregateType: "listing",
      payload: { profileId: offer.buyerId, listingId: listing.id, wantedId: "" },
    },
  ];
  return refreshAcceptSiblingSteps({ ok: true, steps: base }, input.siblingLiveOffers ?? []);
}

/** Refresh competing offers after the listing reserve mutex has been acquired. */
export function refreshAcceptSiblingSteps(plan: DomainPlan, currentOffers: OfferRow[]): DomainPlan {
  const deal = plan.steps.find((step) => step.op === "insert_deal");
  const event = plan.steps.find((step) => step.op === "append_deal_event");
  if (!deal || deal.op !== "insert_deal" || !event || event.op !== "append_deal_event") return plan;
  const siblings = currentOffers.filter((offer) =>
    offer.id !== deal.offerId && offer.listingId === deal.listingId && isLiveOfferStatus(offer.status));
  const siblingSteps: TxStep[] = siblings.flatMap((sibling) => [
    { op: "reject_live_offer" as const, id: sibling.id },
    {
      op: "outbox" as const,
      id: newId("ox_"),
      eventType: "offer.rejected",
      aggregateId: sibling.id,
      aggregateType: "offer" as const,
      payload: {
        offerId: sibling.id,
        listingId: deal.listingId,
        buyerId: sibling.buyerId,
        sellerId: sibling.sellerId,
        actorId: event.actorId,
        reason: "superseded",
      },
    },
  ]);
  const steps = plan.steps.filter((step) =>
    step.op !== "reject_live_offer" &&
    !(step.op === "outbox" && step.eventType === "offer.rejected" && step.payload?.reason === "superseded"));
  const insertIndex = steps.findIndex((step) => step.op === "insert_deal");
  return { ok: true, steps: [...steps.slice(0, insertIndex), ...siblingSteps, ...steps.slice(insertIndex)] };
}

export function planCancelDeal(input: {
  actorId: string;
  expectedDealVersion: number;
  expectedListingVersion: number;
  listing: ListingRow | null;
  deal: DealRow | null;
}): DomainPlan | DomainFailure {
  if (!input.listing || !input.deal) {
    return { ok: false, code: "RESOURCE_NOT_FOUND", message: "listing or deal missing" };
  }
  const participant = input.actorId === input.deal.buyerId || input.actorId === input.deal.sellerId;
  if (!participant) {
    return { ok: false, code: "FORBIDDEN", message: "only participants can cancel" };
  }
  if (input.deal.status === "completed" || input.deal.status === "disputed") {
    return invalid("deal cannot be cancelled");
  }
  if (input.listing.status !== "reserved") {
    return invalid("listing is not reserved");
  }
  if (
    input.deal.version !== input.expectedDealVersion ||
    input.listing.version !== input.expectedListingVersion
  ) {
    return conflict("version mismatch");
  }
  return {
    ok: true,
    steps: [
      {
        op: "update_deal",
        id: input.deal.id,
        status: "cancelled",
        version: input.deal.version + 1,
      },
      {
        op: "update_listing",
        id: input.listing.id,
        status: "active",
        version: input.listing.version + 1,
      },
      {
        op: "append_deal_event",
        id: newId("ev_"),
        dealId: input.deal.id,
        actorId: input.actorId,
        eventType: "cancelled",
        fromStatus: input.deal.status,
        toStatus: "cancelled",
      },
      { op: "outbox", id: newId("ox_"), eventType: "deal.cancelled", aggregateId: input.deal.id },
    ],
  };
}

export function planConfirmDealCompletion(input: {
  actorId: string;
  expectedDealVersion: number;
  expectedListingVersion: number;
  listing: ListingRow | null;
  deal: DealRow | null;
}): DomainPlan | DomainFailure {
  if (!input.listing || !input.deal) {
    return { ok: false, code: "RESOURCE_NOT_FOUND", message: "listing or deal missing" };
  }
  if (input.actorId !== input.deal.buyerId) {
    return { ok: false, code: "FORBIDDEN", message: "only buyer can confirm completion" };
  }
  if (input.deal.status !== "accepted" && input.deal.status !== "meeting" && input.deal.status !== "payment_held") {
    return invalid("deal cannot be completed");
  }
  if (input.listing.status !== "reserved") {
    return invalid("listing is not reserved");
  }
  if (
    input.deal.version !== input.expectedDealVersion ||
    input.listing.version !== input.expectedListingVersion
  ) {
    return conflict("version mismatch");
  }
  return {
    ok: true,
    steps: [
      {
        op: "update_deal",
        id: input.deal.id,
        status: "completed",
        version: input.deal.version + 1,
      },
      {
        op: "update_listing",
        id: input.listing.id,
        status: "sold",
        version: input.listing.version + 1,
      },
      {
        op: "append_deal_event",
        id: newId("ev_"),
        dealId: input.deal.id,
        actorId: input.actorId,
        eventType: "completed",
        fromStatus: input.deal.status,
        toStatus: "completed",
      },
      { op: "outbox", id: newId("ox_"), eventType: "deal.completed", aggregateId: input.deal.id },
      { op: "outbox", id: newId("ox_"), eventType: "listing.sold", aggregateId: input.listing.id },
    ],
  };
}

export function planCreateOffer(input: {
  actorId: string;
  amount: string;
  listing: ListingRow | null;
  /** Live offer already open by this buyer on this listing, if any. */
  existingLive: OfferRow | null;
  now: number;
  ttlMs: number;
}): DomainPlan | DomainFailure {
  if (!input.listing) {
    return { ok: false, code: "RESOURCE_NOT_FOUND", message: "listing missing" };
  }
  if (input.actorId === input.listing.sellerId) {
    return { ok: false, code: "FORBIDDEN", message: "seller cannot create an offer on own listing" };
  }
  if (input.listing.status !== "active") {
    return invalid("listing is not active");
  }
  if (input.existingLive) {
    return conflict("live offer already exists");
  }
  const offerId = newId("off_");
  return {
    ok: true,
    steps: [
      {
        op: "insert_offer",
        expectedListingVersion: input.listing.version,
        id: offerId,
        listingId: input.listing.id,
        buyerId: input.actorId,
        sellerId: input.listing.sellerId,
        amount: input.amount,
        expiresAt: input.now + input.ttlMs,
      },
      {
        op: "outbox",
        id: newId("ox_"),
        eventType: "offer.created",
        aggregateId: offerId,
        aggregateType: "offer",
        payload: {
          offerId,
          listingId: input.listing.id,
          buyerId: input.actorId,
          sellerId: input.listing.sellerId,
          amount: input.amount,
          actorId: input.actorId,
        },
      },
    ],
  };
}

export function planCounterOffer(input: {
  actorId: string;
  amount: string;
  offer: OfferRow | null;
  expectedVersion: number;
  now: number;
  ttlMs: number;
}): DomainPlan | DomainFailure {
  if (!input.offer) {
    return { ok: false, code: "RESOURCE_NOT_FOUND", message: "offer missing" };
  }
  if (!isLiveOfferStatus(input.offer.status) ||
      (input.offer.expiresAt != null && input.offer.expiresAt <= input.now)) {
    return invalid("offer cannot be countered");
  }
  if (input.actorId !== offerRecipient(input.offer)) {
    return { ok: false, code: "FORBIDDEN", message: "only the recipient of the current amount can counter" };
  }
  if (input.offer.version !== input.expectedVersion) {
    return conflict("version mismatch");
  }
  return {
    ok: true,
    steps: [
      {
        op: "update_offer",
        id: input.offer.id,
        // Flip whose number the amount is: buyer's proposal becomes seller's counter and back.
        status: input.offer.status === "proposed" ? "countered" : "proposed",
        version: input.offer.version + 1,
        amount: input.amount,
        expiresAt: input.now + input.ttlMs,
      },
      {
        op: "outbox",
        id: newId("ox_"),
        eventType: "offer.countered",
        aggregateId: input.offer.id,
        aggregateType: "offer",
        payload: {
          offerId: input.offer.id,
          listingId: input.offer.listingId,
          buyerId: input.offer.buyerId,
          sellerId: input.offer.sellerId,
          amount: input.amount,
          actorId: input.actorId,
        },
      },
    ],
  };
}

export function planRejectOffer(input: {
  actorId: string;
  offer: OfferRow | null;
  expectedVersion: number;
}): DomainPlan | DomainFailure {
  if (!input.offer) {
    return { ok: false, code: "RESOURCE_NOT_FOUND", message: "offer missing" };
  }
  if (!isLiveOfferStatus(input.offer.status)) {
    return invalid("offer cannot be rejected");
  }
  if (input.actorId !== offerRecipient(input.offer)) {
    return { ok: false, code: "FORBIDDEN", message: "only the recipient of the current amount can reject" };
  }
  if (input.offer.version !== input.expectedVersion) {
    return conflict("version mismatch");
  }
  return {
    ok: true,
    steps: [
      {
        op: "update_offer",
        id: input.offer.id,
        status: "rejected",
        version: input.offer.version + 1,
      },
      {
        op: "outbox",
        id: newId("ox_"),
        eventType: "offer.rejected",
        aggregateId: input.offer.id,
        aggregateType: "offer",
        payload: {
          offerId: input.offer.id,
          listingId: input.offer.listingId,
          buyerId: input.offer.buyerId,
          sellerId: input.offer.sellerId,
          actorId: input.actorId,
          reason: "declined",
        },
      },
    ],
  };
}

export function planWithdrawOffer(input: {
  actorId: string;
  offer: OfferRow | null;
  expectedVersion: number;
}): DomainPlan | DomainFailure {
  if (!input.offer) {
    return { ok: false, code: "RESOURCE_NOT_FOUND", message: "offer missing" };
  }
  if (!isLiveOfferStatus(input.offer.status)) {
    return invalid("offer cannot be withdrawn");
  }
  if (input.actorId !== offerAuthor(input.offer)) {
    return { ok: false, code: "FORBIDDEN", message: "only the author of the current amount can withdraw" };
  }
  if (input.offer.version !== input.expectedVersion) {
    return conflict("version mismatch");
  }
  return {
    ok: true,
    steps: [
      {
        op: "update_offer",
        id: input.offer.id,
        status: "withdrawn",
        version: input.offer.version + 1,
      },
      {
        op: "outbox",
        id: newId("ox_"),
        eventType: "offer.withdrawn",
        aggregateId: input.offer.id,
        aggregateType: "offer",
        payload: {
          offerId: input.offer.id,
          listingId: input.offer.listingId,
          buyerId: input.offer.buyerId,
          sellerId: input.offer.sellerId,
          actorId: input.actorId,
        },
      },
    ],
  };
}

/**
 * Idempotent expiry for the worker: `offers` must be pre-filtered live rows whose
 * expires_at has passed; each becomes expired with exactly one event. Re-running the
 * produced update on an already-expired row is a no-op because of the version CAS.
 */
export function planExpireOffers(input: {
  offers: OfferRow[];
}): DomainPlan | DomainFailure {
  const due = input.offers.filter((offer) => isLiveOfferStatus(offer.status) && offer.expiresAt != null);
  const steps: TxStep[] = due.flatMap((offer) => [
    {
      op: "update_offer" as const,
      id: offer.id,
      status: "expired" as const,
      version: offer.version + 1,
    },
    {
      op: "outbox" as const,
      id: newId("ox_"),
      eventType: "offer.expired",
      aggregateId: offer.id,
      aggregateType: "offer" as const,
      payload: {
        offerId: offer.id,
        listingId: offer.listingId,
        buyerId: offer.buyerId,
        sellerId: offer.sellerId,
        actorId: "worker",
      },
    },
  ]);
  return { ok: true, steps };
}
