import type { AccessTokenVerification } from "@dormdeal/domain";

import { cloudBaseAuthBase } from "./env.js";

const VERIFY_TIMEOUT_MS = 5000;

export function uidFromTokenIntrospection(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const rec = body as Record<string, unknown>;
  const uid = rec.sub ?? rec.user_id;
  if (typeof uid !== "string" || uid.length === 0 || uid.length > 64) return null;
  return uid;
}

function looksLikeBareNumericUid(token: string): boolean {
  return /^\d{8,32}$/.test(token);
}

async function getJson(url: string, accessToken: string, signal: AbortSignal): Promise<Response> {
  return fetch(url, {
    method: "GET",
    headers: { Authorization: `Bearer ${accessToken}` },
    signal,
  });
}

export async function verifyCloudBaseAccessToken(
  accessToken: string,
): Promise<AccessTokenVerification> {
  if (!accessToken || looksLikeBareNumericUid(accessToken)) {
    return { kind: "invalid" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VERIFY_TIMEOUT_MS);
  try {
    const authBase = cloudBaseAuthBase();
    let res = await getJson(`${authBase}/auth/v1/token/introspect`, accessToken, controller.signal);
    if (res.status === 404) {
      res = await getJson(`${authBase}/auth/v1/user/me`, accessToken, controller.signal);
    }
    if (res.status === 429 || res.status >= 500) return { kind: "unavailable" };
    if (!res.ok) return { kind: "invalid" };
    const uid = uidFromTokenIntrospection(await res.json());
    if (!uid) return { kind: "invalid" };
    return { kind: "ok", uid };
  } catch {
    return { kind: "unavailable" };
  } finally {
    clearTimeout(timer);
  }
}
