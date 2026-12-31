import type { ChatMessageKind, ChatMessageView } from "@dormdeal/contracts";

export type ChatBubble = {
  messageId: string;
  clientMessageId: string;
  senderId: string;
  mine: boolean;
  kind: ChatMessageKind;
  body: string;
  mediaPath: string | null;
  mediaName: string | null;
  mediaBytes: number | null;
  mime: string | null;
  mediaUrl: string;
  sizeLabel: string;
  createdAt: number;
};

export type ImConversationKind = "group" | "c2c";

export function groupConversationId(contextId: string): string {
  return `GROUP${contextId}`;
}

export function c2cConversationId(peerUserId: string): string {
  return `C2C${peerUserId}`;
}

export function clipGroupName(title: string): string {
  let bytes = 0;
  let out = "";
  for (const ch of Array.from(title.trim() || "会话")) {
    const code = ch.codePointAt(0) ?? 0;
    const size = code <= 0x7f ? 1 : code <= 0x7ff ? 2 : 3;
    if (bytes + size > 30) break;
    bytes += size;
    out += ch;
  }
  return out || "会话";
}

export function contextPayload(contextId: string, messageId?: string): string {
  return JSON.stringify(messageId ? { contextId, messageId } : { contextId });
}

export function contextIdFromCustom(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = JSON.parse(raw) as { contextId?: unknown };
    return typeof parsed.contextId === "string" ? parsed.contextId : "";
  } catch {
    return "";
  }
}

function customFields(raw: unknown): {
  contextId: string;
  messageId: string;
  kind: ChatMessageKind;
  body: string;
  mediaPath: string | null;
  mediaName: string | null;
} | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const contextId = typeof parsed.contextId === "string" ? parsed.contextId : "";
    if (!contextId) return null;
    const kindRaw = typeof parsed.kind === "string" ? parsed.kind : "text";
    const kind: ChatMessageKind =
      kindRaw === "image" || kindRaw === "file" ? kindRaw : "text";
    return {
      contextId,
      messageId: typeof parsed.messageId === "string" ? parsed.messageId : "",
      kind,
      body: typeof parsed.body === "string" ? parsed.body : "",
      mediaPath: typeof parsed.mediaPath === "string" ? parsed.mediaPath : null,
      mediaName: typeof parsed.mediaName === "string" ? parsed.mediaName : null,
    };
  } catch {
    return null;
  }
}

export function timErrorCode(error: unknown): number {
  if (!error || typeof error !== "object") return 0;
  const code = (error as { code?: unknown }).code;
  const n = typeof code === "number" ? code : Number(code);
  return Number.isFinite(n) ? n : 0;
}

export function isGroupAlreadyThere(error: unknown): boolean {
  const code = timErrorCode(error);
  return code === 10013 || code === 10021 || code === 10025;
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function bubbleFromChatMessage(
  message: ChatMessageView,
  mediaUrl = "",
): ChatBubble {
  return {
    messageId: message.messageId,
    clientMessageId: message.clientMessageId,
    senderId: message.senderId,
    mine: message.mine,
    kind: message.kind,
    body: message.body,
    mediaPath: message.mediaPath,
    mediaName: message.mediaName,
    mediaBytes: message.mediaBytes,
    mime: message.mime,
    mediaUrl,
    sizeLabel: formatBytes(message.mediaBytes),
    createdAt: message.createdAt,
  };
}

/** Map TIM realtime push → bubble. Prefer BFF messageId from CloudCustomData. */
export function mapTimMessage(raw: unknown, actorId: string, contextId: string): ChatBubble | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const custom = customFields(row.cloudCustomData);
  if (custom && custom.contextId !== contextId) return null;
  if (!custom) {
    const legacy = contextIdFromCustom(row.cloudCustomData);
    if (legacy && legacy !== contextId) return null;
  }

  const type = typeof row.type === "string" ? row.type : "";
  const payload = row.payload && typeof row.payload === "object" ? (row.payload as { text?: unknown }) : {};
  const textBody = typeof payload.text === "string" ? payload.text.trim() : "";
  const kind = custom?.kind ?? "text";
  const body = (custom?.body || textBody).trim();
  if (kind === "text" && !body) return null;
  if (type && type !== "TIMTextElem" && !custom?.messageId) return null;

  const senderId = typeof row.from === "string" ? row.from : "";
  const messageId = custom?.messageId || (typeof row.ID === "string" ? row.ID : "");
  const time = typeof row.time === "number" ? row.time : 0;
  if (!messageId || !senderId) return null;

  return {
    messageId,
    clientMessageId: messageId,
    senderId,
    mine: senderId === actorId,
    kind,
    body:
      kind === "text"
        ? body
        : body || (kind === "image" ? "[图片]" : `[文件] ${custom?.mediaName || "附件"}`),
    mediaPath: custom?.mediaPath ?? null,
    mediaName: custom?.mediaName ?? null,
    mediaBytes: null,
    mime: null,
    mediaUrl: "",
    sizeLabel: "",
    createdAt: time > 1e12 ? time : time * 1000,
  };
}

export function previewFromConversation(
  raw: unknown,
  contextId: string,
): { lastBody: string; lastAt: number } | null {
  if (!raw || typeof raw !== "object") return null;
  const last = (raw as { lastMessage?: unknown }).lastMessage;
  if (!last || typeof last !== "object") return null;
  const row = last as Record<string, unknown>;
  const custom = contextIdFromCustom(row.cloudCustomData);
  if (custom && custom !== contextId) return null;
  const payload = row.payload && typeof row.payload === "object" ? (row.payload as { text?: unknown }) : {};
  const shown = typeof row.messageForShow === "string" ? row.messageForShow.trim() : "";
  const text = typeof payload.text === "string" ? payload.text.trim() : shown;
  if (!text) return null;
  const time = typeof row.lastTime === "number" ? row.lastTime : typeof row.time === "number" ? row.time : 0;
  return {
    lastBody: text,
    lastAt: time > 1e12 ? time : time * 1000,
  };
}

export function mergeBubbles(existing: ChatBubble[], incoming: ChatBubble[]): ChatBubble[] {
  if (!incoming.length) return existing;
  const byId = new Map(existing.map((item) => [item.messageId, item]));
  for (const item of incoming) {
    const prev = byId.get(item.messageId);
    if (!prev) {
      byId.set(item.messageId, item);
      continue;
    }
    byId.set(item.messageId, {
      ...prev,
      ...item,
      mediaUrl: item.mediaUrl || prev.mediaUrl,
    });
  }
  return [...byId.values()].sort(
    (a, b) => a.createdAt - b.createdAt || a.messageId.localeCompare(b.messageId),
  );
}
