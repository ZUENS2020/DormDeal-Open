import {
  OfferCounterInputSchema,
  OfferCreateInputSchema,
  OfferListInputSchema,
  OfferRespondInputSchema,
  OfferWithdrawInputSchema,
  type MiniappRequest,
  type MiniappResponse,
} from "@dormdeal/contracts";

import {
  counterOfferCommand,
  createOfferCommand,
  listOffersCommand,
  respondOfferCommand,
  withdrawOfferCommand,
} from "./offers.js";
import { fail, ok } from "./response.js";
import type { ActorSnapshot, MiniappRouterDeps } from "./miniapp-router.js";

export async function handleOffer(
  request: MiniappRequest,
  requestId: string,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const store = deps.offers;
  if (!store) return fail(requestId, "INTERNAL", { reason: "offer_store_missing" });
  const now = deps.now();
  const actorId = actor.profileId;

  if (request.action === "offer.create") {
    const parsed = OfferCreateInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await createOfferCommand({
      store,
      actorId,
      listingId: parsed.data.listingId,
      amount: parsed.data.amount,
      now,
    });
    return result.ok ? ok(requestId, result.data) : fail(requestId, result.code);
  }

  if (request.action === "offer.counter") {
    const parsed = OfferCounterInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await counterOfferCommand({
      store,
      actorId,
      offerId: parsed.data.offerId,
      amount: parsed.data.amount,
      expectedVersion: parsed.data.expectedVersion,
      now,
    });
    return result.ok ? ok(requestId, result.data) : fail(requestId, result.code);
  }

  if (request.action === "offer.respond") {
    const parsed = OfferRespondInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await respondOfferCommand({
      store,
      actorId,
      request: parsed.data,
      now,
    });
    return result.ok ? ok(requestId, result.data) : fail(requestId, result.code);
  }

  if (request.action === "offer.withdraw") {
    const parsed = OfferWithdrawInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await withdrawOfferCommand({
      store,
      actorId,
      offerId: parsed.data.offerId,
      expectedVersion: parsed.data.expectedVersion,
      now,
    });
    return result.ok ? ok(requestId, result.data) : fail(requestId, result.code);
  }

  if (request.action === "offer.list") {
    const parsed = OfferListInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await listOffersCommand({
      store,
      actorId,
      listingId: parsed.data.listingId,
    });
    return result.ok ? ok(requestId, result.data) : fail(requestId, result.code);
  }

  return fail(requestId, "NOT_IMPLEMENTED");
}
