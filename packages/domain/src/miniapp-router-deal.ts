import {
  DealCommandInputSchema,
  DealDetailInputSchema,
  type MiniappRequest,
  type MiniappResponse,
} from "@dormdeal/contracts";
import { sha256Hex } from "@dormdeal/shared";
import type { MiniappRouterDeps, ActorSnapshot } from "./miniapp-router.js";
import { dealDetail, executeDealCommand } from "./deal-lifecycle.js";
import { domainFail, fail, ok } from "./response.js";

export async function handleDealLifecycle(
  request: MiniappRequest,
  requestId: string,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  if (!deps.deals) return fail(requestId, "INTERNAL");
  if (request.action === "deal.detail") {
    const parsed = DealDetailInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const deal = parsed.data.contextId
      ? await deps.deals.forContext(parsed.data.contextId, actor.profileId)
      : await deps.deals.get(parsed.data.dealId ?? "");
    if (deal && actor.profileId !== deal.buyerId && actor.profileId !== deal.sellerId)
      return fail(requestId, "RESOURCE_NOT_FOUND");
    return ok(requestId, deal ? await dealDetail(deps.deals, deal, actor.profileId) : null);
  }
  const parsed = DealCommandInputSchema.safeParse(request.input ?? {});
  if (!parsed.success) return fail(requestId, "INVALID_INPUT");
  const deal = parsed.data.contextId
    ? await deps.deals.forContext(parsed.data.contextId, actor.profileId)
    : await deps.deals.get(parsed.data.dealId);
  if (!deal || deal.dealId !== parsed.data.dealId) return fail(requestId, "RESOURCE_NOT_FOUND");
  const commandId = sha256Hex(`${deal.dealId}:${actor.profileId}:${requestId}`);
  const result = await executeDealCommand({
    store: deps.deals,
    deal,
    actorId: actor.profileId,
    commandId,
    eventId: "dev_" + commandId.slice(0, 28),
    request: parsed.data,
    now: deps.now(),
  });
  return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
}
