import { WantedMineViewSchema, WantedViewSchema, type WantedMineBucket, type WantedMineView, type WantedView } from "@dormdeal/contracts";
import { ApiError } from "./api/errors";
import { feedCacheKey, getFeedCache, invalidateFeedCache, setFeedCache } from "./feed";
import { api } from "./runtime";

function asWanted(data: unknown): WantedView {
  const parsed = WantedViewSchema.safeParse(data);
  if (!parsed.success) throw new ApiError("INVALID_RESPONSE");
  return parsed.data;
}

export async function saveWanted(input: {
  title: string;
  description: string;
  categoryId: string;
  maxPrice?: string;
  campusCode: "south" | "north" | null;
  meetupSpotId?: string | null;
  meetupNote?: string;
}): Promise<WantedView> {
  const data = await api.request("wanted.create", input, { decode: asWanted });
  invalidateFeedCache();
  return data;
}

export async function attachWantedMedia(input: {
  wantedId: string;
  objectPaths: string[];
}): Promise<WantedView> {
  const data = await api.request("wanted.media.attach", input, { decode: asWanted });
  invalidateFeedCache();
  return data;
}

export async function listMyWanted(
  bucket: WantedMineBucket = "open",
  options?: { includeItems?: boolean; fresh?: boolean },
): Promise<WantedMineView> {
  const includeItems = options?.includeItems !== false;
  const key = feedCacheKey("wanted.mine", { bucket, includeItems });
  if (!options?.fresh) {
    const hit = getFeedCache<WantedMineView>(key);
    if (hit) return includeItems ? hit : { ...hit, items: [] };
  }
  const data = await api.request(
    "wanted.mine",
    {
      bucket,
      ...(includeItems ? {} : { includeItems: false }),
    },
    { decode: (row) => WantedMineViewSchema.parse(row) },
  );
  setFeedCache(key, data);
  return includeItems ? data : { ...data, items: [] };
}
