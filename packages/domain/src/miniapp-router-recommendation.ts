import {
  FavoriteListInputSchema,
  FavoriteSetInputSchema,
  FeedRecommendInputSchema,
  HistoryClearInputSchema,
  HistoryListInputSchema,
  InteractionViewInputSchema,
  RecommendationHideInputSchema,
  RecommendationPreferenceGetInputSchema,
  RecommendationPreferenceSetInputSchema,
  type MiniappRequest,
  type MiniappResponse,
} from "@dormdeal/contracts";

import { createCampusHashEmbedder } from "./embeddings.js";
import {
  clearViewHistory,
  hideRecommendation,
  listFavoriteListings,
  listViewHistory,
  recommendFeed,
  recordListingView,
  setListingFavorite,
  setRecommendationPreference,
} from "./recommendation.js";
import { domainFail, fail, ok } from "./response.js";
import type { ActorSnapshot, MiniappRouterDeps } from "./miniapp-router.js";

type RecommendationRouterDeps = Pick<
  MiniappRouterDeps,
  "recommendations" | "listings" | "wanted" | "embeddings" | "embedder" | "storage" | "now"
>;

const RECOMMENDATION_ACTIONS = new Set([
  "recommendation.preference.get",
  "recommendation.preference.set",
  "feed.recommend",
  "interaction.view",
  "favorite.set",
  "favorite.list",
  "history.list",
  "history.clear",
  "recommendation.hide",
]);

export function isRecommendationAction(action: string): boolean {
  return RECOMMENDATION_ACTIONS.has(action);
}

export async function handleRecommendationAction(
  request: MiniappRequest,
  requestId: string,
  actor: ActorSnapshot,
  deps: RecommendationRouterDeps,
): Promise<MiniappResponse> {
  if (request.action === "recommendation.preference.get") {
    const parsed = RecommendationPreferenceGetInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.recommendations) return fail(requestId, "INTERNAL");
    return ok(requestId, {
      enabled: await deps.recommendations.getPreference(actor.profileId),
    });
  }
  if (request.action === "recommendation.preference.set") {
    const parsed = RecommendationPreferenceSetInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.recommendations) return fail(requestId, "INTERNAL");
    return ok(
      requestId,
      await setRecommendationPreference({
        store: deps.recommendations,
        profileId: actor.profileId,
        enabled: parsed.data.enabled,
        now: deps.now(),
      }),
    );
  }
  if (!deps.listings || !deps.storage) return fail(requestId, "INTERNAL");
  const listings = deps.listings;

  if (request.action === "feed.recommend") {
    const parsed = FeedRecommendInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.recommendations || !deps.wanted || !deps.embeddings) {
      return fail(requestId, "INTERNAL");
    }
    const embedder = deps.embedder ?? createCampusHashEmbedder();
    return ok(
      requestId,
      await recommendFeed({
        store: deps.recommendations,
        listings,
        wanted: deps.wanted,
        embeddings: deps.embeddings,
        profileId: actor.profileId,
        ...parsed.data,
        model: embedder.model,
        dimension: embedder.dimension,
        now: deps.now(),
      }),
    );
  }
  if (request.action === "interaction.view") {
    const parsed = InteractionViewInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.recommendations) return fail(requestId, "INTERNAL");
    const result = await recordListingView({
      store: deps.recommendations,
      listings,
      profileId: actor.profileId,
      now: deps.now(),
      ...parsed.data,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (request.action === "favorite.set") {
    const parsed = FavoriteSetInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.recommendations) return fail(requestId, "INTERNAL");
    const result = await setListingFavorite({
      store: deps.recommendations,
      listings,
      profileId: actor.profileId,
      now: deps.now(),
      ...parsed.data,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  if (request.action === "favorite.list") {
    const parsed = FavoriteListInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.recommendations) return fail(requestId, "INTERNAL");
    return ok(
      requestId,
      await listFavoriteListings({
        store: deps.recommendations,
        listings,
        profileId: actor.profileId,
        ...parsed.data,
      }),
    );
  }
  if (request.action === "history.list") {
    const parsed = HistoryListInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.recommendations) return fail(requestId, "INTERNAL");
    return ok(
      requestId,
      await listViewHistory({
        store: deps.recommendations,
        listings,
        profileId: actor.profileId,
        ...parsed.data,
      }),
    );
  }
  if (request.action === "history.clear") {
    const parsed = HistoryClearInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.recommendations) return fail(requestId, "INTERNAL");
    return ok(requestId, await clearViewHistory(deps.recommendations, actor.profileId));
  }
  if (request.action === "recommendation.hide") {
    const parsed = RecommendationHideInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    if (!deps.recommendations || !deps.wanted) return fail(requestId, "INTERNAL");
    const result = await hideRecommendation({
      store: deps.recommendations,
      listings,
      wanted: deps.wanted,
      profileId: actor.profileId,
      targetType: parsed.data.plaza === "sell" ? "listing" : "wanted",
      targetId: parsed.data.targetId,
      now: deps.now(),
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  return fail(requestId, "NOT_IMPLEMENTED", { action: request.action });
}
