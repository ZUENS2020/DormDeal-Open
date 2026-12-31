import { displayUrlFor } from "./cloud-file";
import { asPriceText } from "./listing-map";
import { createReadCache } from "./read-cache";

const cache = createReadCache<unknown>(20_000);

export function feedCacheKey(action: string, input: unknown): string {
  return `${action}:${JSON.stringify(input)}`;
}

export function getFeedCache<T>(key: string): T | undefined {
  return cache.get(key) as T | undefined;
}

export function setFeedCache<T>(key: string, data: T): void {
  cache.set(key, data);
}

export function invalidateFeedCache(): void {
  cache.clear();
}

export type RowCard = {
  id: string;
  title: string;
  price?: unknown;
  location?: string | null;
  coverFileID?: string | null;
  coverPath?: string | null;
  status?: string;
  hint?: string;
  version?: number;
};

export type RowProps = {
  id: string;
  title: string;
  price: string;
  location: string;
  image: string;
  hint: string;
  version: number;
  status: string;
};

export function toRowProps(card: RowCard, images?: Map<string, string>): RowProps {
  const fileID = card.coverFileID ?? card.coverPath ?? null;
  return {
    id: card.id,
    title: card.title || "",
    price: asPriceText(card.price),
    location: card.location || "",
    image: displayUrlFor(fileID, images),
    hint: card.hint || "",
    version: card.version ?? 0,
    status: card.status || "",
  };
}
