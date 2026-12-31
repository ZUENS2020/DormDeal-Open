import { issueUserSig, type ImCredentials } from "@dormdeal/domain";

export type AdminChatMessage = {
  messageId: string;
  senderId: string;
  body: string;
  createdAt: string;
  source: "im" | "mysql";
};

type TimJson = {
  ErrorCode?: number;
  ErrorInfo?: string;
  MsgList?: unknown[];
  Complete?: number;
  LastMsgKey?: string;
};

function credentialsFromEnv(env: NodeJS.ProcessEnv = process.env): ImCredentials {
  return {
    enabled: true,
    sdkAppId: env.IM_SDK_APP_ID,
    secretKey: env.IM_SECRET_KEY,
  };
}

function adminUserId(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.IM_ADMIN_USER_ID?.trim() || "administrator";
  return raw.slice(0, 32);
}

export function textFromTimMsgBody(body: unknown): string {
  if (!Array.isArray(body)) return "";
  const parts: string[] = [];
  for (const item of body) {
    if (!item || typeof item !== "object") continue;
    const row = item as { MsgType?: unknown; MsgContent?: { Text?: unknown } };
    if (row.MsgType === "TIMTextElem" && typeof row.MsgContent?.Text === "string") {
      const text = row.MsgContent.Text.trim();
      if (text) parts.push(text);
    }
  }
  return parts.join("\n");
}

export function contextIdFromTimCustom(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = JSON.parse(raw) as { contextId?: unknown };
    return typeof parsed.contextId === "string" ? parsed.contextId : "";
  } catch {
    return "";
  }
}

export function mapTimGroupMessages(list: unknown, contextId: string): AdminChatMessage[] {
  if (!Array.isArray(list)) return [];
  const items: AdminChatMessage[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const body = textFromTimMsgBody(row.MsgBody);
    if (!body) continue;
    const custom = contextIdFromTimCustom(row.CloudCustomData);
    if (custom && custom !== contextId) continue;
    const senderId = typeof row.From_Account === "string" ? row.From_Account : "";
    const seq = row.MsgSeq ?? row.MsgRandom ?? "";
    const time = typeof row.MsgTimeStamp === "number" ? row.MsgTimeStamp : 0;
    if (!senderId) continue;
    items.push({
      messageId: `im_${String(seq)}_${time}`,
      senderId,
      body,
      createdAt: new Date((time > 1e12 ? time : time * 1000) || 0).toISOString(),
      source: "im",
    });
  }
  return items;
}

export function mergeAdminMessages(local: AdminChatMessage[], remote: AdminChatMessage[]): AdminChatMessage[] {
  const seen = new Set<string>();
  const merged: AdminChatMessage[] = [];
  const keyOf = (item: AdminChatMessage) =>
    `${item.senderId}|${item.body}|${Math.floor(Date.parse(item.createdAt) / 2000)}`;
  for (const item of [...remote, ...local]) {
    const key = item.source === "im" ? item.messageId : keyOf(item);
    if (seen.has(key) || seen.has(keyOf(item))) continue;
    seen.add(key);
    seen.add(keyOf(item));
    merged.push(item);
  }
  return merged.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.messageId.localeCompare(b.messageId));
}

async function timPost(
  credentials: ImCredentials,
  identifier: string,
  service: string,
  command: string,
  payload: Record<string, unknown>,
): Promise<TimJson> {
  const issued = issueUserSig(identifier, credentials);
  if (!issued.imEnabled || !issued.sdkAppId || !issued.userSig) {
    return { ErrorCode: 70009, ErrorInfo: "im_disabled" };
  }
  const random = Math.floor(Math.random() * 4_294_967_295);
  const url =
    `https://console.tim.qq.com/v4/${service}/${command}` +
    `?sdkappid=${issued.sdkAppId}&identifier=${encodeURIComponent(identifier)}` +
    `&usersig=${encodeURIComponent(issued.userSig)}&random=${random}&contenttype=json`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const json = (await response.json()) as TimJson;
  return json && typeof json === "object" ? json : { ErrorCode: 60000 };
}

async function ensureAccount(credentials: ImCredentials, identifier: string): Promise<void> {
  await timPost(credentials, identifier, "im_open_login_svc", "account_import", {
    Identifier: identifier,
  });
}

async function pullGroup(credentials: ImCredentials, identifier: string, contextId: string): Promise<AdminChatMessage[]> {
  const items: AdminChatMessage[] = [];
  let reqMsgSeq: number | undefined;
  for (let page = 0; page < 8; page += 1) {
    const body: Record<string, unknown> = { GroupId: contextId, ReqMsgNumber: 20 };
    if (reqMsgSeq && reqMsgSeq > 0) body.ReqMsgSeq = reqMsgSeq;
    const json = await timPost(credentials, identifier, "group_open_http_svc", "group_msg_get_simple", body);
    if ((json.ErrorCode ?? 0) !== 0) break;
    const batch = mapTimGroupMessages(json.MsgList, contextId);
    items.push(...batch);
    const list = Array.isArray(json.MsgList) ? json.MsgList : [];
    const last = list[0] && typeof list[0] === "object" ? (list[0] as { MsgSeq?: number }) : null;
    if (json.Complete === 1 || !last?.MsgSeq) break;
    reqMsgSeq = last.MsgSeq - 1;
    if (reqMsgSeq <= 0) break;
  }
  return items;
}

async function pullC2C(
  credentials: ImCredentials,
  identifier: string,
  peerId: string,
  contextId: string,
): Promise<AdminChatMessage[]> {
  const json = await timPost(credentials, identifier, "openim", "admin_getroammsg", {
    Operator_Account: identifier,
    Peer_Account: peerId,
    MaxCnt: 100,
    MinTime: 0,
    MaxTime: Math.floor(Date.now() / 1000),
  });
  if ((json.ErrorCode ?? 0) !== 0) return [];
  const list = (json as { MsgList?: unknown[] }).MsgList ?? [];
  return mapTimGroupMessages(list, contextId);
}

export async function pullImHistory(input: {
  contextId: string;
  buyerId: string;
  sellerId: string;
}): Promise<AdminChatMessage[]> {
  const credentials = credentialsFromEnv();
  const adminId = adminUserId();
  if (!credentials.sdkAppId || !credentials.secretKey) return [];
  try {
    await ensureAccount(credentials, adminId);
    await ensureAccount(credentials, input.buyerId);
    await ensureAccount(credentials, input.sellerId);
  } catch {
    // Account import is best-effort; history pull can still succeed for existing users.
  }
  const fromGroup = await pullGroup(credentials, adminId, input.contextId);
  if (fromGroup.length) return fromGroup;
  const asBuyer = await pullGroup(credentials, input.buyerId, input.contextId);
  if (asBuyer.length) return asBuyer;
  const c2c = await pullC2C(credentials, adminId, input.sellerId, input.contextId);
  if (c2c.length) return c2c;
  return pullC2C(credentials, input.buyerId, input.sellerId, input.contextId);
}
