import {
  ListingDraftViewSchema,
  ListingMineViewSchema,
  ListingPublicViewSchema,
  MeSnapshotViewSchema,
  type ListingMineBucket,
  type ListingMineView,
  type ListingPublicView,
  type MeSnapshotView,
} from "@dormdeal/contracts";
import { api } from "./runtime";
import { ApiError } from "./api/errors";
import { asServerListingId, createLocalDraftStore, newLocalId, type LocalDraft } from "../stores/listing-draft";
import { feedCacheKey, getFeedCache, invalidateFeedCache, setFeedCache } from "./feed";
import { asPriceText, toLocal } from "./listing-map";

const local = createLocalDraftStore(wx);

function isUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.code === "NOT_IMPLEMENTED" || error.code === "NETWORK");
}

function draftFields(input: {
  title: string;
  description: string;
  categoryId: string;
  price: string;
  condition: "全新" | "几乎全新" | "九成新" | "八成新" | "能用";
  campusCode: "south" | "north" | null;
  meetupSpotId?: string | null;
  meetupNote?: string;
}) {
  const price = asPriceText(input.price);
  return {
    title: input.title,
    description: input.description,
    categoryId: input.categoryId,
    ...(price ? { price } : {}),
    condition: input.condition,
    campusCode: input.campusCode,
    meetupSpotId: input.meetupSpotId ?? null,
    meetupNote: input.meetupNote ?? "",
  };
}

export async function saveDraft(input: {
  listingId?: string;
  expectedVersion?: number;
  title: string;
  description: string;
  categoryId: string;
  price: string;
  condition: "全新" | "几乎全新" | "九成新" | "八成新" | "能用";
  campusCode: "south" | "north" | null;
  meetupSpotId?: string | null;
  meetupNote?: string;
  /** Uploaded media ids in editor order; omitted ids are dropped server-side. */
  mediaOrder?: string[];
  /** Prefer the editor's current media over whatever is in local storage. */
  localMedia?: LocalDraft["media"];
}): Promise<LocalDraft> {
  const fields = draftFields(input);
  const listingId = asServerListingId(input.listingId);
  const keepMedia = input.localMedia ?? local.read()?.media ?? [];
  try {
    const data = listingId
      ? await api.request("listing.draft.update", {
          listingId,
          expectedVersion: input.expectedVersion ?? 1,
          ...fields,
          ...(input.mediaOrder ? { mediaOrder: input.mediaOrder } : {}),
        }, { decode: (row) => toLocal(row, keepMedia) }).catch(async (error) => {
          if (!(error instanceof ApiError) || error.code !== "RESOURCE_NOT_FOUND") throw error;
          return api.request("listing.draft.create", fields, {
            decode: (row) => toLocal(row, keepMedia),
          });
        })
      : await api.request("listing.draft.create", fields, {
          decode: (row) => toLocal(row, keepMedia),
        });
    local.write(data);
    invalidateFeedCache();
    return data;
  } catch (error) {
    if (!isUnavailable(error)) throw error;
    const current = local.read();
    const draft: LocalDraft = {
      listingId: listingId || asServerListingId(current?.listingId) || newLocalId("lst"),
      version: (current?.version ?? 0) + 1,
      title: input.title,
      description: input.description,
      categoryId: input.categoryId,
      categoryName: null,
      price: input.price,
      condition: input.condition,
      campusCode: input.campusCode,
      meetupSpotId: input.meetupSpotId ?? current?.meetupSpotId ?? null,
      meetupNote: input.meetupNote ?? current?.meetupNote ?? "",
      status: "draft",
      feedback: "none",
      feedbackMessage: null,
      media: keepMedia.length ? keepMedia : current?.media ?? [],
      updatedAt: Date.now(),
    };
    local.write(draft);
    return draft;
  }
}

export async function publishDraft(listingId: string, expectedVersion: number): Promise<LocalDraft> {
  const data = await api.request(
    "listing.publish",
    { listingId, expectedVersion },
    { decode: (row) => toLocal(row, local.read()?.media ?? []) },
  );
  local.clear();
  invalidateFeedCache();
  return data;
}

export async function loadDraft(listingId: string): Promise<LocalDraft> {
  const current = local.read();
  const keep = current?.listingId === listingId ? current.media : [];
  const data = await api.request(
    "listing.draft.get",
    { listingId },
    { decode: (row) => toLocal(ListingDraftViewSchema.parse(row), keep) },
  );
  local.write(data);
  return data;
}

export async function loadMeSnapshot(options?: { fresh?: boolean }): Promise<MeSnapshotView> {
  const key = feedCacheKey("me.snapshot", {});
  if (!options?.fresh) {
    const hit = getFeedCache<MeSnapshotView>(key);
    if (hit) return hit;
  }
  const data = await api.request("me.snapshot", {}, { decode: (row) => MeSnapshotViewSchema.parse(row) });
  setFeedCache(key, data);
  return data;
}

export async function listMine(
  bucket: ListingMineBucket = "selling",
  options?: { includeItems?: boolean; fresh?: boolean },
): Promise<ListingMineView> {
  const includeItems = options?.includeItems !== false;
  const key = feedCacheKey("listing.mine", { bucket, includeItems });
  if (!options?.fresh) {
    const hit = getFeedCache<ListingMineView>(key);
    if (hit) return includeItems ? hit : { ...hit, items: [] };
  }
  const data = await api.request(
    "listing.mine",
    {
      bucket,
      ...(includeItems ? {} : { includeItems: false }),
    },
    { decode: (row) => ListingMineViewSchema.parse(row) },
  );
  setFeedCache(key, data);
  return includeItems ? data : { ...data, items: [] };
}

export async function removeListing(listingId: string, expectedVersion: number): Promise<ListingPublicView> {
  const data = await api.request(
    "listing.remove",
    { listingId, expectedVersion },
    { decode: (row) => ListingPublicViewSchema.parse(row) },
  );
  invalidateFeedCache();
  return data;
}

export { local as localDraftStore };
export { asPriceText, mergeListingMedia, toLocal, listingStatusLabel, wantedStatusLabel, isOpenDraftStatus } from "./listing-map";
