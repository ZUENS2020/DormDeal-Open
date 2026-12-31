import {
  DealGetInputSchema,
  DealTransitionInputSchema,
  ImContextOpenInputSchema,
  ImContextViewSchema,
  ImMessageListViewSchema,
  ImMessageSendInputSchema,
  ImThreadListViewSchema,
  ChatMessageViewSchema,
  type ChatMessageKind,
  type ImContextView,
  type ImKind,
  type ImMessageListView,
  type ImRole,
  type ImThreadListView,
  type ChatMessageView,
} from "@dormdeal/contracts";
import { api } from "./runtime";
import {
  getCachedContext,
  getCachedThreads,
  invalidateImThreadCache,
  setCachedContext,
  setCachedThreads,
} from "./im-cache";

export type { ImContextView, ImThreadListView, ImMessageListView, ChatMessageView };

export function peerFallbackLabel(kind?: ImKind, myRole?: ImRole): string {
  if (kind === "wanted") return myRole === "seller" ? "发布人" : "同学";
  return myRole === "buyer" ? "发布人" : "同学";
}

/** Last 4 of profile id so anonymous peers on the same listing stay distinguishable. */
export function peerAnonSuffix(peerUserId: string | null | undefined): string {
  const id = peerUserId?.trim() ?? "";
  if (id.length < 4) return "";
  return id.slice(-4).toUpperCase();
}

export function peerDisplayName(
  peerNickname: string | null | undefined,
  kind?: ImKind,
  myRole?: ImRole,
  peerUserId?: string | null,
): string {
  const nickname = peerNickname?.trim();
  if (nickname) return nickname;
  const base = peerFallbackLabel(kind, myRole);
  const suffix = peerAnonSuffix(peerUserId);
  return suffix ? `${base}·${suffix}` : base;
}

export function peerInitial(name: string): string {
  const trimmed = name.trim();
  return trimmed ? trimmed.slice(0, 1) : "同";
}

export function peerCampusLabel(status: string | null | undefined): string {
  if (status === "verified") return "已认证";
  if (status === "pending") return "认证中";
  return "";
}

export function peerMetaLine(input: {
  schoolName?: string | null;
  campusStatus?: string | null;
}): string {
  const bits: string[] = [];
  if (input.schoolName?.trim()) bits.push(input.schoolName.trim());
  const campus = peerCampusLabel(input.campusStatus);
  if (campus) bits.push(campus);
  return bits.join(" · ");
}

export async function openChatContext(
  input: { listingId: string; wantedId?: never } | { wantedId: string; listingId?: never },
): Promise<ImContextView> {
  const context = await api.request("im.context.open", ImContextOpenInputSchema.parse(input), {
    decode: (raw) => ImContextViewSchema.parse(raw),
  });
  setCachedContext(context);
  invalidateImThreadCache();
  return context;
}

export async function listChatThreads(options?: { fresh?: boolean }): Promise<ImThreadListView> {
  if (!options?.fresh) {
    const hit = getCachedThreads();
    if (hit) return hit;
  }
  const data = await api.request("im.thread.list", {}, {
    decode: (raw) => ImThreadListViewSchema.parse(raw),
  });
  setCachedThreads(data);
  return data;
}

export async function listChatMessages(contextId: string): Promise<ImMessageListView> {
  return api.request("im.message.list", { contextId }, {
    decode: (raw) => ImMessageListViewSchema.parse(raw),
  });
}

export async function sendChatMessage(input: {
  contextId: string;
  clientMessageId: string;
  kind?: ChatMessageKind;
  body?: string;
  mediaPath?: string;
  mediaName?: string;
  mediaBytes?: number;
  mime?: string;
}): Promise<{
  context: ImContextView;
  message: ChatMessageView;
  deduplicated: boolean;
}> {
  return api.request("im.message.send", ImMessageSendInputSchema.parse(input), {
    decode: (raw) => {
      const row = raw as { context: unknown; message: unknown; deduplicated?: unknown };
      return {
        context: ImContextViewSchema.parse(row.context),
        message: ChatMessageViewSchema.parse(row.message),
        deduplicated: Boolean(row.deduplicated),
      };
    },
  });
}

export async function getDealContext(
  contextId: string,
  options?: { fresh?: boolean },
): Promise<ImContextView> {
  if (!options?.fresh) {
    const hit = getCachedContext(contextId);
    if (hit) return hit;
  }
  const context = await api.request("deal.get", DealGetInputSchema.parse({ contextId }), {
    decode: (raw) => ImContextViewSchema.parse(raw),
  });
  setCachedContext(context);
  return context;
}

export async function transitionDeal(
  contextId: string,
  to: "confirm" | "cancel",
): Promise<ImContextView> {
  const context = await api.request("deal.transition", DealTransitionInputSchema.parse({ contextId, to }), {
    decode: (raw) => ImContextViewSchema.parse(raw),
  });
  setCachedContext(context);
  invalidateImThreadCache();
  return context;
}
