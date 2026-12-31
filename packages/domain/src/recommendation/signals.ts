import { newId } from "@dormdeal/shared";

import type { ListingStore } from "../listing.js";
import type { WantedStore } from "../wanted.js";
import type {
  RecommendationAction,
  RecommendationResult,
  RecommendationStore,
  RecommendationTargetType,
} from "./model.js";

async function appendSignal(
  store: RecommendationStore,
  input: {
    profileId: string;
    targetType: RecommendationTargetType;
    targetId: string;
    action: RecommendationAction;
    now: number;
    metadata?: Record<string, unknown>;
    implicit?: boolean;
  },
): Promise<boolean> {
  if (input.implicit !== false && !(await store.getPreference(input.profileId))) return false;
  await store.appendInteraction({
    id: newId("int_"),
    profileId: input.profileId,
    targetType: input.targetType,
    targetId: input.targetId,
    action: input.action,
    metadata: input.metadata ?? null,
    createdAt: input.now,
  });
  await store.enqueueProfileDirty(input.profileId, input.action);
  return true;
}

export async function recordListingView(input: {
  store: RecommendationStore;
  listings: ListingStore;
  profileId: string;
  listingId: string;
  source: "feed" | "search" | "favorite" | "history" | "match" | "direct";
  query?: string;
  now: number;
}): Promise<RecommendationResult<{ recorded: boolean }>> {
  const listing = await input.listings.get(input.listingId);
  if (!listing || listing.status !== "active") return { ok: false, code: "RESOURCE_NOT_FOUND" };
  if (listing.sellerId === input.profileId) return { ok: true, data: { recorded: false } };
  await input.store.upsertHistory(input.profileId, input.listingId, input.now);
  const enabled = await input.store.getPreference(input.profileId);
  if (!enabled) return { ok: true, data: { recorded: true } };
  await appendSignal(input.store, {
    profileId: input.profileId,
    targetType: "listing",
    targetId: input.listingId,
    action: "view",
    now: input.now,
    metadata: { source: input.source },
  });
  if (input.source === "search") {
    await appendSignal(input.store, {
      profileId: input.profileId,
      targetType: "listing",
      targetId: input.listingId,
      action: "search_click",
      now: input.now,
      metadata: input.query?.trim() ? { query: input.query.trim().slice(0, 80) } : undefined,
    });
  }
  return { ok: true, data: { recorded: true } };
}

export async function setListingFavorite(input: {
  store: RecommendationStore;
  listings: ListingStore;
  profileId: string;
  listingId: string;
  favorited: boolean;
  now: number;
}): Promise<RecommendationResult<{ favorited: boolean }>> {
  const listing = await input.listings.get(input.listingId);
  if (!listing) return { ok: false, code: "RESOURCE_NOT_FOUND" };
  if (listing.sellerId === input.profileId) return { ok: false, code: "FORBIDDEN" };
  if (input.favorited && listing.status !== "active") {
    return { ok: false, code: "INVALID_STATE" };
  }
  const changed = await input.store.setFavorite(
    input.profileId,
    input.listingId,
    input.favorited,
    input.now,
  );
  if (changed && (await input.store.getPreference(input.profileId))) {
    await appendSignal(input.store, {
      profileId: input.profileId,
      targetType: "listing",
      targetId: input.listingId,
      action: input.favorited ? "favorite" : "favorite_remove",
      now: input.now,
    });
  }
  return { ok: true, data: { favorited: input.favorited } };
}

export async function clearViewHistory(
  store: RecommendationStore,
  profileId: string,
): Promise<{ cleared: true }> {
  await store.clearHistoryAndImplicitInteractions(profileId);
  await store.enqueueProfileDirty(profileId, "history_clear");
  return { cleared: true };
}

export async function hideRecommendation(input: {
  store: RecommendationStore;
  listings: ListingStore;
  wanted: WantedStore;
  profileId: string;
  targetType: RecommendationTargetType;
  targetId: string;
  now: number;
}): Promise<RecommendationResult<{ hidden: true }>> {
  if (input.targetType === "listing") {
    const listing = await input.listings.get(input.targetId);
    if (!listing || listing.status !== "active") return { ok: false, code: "RESOURCE_NOT_FOUND" };
    if (listing.sellerId === input.profileId) return { ok: false, code: "FORBIDDEN" };
  } else {
    const wanted = await input.wanted.get(input.targetId);
    if (!wanted || wanted.status !== "active") return { ok: false, code: "RESOURCE_NOT_FOUND" };
    if (wanted.buyerId === input.profileId) return { ok: false, code: "FORBIDDEN" };
  }
  await appendSignal(input.store, {
    profileId: input.profileId,
    targetType: input.targetType,
    targetId: input.targetId,
    action: "hide",
    now: input.now,
    implicit: false,
  });
  return { ok: true, data: { hidden: true } };
}

export async function setRecommendationPreference(input: {
  store: RecommendationStore;
  profileId: string;
  enabled: boolean;
  now: number;
}): Promise<{ enabled: boolean }> {
  const previous = await input.store.getPreference(input.profileId);
  await input.store.setPreference(input.profileId, input.enabled, input.now);
  if (input.enabled && !previous) {
    await input.store.enqueueProfileDirty(input.profileId, "personalization_enabled");
  }
  return { enabled: input.enabled };
}

export async function recordRecommendationSignal(input: {
  store: RecommendationStore;
  profileId: string;
  targetType: RecommendationTargetType;
  targetId: string;
  action: "chat_open" | "deal_reserved" | "deal_completed";
  now: number;
  metadata?: Record<string, unknown>;
}): Promise<boolean> {
  return appendSignal(input.store, { ...input, implicit: true });
}
