import type { ErrorCode } from "@dormdeal/contracts";
import { ERROR_MESSAGES } from "@dormdeal/contracts";

import {
  completeCampusIdsCallback,
  createMockCasAdapter,
  type CampusIdsStore,
  type CasAdapter,
} from "./campus-ids.js";

export type CampusIdsHttpEvent = {
  httpMethod?: string;
  method?: string;
  path?: string;
  pathName?: string;
  queryString?: string;
  queryStringParameters?: Record<string, string | undefined>;
  headers?: Record<string, string | undefined>;
};

export type CampusIdsHttpResult = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
};

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function page(title: string, body: string): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; margin: 24px; color: #2d2823; background: #faf9f6; }
    a, button { color: #bd5338; }
    .card { background: #fff; padding: 20px; border-radius: 12px; max-width: 420px; }
  </style>
</head>
<body>
  <div class="card">${body}</div>
</body>
</html>`;
}

export function campusIdsStartHtml(input: {
  state: string;
  mock: boolean;
  loginUrl?: string;
  service?: string;
}): string {
  const state = encodeURIComponent(input.state);
  if (input.mock) {
    return page(
      "西电 IDS 模拟登录",
      `<p>这是预发 mock，不会打开学校 IDS 登录页。</p>
<p>请用微信内置浏览器打开本页。不要在小程序 web-view 里打开学校登录页。</p>
<p><a href="?ticket=mock_student_${Date.now()}&amp;state=${state}">模拟学生登录</a></p>
<p><a href="?ticket=mock_staff_${Date.now()}&amp;state=${state}">模拟教工登录</a></p>`,
    );
  }
  const login = input.loginUrl ?? "";
  const service = input.service ?? "";
  const href = `${login}${login.includes("?") ? "&" : "?"}service=${encodeURIComponent(service)}`;
  return page(
    "即将前往西电 IDS",
    `<p>将跳转到学校统一身份认证。请在微信内置或系统浏览器完成，不要用小程序内网页打开 IDS。</p>
<p><a href="${escapeHtml(href)}">前往西电 IDS</a></p>
<script>location.replace(${JSON.stringify(href)});</script>`,
  );
}

export function campusIdsResultHtml(input: {
  ok: boolean;
  intent?: "bind" | "unbind";
  code?: ErrorCode;
  openScheme?: string;
  logoutUrl?: string;
}): string {
  const title = input.ok
    ? input.intent === "unbind"
      ? "已解除校园绑定"
      : "西电认证已完成"
    : "校园认证未完成";
  const detail = input.ok
    ? input.intent === "unbind"
      ? "已不能发布或出价。未进入交易的帖已下架。聊天和进行中的交易仍可继续。"
      : "已与当前微信绑定。广场不会展示学号、工号或姓名。"
    : input.code
      ? ERROR_MESSAGES[input.code]
      : "请返回小程序重试。";
  const open = input.openScheme
    ? `<p><a href="${escapeHtml(input.openScheme)}">打开 DormDeal</a></p>`
    : "<p>请返回微信打开 DormDeal → 我的。</p>";
  const logout =
    input.ok && input.intent === "unbind" && input.logoutUrl
      ? `<p><a href="${escapeHtml(input.logoutUrl)}">结束学校登录会话</a></p>`
      : "";
  return page(title, `<h1>${escapeHtml(title)}</h1><p>${escapeHtml(detail)}</p>${open}${logout}`);
}

export function queryValue(event: CampusIdsHttpEvent, name: string): string | undefined {
  const fromMap = event.queryStringParameters?.[name];
  if (fromMap) return fromMap;
  const rawQuery = event.queryString ?? "";
  const pathWithQuery = event.path ?? event.pathName ?? "";
  const search = rawQuery || pathWithQuery.split("?")[1] || "";
  if (!search) return undefined;
  return new URLSearchParams(search).get(name) ?? undefined;
}

export function requestPath(event: CampusIdsHttpEvent): string {
  const raw = event.path ?? event.pathName ?? "/";
  const q = raw.indexOf("?");
  return q >= 0 ? raw.slice(0, q) : raw;
}

export function isCampusIdsPath(path: string): boolean {
  return /campus-ids/i.test(path);
}

export function htmlResult(
  statusCode: number,
  body: string,
  extraHeaders?: Record<string, string>,
): CampusIdsHttpResult {
  return {
    statusCode,
    headers: { "Content-Type": "text/html; charset=utf-8", ...extraHeaders },
    body,
  };
}

function cookieValue(event: CampusIdsHttpEvent, name: string): string | undefined {
  const raw = event.headers?.cookie ?? event.headers?.Cookie ?? "";
  const match = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(raw);
  return match?.[1] ? decodeURIComponent(match[1]) : undefined;
}

export type CampusIdsHttpDeps = {
  now: () => number;
  store: CampusIdsStore;
  cas?: CasAdapter;
  service: string;
  schoolId: string;
  stateSecret: string;
  campusIdSecret: string;
  encryptLegalName: (name: string) => string;
  allowMock: boolean;
  loginUrl?: string;
  logoutUrl?: string;
  openScheme?: string;
};

export async function handleCampusIdsHttp(
  event: CampusIdsHttpEvent,
  deps: CampusIdsHttpDeps,
): Promise<CampusIdsHttpResult> {
  const method = (event.httpMethod ?? event.method ?? "GET").toUpperCase();
  if (method !== "GET" && method !== "HEAD") {
    return htmlResult(405, campusIdsResultHtml({ ok: false, code: "INVALID_INPUT" }));
  }
  const state = queryValue(event, "state") || cookieValue(event, "dd_ids_state") || "";
  const ticket = queryValue(event, "ticket");
  if (!ticket) {
    if (!state) return htmlResult(400, campusIdsResultHtml({ ok: false, code: "INVALID_INPUT" }));
    const mock = deps.allowMock || !deps.loginUrl;
    return htmlResult(200, campusIdsStartHtml({
      state,
      mock,
      loginUrl: deps.loginUrl,
      service: deps.service,
    }), {
      "Set-Cookie": `dd_ids_state=${encodeURIComponent(state)}; Max-Age=600; Path=/; Secure; HttpOnly; SameSite=Lax`,
    });
  }

  const cas = deps.cas ?? (deps.allowMock ? createMockCasAdapter() : undefined);
  if (!cas) return htmlResult(503, campusIdsResultHtml({ ok: false, code: "INTERNAL" }));

  const result = await completeCampusIdsCallback({
    state,
    ticket,
    service: deps.service,
    schoolId: deps.schoolId,
    campusIdSecret: deps.campusIdSecret,
    stateSecret: deps.stateSecret,
    now: deps.now(),
    store: deps.store,
    cas,
    encryptLegalName: deps.encryptLegalName,
  });
  if (!result.ok) {
    return htmlResult(400, campusIdsResultHtml({ ok: false, code: result.code, openScheme: deps.openScheme }));
  }
  return htmlResult(
    200,
    campusIdsResultHtml({
      ok: true,
      intent: result.intent,
      openScheme: deps.openScheme,
      logoutUrl: result.intent === "unbind" ? deps.logoutUrl : undefined,
    }),
  );
}
