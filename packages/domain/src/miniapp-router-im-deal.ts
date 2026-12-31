import {
  DealGetInputSchema,
  DealTransitionInputSchema,
  ImContextOpenInputSchema,
  ImMessageListInputSchema,
  ImMessageSendInputSchema,
  ImThreadListInputSchema,
  type MiniappRequest,
  type MiniappResponse,
} from "@dormdeal/contracts";

import {
  cancelLock,
  confirmLock,
  getContext,
  listMessages,
  listThreads,
  openContext,
  sendMessage,
} from "./im-deal.js";
import { executeDealCommand } from "./deal-lifecycle.js";
import { sha256Hex } from "@dormdeal/shared";
import { recordRecommendationSignal } from "./recommendation.js";
import { domainFail, fail, ok } from "./response.js";
import type { ActorSnapshot, MiniappRouterDeps } from "./miniapp-router.js";

export async function handleImDeal(
  request: MiniappRequest,
  requestId: string,
  actor: ActorSnapshot,
  deps: MiniappRouterDeps,
): Promise<MiniappResponse> {
  const listings = deps.listings;
  const im = deps.im;
  if (!listings || !im) return fail(requestId, "INTERNAL");
  const chat = {
    actorId: actor.profileId,
    directory: deps.profileDirectory,
    wanted: deps.wanted,
  };

  if (request.action === "im.context.open") {
    const parsed = ImContextOpenInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const existed = parsed.data.listingId
      ? await im.getByListingBuyer(parsed.data.listingId, actor.profileId)
      : parsed.data.wantedId
        ? await im.getByWantedSeller(parsed.data.wantedId, actor.profileId)
        : null;
    const result = await openContext(im, listings, {
      ...chat,
      listingId: parsed.data.listingId,
      wantedId: parsed.data.wantedId,
      now: deps.now(),
    });
    if (!result.ok) return domainFail(requestId, result);
    if (!existed && deps.recommendations) {
      await recordRecommendationSignal({
        store: deps.recommendations,
        profileId: actor.profileId,
        targetType: parsed.data.listingId ? "listing" : "wanted",
        targetId: parsed.data.listingId ?? parsed.data.wantedId ?? "",
        action: "chat_open",
        now: deps.now(),
      }).catch(() => false);
    }
    return ok(requestId, result.data);
  }
  if (request.action === "im.thread.list") {
    const parsed = ImThreadListInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const items = await listThreads(im, listings, {
      ...chat,
      limit: parsed.data.limit ?? 30,
    });
    return ok(requestId, { items });
  }
  if (request.action === "im.message.list") {
    const parsed = ImMessageListInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await listMessages(im, listings, {
      ...chat,
      contextId: parsed.data.contextId,
      before: parsed.data.before,
      limit: parsed.data.limit ?? 40,
    });
    if (!result.ok) return domainFail(requestId, result);
    return ok(requestId, {
      context: result.data.context,
      items: result.data.items.map((item) => ({
        messageId: item.messageId,
        contextId: item.contextId,
        clientMessageId: item.clientMessageId,
        senderId: item.senderId,
        mine: item.senderId === actor.profileId,
        kind: item.kind,
        body: item.body,
        mediaPath: item.mediaPath,
        mediaName: item.mediaName,
        mediaBytes: item.mediaBytes,
        mime: item.mime,
        createdAt: item.createdAt,
      })),
    });
  }
  if (request.action === "im.message.send") {
    const parsed = ImMessageSendInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await sendMessage(im, listings, {
      ...chat,
      contextId: parsed.data.contextId,
      clientMessageId: parsed.data.clientMessageId,
      kind: parsed.data.kind,
      body: parsed.data.body,
      mediaPath: parsed.data.mediaPath,
      mediaName: parsed.data.mediaName,
      mediaBytes: parsed.data.mediaBytes,
      mime: parsed.data.mime,
      now: deps.now(),
    });
    if (!result.ok) return domainFail(requestId, result);
    return ok(requestId, {
      context: result.data.context,
      deduplicated: result.data.deduplicated,
      message: {
        messageId: result.data.message.messageId,
        contextId: result.data.message.contextId,
        clientMessageId: result.data.message.clientMessageId,
        senderId: result.data.message.senderId,
        mine: true,
        kind: result.data.message.kind,
        body: result.data.message.body,
        mediaPath: result.data.message.mediaPath,
        mediaName: result.data.message.mediaName,
        mediaBytes: result.data.message.mediaBytes,
        mime: result.data.message.mime,
        createdAt: result.data.message.createdAt,
      },
    });
  }
  if (request.action === "deal.get") {
    const parsed = DealGetInputSchema.safeParse(request.input ?? {});
    if (!parsed.success) return fail(requestId, "INVALID_INPUT");
    const result = await getContext(im, listings, {
      ...chat,
      contextId: parsed.data.contextId,
    });
    return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
  }
  const parsed = DealTransitionInputSchema.safeParse(request.input ?? {});
  if (!parsed.success) return fail(requestId, "INVALID_INPUT");
  if (parsed.data.to === "cancel" && deps.deals) {
    const deal = await deps.deals.forContext(parsed.data.contextId, actor.profileId);
    if (deal && ["accepted", "meeting", "disputed", "completed"].includes(deal.status)) {
      const commandId = sha256Hex(`${deal.dealId}:${actor.profileId}:${requestId}`);
      const changed = await executeDealCommand({
        store: deps.deals,
        deal,
        actorId: actor.profileId,
        commandId,
        eventId: "dev_" + commandId.slice(0, 28),
        now: deps.now(),
        request: {
          command: "cancel",
          expectedVersion: deal.version,
          reason: "通过聊天双确认入口取消本次面交",
        },
      });
      if (!changed.ok) return domainFail(requestId, changed);
      const context = await getContext(im, listings, { ...chat, contextId: parsed.data.contextId });
      return context.ok ? ok(requestId, context.data) : domainFail(requestId, context);
    }
  }
  const result =
    parsed.data.to === "confirm"
      ? await confirmLock(im, listings, {
          ...chat,
          contextId: parsed.data.contextId,
          now: deps.now(),
          requestId,
        })
      : await cancelLock(im, listings, {
          ...chat,
          contextId: parsed.data.contextId,
          now: deps.now(),
          requestId,
        });
  return result.ok ? ok(requestId, result.data) : domainFail(requestId, result);
}
