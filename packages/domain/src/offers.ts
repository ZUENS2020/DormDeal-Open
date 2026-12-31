import type {
  ErrorCode,
  OfferRespondInput,
  OfferView,
} from "@dormdeal/contracts";

import {
  isLiveOfferStatus,
  offerAmountAuthor,
  planAcceptOffer,
  planCounterOffer,
  planCreateOffer,
  planRejectOffer,
  refreshAcceptSiblingSteps,
  planWithdrawOffer,
  type DomainFailure,
  type DomainPlan,
  type ListingRow,
  type OfferRow,
  type TxStep,
} from "./offer-deal.js";

/** Default offer lifetime before the worker sweep expires it. */
export const OFFER_TTL_MS = 48 * 60 * 60 * 1000;

export type OfferRecord = OfferRow & {
  createdAt: number;
  updatedAt: number;
};

export type OfferCommandFailure = { ok: false; code: ErrorCode; details?: unknown };
export type OfferCommandResult<T> = { ok: true; data: T } | OfferCommandFailure;

export type ApplyPlanResult =
  | { ok: true }
  | { ok: false; code: "CONFLICT" | "INVALID_STATE"; failed?: TxStep };

/**
 * Authoritative offer store. `applyPlan` must guarantee, in both the MySQL and
 * memory implementations:
 *
 * 1. steps execute in plan order and the listing reserve step is the
 *    cross-aggregate mutex;
 * 2. every CAS step (`update_offer`, `update_listing`) must affect exactly one
 *    row, otherwise the apply fails; an uncommitted reservation may be compensated
 *    (reserved -> active, version + 1), but never after an accepted offer/deal;
 * 3. `insert_offer` is atomic against a concurrent live offer for the same
 *    (listing, buyer) — a racing create affects 0 rows and yields CONFLICT;
 * 4. reject_live_offer uses current live status and a relative version increment.
 *    Zero affected rows are a no-op and suppress the sibling rejection event.
 */
export type OfferStore = {
  getOffer(offerId: string): Promise<OfferRecord | null>;
  /** The live (proposed/countered) offer of one buyer on one listing, if any. */
  findLiveOffer(listingId: string, buyerId: string): Promise<OfferRecord | null>;
  /** All offers on a listing (any status), newest first. */
  listByListing(listingId: string): Promise<OfferRecord[]>;
  /** Listing snapshot for offer commands. */
  getListing(listingId: string): Promise<ListingRow | null>;
  /** Deal id produced by an accepted offer, when present. */
  findDealIdByOffer(offerId: string): Promise<string | null>;
  /** Live offers past their expiry, for the idempotent worker sweep. */
  listExpiredLive(now: number, limit: number): Promise<OfferRecord[]>;
  applyPlan(plan: DomainPlan): Promise<ApplyPlanResult>;
};

function commandFailureOf(failure: DomainFailure): OfferCommandFailure {
  return { ok: false, code: failure.code };
}

function applyFailureOf(result: Extract<ApplyPlanResult, { ok: false }>): OfferCommandFailure {
  return { ok: false, code: result.code === "INVALID_STATE" ? "INVALID_STATE" : "CONFLICT" };
}

export function toOfferView(record: OfferRecord, viewerId: string, dealId: string | null): OfferView {
  return {
    offerId: record.id,
    listingId: record.listingId,
    buyerId: record.buyerId,
    sellerId: record.sellerId,
    amount: record.amount,
    status: record.status,
    amountFrom: offerAmountAuthor(record.status),
    version: record.version,
    expiresAt: record.expiresAt ?? null,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    mine: record.buyerId === viewerId,
    dealId,
  };
}

function insertedOfferId(plan: DomainPlan): string | null {
  const step = plan.steps.find((s): s is Extract<TxStep, { op: "insert_offer" }> => s.op === "insert_offer");
  return step ? step.id : null;
}

export async function createOfferCommand(input: {
  store: OfferStore;
  actorId: string;
  listingId: string;
  amount: string;
  now: number;
  ttlMs?: number;
}): Promise<OfferCommandResult<OfferView>> {
  const listing = await input.store.getListing(input.listingId);
  if (!listing) return { ok: false, code: "RESOURCE_NOT_FOUND" };
  const existingLive = await input.store.findLiveOffer(input.listingId, input.actorId);
  const plan = planCreateOffer({
    actorId: input.actorId,
    amount: input.amount,
    listing,
    existingLive,
    now: input.now,
    ttlMs: input.ttlMs ?? OFFER_TTL_MS,
  });
  if (!plan.ok) return commandFailureOf(plan);
  const applied = await input.store.applyPlan(plan);
  if (!applied.ok) return applyFailureOf(applied);
  const offerId = insertedOfferId(plan);
  const created = offerId ? await input.store.getOffer(offerId) : null;
  if (!created) return { ok: false, code: "INTERNAL" };
  return { ok: true, data: toOfferView(created, input.actorId, null) };
}

export async function counterOfferCommand(input: {
  store: OfferStore;
  actorId: string;
  offerId: string;
  amount: string;
  expectedVersion: number;
  now: number;
  ttlMs?: number;
}): Promise<OfferCommandResult<OfferView>> {
  const offer = await input.store.getOffer(input.offerId);
  const plan = planCounterOffer({
    actorId: input.actorId,
    amount: input.amount,
    offer,
    expectedVersion: input.expectedVersion,
    now: input.now,
    ttlMs: input.ttlMs ?? OFFER_TTL_MS,
  });
  if (!plan.ok) return commandFailureOf(plan);
  const applied = await input.store.applyPlan(plan);
  if (!applied.ok) return applyFailureOf(applied);
  const updated = await input.store.getOffer(input.offerId);
  if (!updated) return { ok: false, code: "INTERNAL" };
  return { ok: true, data: toOfferView(updated, input.actorId, null) };
}

export async function respondOfferCommand(input: {
  store: OfferStore;
  actorId: string;
  request: OfferRespondInput;
  now: number;
}): Promise<OfferCommandResult<OfferView>> {
  const offer = await input.store.getOffer(input.request.offerId);
  if (!offer) return { ok: false, code: "RESOURCE_NOT_FOUND" };
  if (input.request.decision === "reject") {
    const plan = planRejectOffer({
      actorId: input.actorId,
      offer,
      expectedVersion: input.request.expectedVersion,
    });
    if (!plan.ok) return commandFailureOf(plan);
    const applied = await input.store.applyPlan(plan);
    if (!applied.ok) return applyFailureOf(applied);
    const updated = await input.store.getOffer(input.request.offerId);
    if (!updated) return { ok: false, code: "INTERNAL" };
    return { ok: true, data: toOfferView(updated, input.actorId, null) };
  }
  const listing = await input.store.getListing(offer.listingId);
  if (!listing) return { ok: false, code: "RESOURCE_NOT_FOUND" };
  const siblings = (await input.store.listByListing(offer.listingId)).filter(
    (row) => row.id !== offer.id && isLiveOfferStatus(row.status),
  );
  const plan = planAcceptOffer({
    now: input.now,
    actorId: input.actorId,
    expectedListingVersion: input.request.expectedListingVersion ?? listing.version,
    expectedOfferVersion: input.request.expectedVersion,
    listing,
    offer,
    siblingLiveOffers: siblings,
  });
  if (!plan.ok) return commandFailureOf(plan);
  const applied = await input.store.applyPlan(plan);
  if (!applied.ok) return applyFailureOf(applied);
  const updated = await input.store.getOffer(input.request.offerId);
  if (!updated) return { ok: false, code: "INTERNAL" };
  const dealId = await input.store.findDealIdByOffer(offer.id);
  return { ok: true, data: toOfferView(updated, input.actorId, dealId) };
}

export async function withdrawOfferCommand(input: {
  store: OfferStore;
  actorId: string;
  offerId: string;
  expectedVersion: number;
  now: number;
}): Promise<OfferCommandResult<OfferView>> {
  const offer = await input.store.getOffer(input.offerId);
  const plan = planWithdrawOffer({
    actorId: input.actorId,
    offer,
    expectedVersion: input.expectedVersion,
  });
  if (!plan.ok) return commandFailureOf(plan);
  const applied = await input.store.applyPlan(plan);
  if (!applied.ok) return applyFailureOf(applied);
  const updated = await input.store.getOffer(input.offerId);
  if (!updated) return { ok: false, code: "INTERNAL" };
  return { ok: true, data: toOfferView(updated, input.actorId, null) };
}

export async function listOffersCommand(input: {
  store: OfferStore;
  actorId: string;
  listingId: string;
}): Promise<OfferCommandResult<OfferView[]>> {
  const listing = await input.store.getListing(input.listingId);
  if (!listing) return { ok: false, code: "RESOURCE_NOT_FOUND" };
  const rows = await input.store.listByListing(input.listingId);
  const isSeller = input.actorId === listing.sellerId;
  const mine = rows.filter((row) => row.buyerId === input.actorId);
  // A first-time buyer has an empty private offer list, not a permission error.
  // Never reveal another buyer's negotiations, including accepted deals.
  const visible = isSeller ? rows : mine;
  const views = await Promise.all(
    visible.map(async (row) =>
      toOfferView(row, input.actorId, row.status === "accepted" ? await input.store.findDealIdByOffer(row.id) : null),
    ),
  );
  return { ok: true, data: views };
}

/**
 * In-memory OfferStore for unit tests. Implements the same ordering, CAS, and
 * compensation rules as the MySQL store so planner semantics are proven twice.
 */
export function createMemoryOfferStore(
  seed: { listings?: ListingRow[]; offers?: OfferRecord[] } = {},
): OfferStore & {
  outboxEvents(): { id: string; eventType: string; aggregateId: string }[];
  dealIdOf(offerId: string): string | null;
  seedListing(listing: ListingRow): void;
} {
  const listings = new Map<string, ListingRow>();
  for (const listing of seed.listings ?? []) listings.set(listing.id, { ...listing });
  const offers = new Map<string, OfferRecord>();
  for (const offer of seed.offers ?? []) offers.set(offer.id, { ...offer });
  const deals = new Map<string, { id: string; offerId: string }>();
  const outbox: { id: string; eventType: string; aggregateId: string }[] = [];

  const isLive = (row: OfferRecord) => isLiveOfferStatus(row.status);

  const lose = (step: TxStep, reserved: { id: string; version: number } | null): ApplyPlanResult => {
    if (reserved) {
      const listing = listings.get(reserved.id);
      if (listing && listing.status === "reserved" && listing.version === reserved.version) {
        listing.status = "active";
        listing.version += 1;
      }
    }
    return { ok: false, code: "CONFLICT", failed: step };
  };

  return {
    async getOffer(offerId) {
      const row = offers.get(offerId);
      return row ? { ...row } : null;
    },
    async findLiveOffer(listingId, buyerId) {
      for (const row of offers.values()) {
        if (row.listingId === listingId && row.buyerId === buyerId && isLive(row)) return { ...row };
      }
      return null;
    },
    async listByListing(listingId) {
      return [...offers.values()]
        .filter((row) => row.listingId === listingId)
        .sort((a, b) => b.createdAt - a.createdAt)
        .map((row) => ({ ...row }));
    },
    async getListing(listingId) {
      const row = listings.get(listingId);
      return row ? { ...row } : null;
    },
    async findDealIdByOffer(offerId) {
      for (const deal of deals.values()) if (deal.offerId === offerId) return deal.id;
      return null;
    },
    async listExpiredLive(now) {
      return [...offers.values()]
        .filter((row) => isLive(row) && row.expiresAt != null && row.expiresAt <= now)
        .map((row) => ({ ...row }));
    },
    async applyPlan(plan) {
      const skippedRejections = new Set<string>();
      let reserved: { id: string; version: number } | null = null;
      for (let index = 0; index < plan.steps.length; index += 1) {
        const step = plan.steps[index];
        if (!step) break;
        switch (step.op) {
          case "update_listing": {
            const listing = listings.get(step.id);
            if (!listing || listing.version !== step.version - 1) return lose(step, reserved);
            listing.status = step.status;
            listing.version = step.version;
            if (step.status === "reserved") {
              reserved = { id: listing.id, version: step.version };
              plan = refreshAcceptSiblingSteps(plan, [...offers.values()]);
            }
            break;
          }
          case "reject_live_offer": {
            const offer = offers.get(step.id);
            if (!offer || !isLive(offer)) {
              skippedRejections.add(step.id);
              break;
            }
            offer.status = "rejected";
            offer.version += 1;
            offer.updatedAt = Date.now();
            break;
          }
          case "update_offer": {
            const offer = offers.get(step.id);
            if (!offer || offer.version !== step.version - 1) return lose(step, reserved);
            offer.status = step.status;
            offer.version = step.version;
            if (step.amount !== undefined) offer.amount = step.amount;
            if (step.expiresAt !== undefined) offer.expiresAt = step.expiresAt;
            offer.updatedAt = Date.now();
            break;
          }
          case "insert_offer": {
            const listing = listings.get(step.listingId);
            if (!listing || listing.status !== "active" ||
                (step.expectedListingVersion !== undefined && listing.version !== step.expectedListingVersion)) {
              return lose(step, reserved);
            }
            for (const row of offers.values()) {
              if (row.listingId === step.listingId && row.buyerId === step.buyerId && isLive(row)) {
                return lose(step, reserved);
              }
            }
            const created: OfferRecord = {
              id: step.id,
              listingId: step.listingId,
              buyerId: step.buyerId,
              sellerId: step.sellerId,
              amount: step.amount,
              status: "proposed",
              version: 1,
              expiresAt: step.expiresAt,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            offers.set(created.id, created);
            break;
          }
          case "insert_deal": {
            deals.set(step.id, { id: step.id, offerId: step.offerId });
            break;
          }
          case "append_deal_event":
          case "outbox": {
            if (step.op === "outbox") {
              if (step.eventType === "offer.rejected" && skippedRejections.has(step.aggregateId)) break;
              outbox.push({ id: step.id, eventType: step.eventType, aggregateId: step.aggregateId });
            }
            break;
          }
        }
      }
      return { ok: true };
    },
    outboxEvents() {
      return [...outbox];
    },
    dealIdOf(offerId) {
      for (const deal of deals.values()) if (deal.offerId === offerId) return deal.id;
      return null;
    },
    seedListing(listing) {
      listings.set(listing.id, { ...listing });
    },
  };
}
