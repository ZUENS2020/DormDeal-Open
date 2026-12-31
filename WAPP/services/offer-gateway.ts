import {
  ListingPublicViewSchema,
  OfferCounterInputSchema,
  OfferCreateInputSchema,
  OfferListInputSchema,
  OfferListViewSchema,
  OfferRespondInputSchema,
  OfferViewSchema,
  OfferWithdrawInputSchema,
  type ListingPublicView,
  type OfferView,
} from "@dormdeal/contracts";
import { api } from "./runtime";

export type { ListingPublicView, OfferView };

/** The offer board a chat participant needs: my role's offers + listing lock state. */
export interface OfferBoard {
  offers: OfferView[];
  listing: ListingPublicView;
}

export async function listOffers(listingId: string): Promise<OfferView[]> {
  return api.request("offer.list", OfferListInputSchema.parse({ listingId }), {
    decode: (raw) => OfferListViewSchema.parse(raw),
  });
}

export async function fetchOfferBoard(listingId: string): Promise<OfferBoard> {
  const [offers, listing] = await Promise.all([
    listOffers(listingId),
    api.request("listing.get", { listingId }, { decode: (raw) => ListingPublicViewSchema.parse(raw) }),
  ]);
  return { offers, listing };
}

export async function createOffer(input: {
  listingId: string;
  amount: string | number;
}): Promise<OfferView> {
  return api.request("offer.create", OfferCreateInputSchema.parse(input), {
    decode: (raw) => OfferViewSchema.parse(raw),
  });
}

export async function counterOffer(input: {
  offerId: string;
  amount: string | number;
  expectedVersion: number;
}): Promise<OfferView> {
  return api.request("offer.counter", OfferCounterInputSchema.parse(input), {
    decode: (raw) => OfferViewSchema.parse(raw),
  });
}

export async function acceptOffer(input: {
  offerId: string;
  expectedVersion: number;
  expectedListingVersion: number;
}): Promise<OfferView> {
  return api.request(
    "offer.respond",
    OfferRespondInputSchema.parse({ ...input, decision: "accept" }),
    { decode: (raw) => OfferViewSchema.parse(raw) },
  );
}

export async function rejectOffer(input: {
  offerId: string;
  expectedVersion: number;
}): Promise<OfferView> {
  return api.request(
    "offer.respond",
    OfferRespondInputSchema.parse({ ...input, decision: "reject" }),
    { decode: (raw) => OfferViewSchema.parse(raw) },
  );
}

export async function withdrawOffer(input: {
  offerId: string;
  expectedVersion: number;
}): Promise<OfferView> {
  return api.request("offer.withdraw", OfferWithdrawInputSchema.parse(input), {
    decode: (raw) => OfferViewSchema.parse(raw),
  });
}
