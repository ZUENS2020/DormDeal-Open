import TencentCloudChat from "@tencentcloud/chat";
import { ImUserSigViewSchema, type ImContextView, type ImUserSigView } from "@dormdeal/contracts";
import { ApiError } from "./api/errors";
import { api } from "./runtime";
import {
  c2cConversationId,
  clipGroupName,
  contextIdFromCustom,
  contextPayload,
  groupConversationId,
  isGroupAlreadyThere,
  mapTimMessage,
  type ChatBubble,
  type ImConversationKind,
} from "./im-map";

type ChatSdk = ReturnType<typeof TencentCloudChat.create>;
type IncomingHandler = (event: { data?: unknown }) => void;

type BoundConversation = {
  conversationID: string;
  kind: ImConversationKind;
};

let sdk: ChatSdk | null = null;
let loginTask: Promise<"off" | "ready"> | null = null;
let currentUserId = "";
let issued: ImUserSigView | null = null;
let disabledUntil = 0;
const incoming = new Map<string, Set<(bubbles: ChatBubble[]) => void>>();
let incomingBound = false;
const conversationCache = new Map<string, BoundConversation>();

const USER_SIG_SKEW_MS = 60_000;

function loadGroupModule(): unknown {
  try {
    // Group APIs live in an optional SDK module; keep C2C fallback if it is missing.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loaded = require("@tencentcloud/chat/modules/group-module.js") as { default?: unknown };
    return loaded.default ?? loaded;
  } catch {
    return undefined;
  }
}

async function issueUserSig(): Promise<ImUserSigView> {
  return api.request("im.userSig.issue", {}, { decode: (raw) => ImUserSigViewSchema.parse(raw) });
}

function contextIdOfRow(row: unknown): string {
  if (!row || typeof row !== "object") return "";
  const conversationID = (row as { conversationID?: unknown }).conversationID;
  if (typeof conversationID === "string" && conversationID.startsWith("GROUP")) return conversationID.slice(5);
  return contextIdFromCustom((row as { cloudCustomData?: unknown }).cloudCustomData);
}

function onIncoming(event: { data?: unknown }) {
  const rows = Array.isArray(event.data) ? event.data : [];
  for (const [contextId, listeners] of incoming) {
    if (!listeners.size) continue;
    const bubbles = rows
      .filter((row) => contextIdOfRow(row) === contextId)
      .map((row) => mapTimMessage(row, currentUserId, contextId))
      .filter((item): item is ChatBubble => Boolean(item));
    if (!bubbles.length) continue;
    for (const listener of listeners) listener(bubbles);
  }
}

const incomingHandler: IncomingHandler = onIncoming;

function bindIncoming() {
  if (!sdk || incomingBound) return;
  sdk.on(TencentCloudChat.EVENT.MESSAGE_RECEIVED, incomingHandler);
  incomingBound = true;
}

function waitReady(chat: ChatSdk): Promise<void> {
  if (chat.isReady()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      chat.off(TencentCloudChat.EVENT.SDK_READY, onReady);
      reject(new ApiError("TIMEOUT"));
    }, 8000);
    const onReady = () => {
      clearTimeout(timer);
      chat.off(TencentCloudChat.EVENT.SDK_READY, onReady);
      resolve();
    };
    chat.on(TencentCloudChat.EVENT.SDK_READY, onReady);
  });
}

function userSigReusable(userId: string): boolean {
  return Boolean(
    issued?.imEnabled &&
      issued.userId === userId &&
      issued.userSig &&
      issued.sdkAppId &&
      typeof issued.expireAt === "number" &&
      Date.now() < issued.expireAt - USER_SIG_SKEW_MS,
  );
}

async function login(userId: string): Promise<"off" | "ready"> {
  if (!userSigReusable(userId)) {
    issued = await issueUserSig();
  }
  if (!issued?.imEnabled || !issued.sdkAppId || !issued.userSig || issued.userId !== userId) {
    currentUserId = "";
    conversationCache.clear();
    disabledUntil = Date.now() + 60_000;
    return "off";
  }
  disabledUntil = 0;
  if (!sdk) {
    const GroupModule = loadGroupModule();
    const options: { SDKAppID: number; modules?: Record<string, unknown> } = { SDKAppID: issued.sdkAppId };
    if (GroupModule) options.modules = { "group-module": GroupModule };
    sdk = TencentCloudChat.create(options as Parameters<typeof TencentCloudChat.create>[0]);
    sdk.setLogLevel(1);
    bindIncoming();
  }
  if (!(sdk.isReady() && currentUserId === userId)) {
    await sdk.login({ userID: issued.userId, userSig: issued.userSig });
    await waitReady(sdk);
    conversationCache.clear();
  }
  currentUserId = issued.userId;
  return "ready";
}

export async function ensureImLogin(userId: string): Promise<"off" | "ready"> {
  if (!userId) return "off";
  if (issued?.userId === userId && Date.now() < disabledUntil) return "off";
  if (issued?.imEnabled && issued.userId === userId && issued.userSig && sdk?.isReady() && currentUserId === userId) {
    return "ready";
  }
  if (loginTask) return loginTask;
  loginTask = login(userId).finally(() => {
    loginTask = null;
  });
  return loginTask;
}

async function addPeer(groupID: string, peerUserId: string): Promise<void> {
  if (!sdk) return;
  try {
    await sdk.addGroupMember({ groupID, userIDList: [peerUserId] });
  } catch (error) {
    if (!isGroupAlreadyThere(error)) throw error;
  }
}

export async function ensureImConversation(context: ImContextView): Promise<BoundConversation> {
  if (!sdk) throw new ApiError("NETWORK");
  const cached = conversationCache.get(context.contextId);
  if (cached) return cached;
  const groupID = context.contextId;
  try {
    await sdk.getGroupProfile({ groupID });
    await addPeer(groupID, context.peerUserId);
    const bound = { conversationID: groupConversationId(groupID), kind: "group" as const };
    conversationCache.set(context.contextId, bound);
    return bound;
  } catch (lookupError) {
    try {
      await sdk.createGroup({
        groupID,
        name: clipGroupName(context.listingTitle),
        type: TencentCloudChat.TYPES.GRP_WORK,
        memberList: [{ userID: context.peerUserId }],
      });
      const bound = { conversationID: groupConversationId(groupID), kind: "group" as const };
      conversationCache.set(context.contextId, bound);
      return bound;
    } catch (createError) {
      if (isGroupAlreadyThere(createError) || isGroupAlreadyThere(lookupError)) {
        await addPeer(groupID, context.peerUserId);
        const bound = { conversationID: groupConversationId(groupID), kind: "group" as const };
        conversationCache.set(context.contextId, bound);
        return bound;
      }
      const bound = { conversationID: c2cConversationId(context.peerUserId), kind: "c2c" as const };
      conversationCache.set(context.contextId, bound);
      return bound;
    }
  }
}

function unwrapList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (!raw || typeof raw !== "object") return [];
  const data = (raw as { data?: unknown }).data;
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    const list = (data as { messageList?: unknown; conversationList?: unknown }).messageList
      ?? (data as { conversationList?: unknown }).conversationList;
    if (Array.isArray(list)) return list;
  }
  return [];
}

export async function listImMessages(context: ImContextView): Promise<ChatBubble[]> {
  if (!sdk) return [];
  const bound = await ensureImConversation(context);
  const raw = await sdk.getMessageList({ conversationID: bound.conversationID });
  const bubbles = unwrapList(raw)
    .map((row) => mapTimMessage(row, currentUserId, context.contextId))
    .filter((item): item is ChatBubble => Boolean(item));
  void sdk.setMessageRead({ conversationID: bound.conversationID }).catch(() => undefined);
  return bubbles;
}

export async function sendImMessage(context: ImContextView, body: string): Promise<ChatBubble> {
  if (!sdk) throw new ApiError("NETWORK");
  const text = body.trim();
  if (!text) throw new ApiError("INVALID_INPUT");
  const bound = await ensureImConversation(context);
  const message = sdk.createTextMessage({
    to: bound.kind === "group" ? context.contextId : context.peerUserId,
    conversationType: bound.kind === "group" ? TencentCloudChat.TYPES.CONV_GROUP : TencentCloudChat.TYPES.CONV_C2C,
    payload: { text },
    cloudCustomData: contextPayload(context.contextId),
  });
  const sent = await sdk.sendMessage(message);
  const mapped =
    mapTimMessage((sent as { data?: { message?: unknown } })?.data?.message ?? sent?.data ?? message, currentUserId, context.contextId) ??
    mapTimMessage(message, currentUserId, context.contextId);
  if (!mapped) throw new ApiError("INVALID_RESPONSE");
  return mapped;
}

export function subscribeImMessages(
  contextId: string,
  listener: (bubbles: ChatBubble[]) => void,
): () => void {
  const bucket = incoming.get(contextId) ?? new Set<(bubbles: ChatBubble[]) => void>();
  bucket.add(listener);
  incoming.set(contextId, bucket);
  bindIncoming();
  return () => {
    const current = incoming.get(contextId);
    current?.delete(listener);
    if (current && !current.size) incoming.delete(contextId);
  };
}
