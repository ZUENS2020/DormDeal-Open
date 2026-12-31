import { issueUserSig, type ImCredentials } from "@dormdeal/domain";
import { emitMetric, logJson, METRIC_NAMES } from "@dormdeal/shared";

type TimJson = {
  ErrorCode?: number;
  ErrorInfo?: string;
};

export type ChatMessageCreatedPayload = {
  messageId: string;
  contextId: string;
  senderId: string;
  peerUserId: string;
  kind: "text" | "image" | "file" | string;
  body: string;
  mediaPath?: string | null;
  mediaName?: string | null;
};

function credentialsFromEnv(env: NodeJS.ProcessEnv = process.env): ImCredentials {
  return {
    enabled: true,
    sdkAppId: env.IM_SDK_APP_ID,
    secretKey: env.IM_SECRET_KEY,
  };
}

function adminUserId(env: NodeJS.ProcessEnv = process.env): string {
  return (env.IM_ADMIN_USER_ID?.trim() || "administrator").slice(0, 32);
}

function previewText(payload: ChatMessageCreatedPayload): string {
  if (payload.kind === "image") return payload.body.trim() || "[图片]";
  if (payload.kind === "file") return payload.body.trim() || `[文件] ${payload.mediaName || "附件"}`;
  return payload.body.trim() || " ";
}

function customData(payload: ChatMessageCreatedPayload): string {
  return JSON.stringify({
    contextId: payload.contextId,
    messageId: payload.messageId,
    kind: payload.kind,
    body: payload.body,
    mediaPath: payload.mediaPath ?? null,
    mediaName: payload.mediaName ?? null,
  });
}

async function timPost(
  credentials: ImCredentials,
  identifier: string,
  service: string,
  command: string,
  body: Record<string, unknown>,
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
    body: JSON.stringify(body),
  });
  const json = (await response.json()) as TimJson;
  return json && typeof json === "object" ? json : { ErrorCode: 60000 };
}

async function ensureAccount(credentials: ImCredentials, identifier: string): Promise<void> {
  await timPost(credentials, identifier, "im_open_login_svc", "account_import", {
    Identifier: identifier,
  });
}

function parsePayload(raw: unknown): ChatMessageCreatedPayload | null {
  let value = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const messageId = typeof row.messageId === "string" ? row.messageId : "";
  const contextId = typeof row.contextId === "string" ? row.contextId : "";
  const senderId = typeof row.senderId === "string" ? row.senderId : "";
  const peerUserId = typeof row.peerUserId === "string" ? row.peerUserId : "";
  if (!messageId || !contextId || !senderId || !peerUserId) return null;
  return {
    messageId,
    contextId,
    senderId,
    peerUserId,
    kind: typeof row.kind === "string" ? row.kind : "text",
    body: typeof row.body === "string" ? row.body : "",
    mediaPath: typeof row.mediaPath === "string" ? row.mediaPath : null,
    mediaName: typeof row.mediaName === "string" ? row.mediaName : null,
  };
}

/** Push a durable BFF message onto TIM (group preferred, C2C fallback). No-op if IM keys missing. */
export async function pushChatMessageToTim(
  rawPayload: unknown,
  env: NodeJS.ProcessEnv = process.env,
): Promise<"skipped" | "ok" | "failed"> {
  if (!env.IM_SDK_APP_ID?.trim() || !env.IM_SECRET_KEY?.trim()) return "skipped";
  const payload = parsePayload(rawPayload);
  if (!payload) return "failed";

  const credentials = credentialsFromEnv(env);
  const adminId = adminUserId(env);
  try {
    await ensureAccount(credentials, adminId);
    await ensureAccount(credentials, payload.senderId);
    await ensureAccount(credentials, payload.peerUserId);
  } catch (error) {
    // best-effort: account import failure does not block the message push itself
    logJson("warn", "im-push-account-import-failed", {
      service: "im-push",
      reason: error instanceof Error ? error.message.slice(0, 80) : "unknown",
    });
    emitMetric(METRIC_NAMES.IM_PUSH_FAILURE_TOTAL, 1, {
      service: "im-push",
      reason: "account_import",
      kind: "abnormal",
    });
  }

  const msgBody = [
    {
      MsgType: "TIMTextElem",
      MsgContent: { Text: previewText(payload) },
    },
  ];
  const cloudCustomData = customData(payload);

  const group = await timPost(credentials, adminId, "group_open_http_svc", "send_group_msg", {
    GroupId: payload.contextId,
    From_Account: payload.senderId,
    Random: Math.floor(Math.random() * 4_294_967_295),
    CloudCustomData: cloudCustomData,
    MsgBody: msgBody,
  });
  if ((group.ErrorCode ?? 0) === 0) return "ok";

  // Group may not exist yet — fall back to C2C with contextId in custom data.
  const c2c = await timPost(credentials, adminId, "openim", "sendmsg", {
    SyncOtherMachine: 1,
    From_Account: payload.senderId,
    To_Account: payload.peerUserId,
    MsgRandom: Math.floor(Math.random() * 4_294_967_295),
    CloudCustomData: cloudCustomData,
    MsgBody: msgBody,
  });
  if ((c2c.ErrorCode ?? 0) === 0) return "ok";
  return "failed";
}
