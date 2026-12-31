import type { ImContextView, ImThreadCard, ImThreadListView } from "@dormdeal/contracts";
import type { ChatBubble } from "./im-map";
import { createReadCache } from "./read-cache";

const contextCache = createReadCache<ImContextView>(45_000);
const messageCache = createReadCache<ChatBubble[]>(20_000);
const threadCache = createReadCache<ImThreadListView>(20_000);

const THREADS_KEY = "inbox";

export function getCachedContext(contextId: string): ImContextView | undefined {
  return contextCache.get(contextId);
}

export function setCachedContext(context: ImContextView): void {
  contextCache.set(context.contextId, context);
}

/** Header-only seed from inbox cards so chat can paint before deal.get returns. */
export function seedContextFromThread(item: ImThreadCard): void {
  if (contextCache.get(item.contextId)) return;
  contextCache.set(item.contextId, {
    contextId: item.contextId,
    kind: item.kind,
    listingId: item.listingId,
    wantedId: item.wantedId,
    listingTitle: item.listingTitle,
    listingStatus: item.listingStatus,
    listingPrice: null,
    coverPath: item.coverPath,
    peerNickname: item.peerNickname,
    peerAvatarPath: item.peerAvatarPath,
    peerCampusStatus: item.peerCampusStatus,
    peerSchoolName: item.peerSchoolName,
    peerUserId: item.peerUserId,
    myRole: item.myRole,
    buyerConfirmed: false,
    sellerConfirmed: false,
    iConfirmed: false,
    peerConfirmed: false,
    locked: item.locked,
    canConfirm: false,
    canCancel: false,
    confirmHint: item.locked ? "已锁定" : "加载中…",
    dealId: null,
  });
}

export function getCachedMessages(contextId: string): ChatBubble[] | undefined {
  return messageCache.get(contextId);
}

export function setCachedMessages(contextId: string, messages: ChatBubble[]): void {
  messageCache.set(contextId, messages);
}

export function getCachedThreads(): ImThreadListView | undefined {
  return threadCache.get(THREADS_KEY);
}

export function setCachedThreads(data: ImThreadListView): void {
  threadCache.set(THREADS_KEY, data);
  for (const item of data.items) seedContextFromThread(item);
}

export function invalidateImThreadCache(): void {
  threadCache.clear();
}
