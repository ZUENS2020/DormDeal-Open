import type { EngagementListingCard } from "@dormdeal/contracts";

import { listingToCard } from "../embeddings.js";
import type { ListingSnapshot, ListingStore } from "../listing.js";
import type { RecommendationStore } from "./model.js";
import { loadListings } from "./snapshots.js";

function relationCursor(at: number, id: string): string {
  return `${at}:${id}`;
}

function afterRelationCursor<T extends { at: number; id: string }>(
  rows: T[],
  cursor?: string,
): T[] {
  if (!cursor) return rows;
  const separator = cursor.lastIndexOf(":");
  const at = Number(cursor.slice(0, separator));
  const id = cursor.slice(separator + 1);
  if (separator <= 0 || !Number.isFinite(at) || !id) return rows;
  return rows.filter((row) => row.at < at || (row.at === at && row.id < id));
}

function engagementCard(
  listing: ListingSnapshot,
  relation: { favoritedAt?: number; lastViewedAt?: number; viewCount?: number },
): EngagementListingCard {
  return {
    ...listingToCard(listing, null),
    availability: listing.status === "active" ? "active" : "unavailable",
    ...relation,
  };
}

export async function listFavoriteListings(input: {
  store: RecommendationStore;
  listings: ListingStore;
  profileId: string;
  cursor?: string;
  limit?: number;
}): Promise<{ items: EngagementListingCard[]; nextCursor: string | null }> {
  const limit = input.limit ?? 20;
  const refs = await input.store.listFavorites(input.profileId, 200);
  const rows = afterRelationCursor(
    refs.map((row) => ({ at: row.createdAt, id: row.listingId, row })),
    input.cursor,
  );
  const page = rows.slice(0, limit + 1);
  const listings = await loadListings(
    input.listings,
    page.map((item) => item.id),
  );
  const byId = new Map(listings.map((listing) => [listing.listingId, listing]));
  const visible = page.slice(0, limit).flatMap((item) => {
    const listing = byId.get(item.id);
    return listing ? [engagementCard(listing, { favoritedAt: item.at })] : [];
  });
  const last = page.length > limit ? page[limit - 1] : undefined;
  return {
    items: visible,
    nextCursor: last ? relationCursor(last.at, last.id) : null,
  };
}

export async function listViewHistory(input: {
  store: RecommendationStore;
  listings: ListingStore;
  profileId: string;
  cursor?: string;
  limit?: number;
}): Promise<{ items: EngagementListingCard[]; nextCursor: string | null }> {
  const limit = input.limit ?? 20;
  const refs = await input.store.listHistory(input.profileId, 200);
  const rows = afterRelationCursor(
    refs.map((row) => ({ at: row.lastViewedAt, id: row.listingId, row })),
    input.cursor,
  );
  const page = rows.slice(0, limit + 1);
  const listings = await loadListings(
    input.listings,
    page.map((item) => item.id),
  );
  const byId = new Map(listings.map((listing) => [listing.listingId, listing]));
  const visible = page.slice(0, limit).flatMap((item) => {
    const listing = byId.get(item.id);
    return listing
      ? [
          engagementCard(listing, {
            lastViewedAt: item.at,
            viewCount: item.row.viewCount,
          }),
        ]
      : [];
  });
  const last = page.length > limit ? page[limit - 1] : undefined;
  return {
    items: visible,
    nextCursor: last ? relationCursor(last.at, last.id) : null,
  };
}
