import type { ListingSnapshot, ListingStore } from "../listing.js";
import type { WantedSnapshot, WantedStore } from "../wanted.js";

export async function loadListings(store: ListingStore, ids: string[]): Promise<ListingSnapshot[]> {
  const unique = [...new Set(ids)];
  if (store.getMany) return store.getMany(unique);
  const rows = await Promise.all(unique.map((id) => store.get(id)));
  return rows.filter((row): row is ListingSnapshot => Boolean(row));
}

export async function loadWanted(store: WantedStore, ids: string[]): Promise<WantedSnapshot[]> {
  const unique = [...new Set(ids)];
  if (store.getMany) return store.getMany(unique);
  const rows = await Promise.all(unique.map((id) => store.get(id)));
  return rows.filter((row): row is WantedSnapshot => Boolean(row));
}
