import { randomBytes } from "node:crypto";

import type { CampusIdsIntent, ErrorCode } from "@dormdeal/contracts";
import { hmacSha256Hex, newId, safeEqual } from "@dormdeal/shared";

export const PILOT_IDS_PROVIDER_ID = "cip_xidian_ids";
export const IDS_STATE_TTL_MS = 10 * 60 * 1000;
export const IDS_BIND_TTL_MS = 4 * 365 * 24 * 60 * 60 * 1000;
export const OPEN_DEAL_STATUSES = ["accepted", "payment_held", "meeting", "disputed"] as const;

export type CampusIdentityType = "student" | "staff" | "unknown";

export type CasAssertion = {
  campusUserId: string;
  legalName: string;
  identityType: CampusIdentityType;
};

export type CasAdapter = {
  validateTicket: (ticket: string, service: string) => Promise<CasAssertion | { error: "invalid" | "missing_name" }>;
};

export type CampusIdentityRecord = {
  id: string;
  profileId: string;
  providerId: string;
  schoolId: string;
  status: "approved" | "revoked";
  identityType: CampusIdentityType;
  externalIdHmac: string;
  legalNameCiphertext: string;
  boundAt: number;
  unboundAt: number | null;
  expiresAt: number;
};

export type UnbindEffects = {
  listingIds: string[];
  wantedIds: string[];
  expiredOfferIds: string[];
};

export type CampusIdsStore = {
  putState: (nonce: string, profileId: string, intent: CampusIdsIntent, expiresAt: number) => Promise<void>;
  consumeState: (nonce: string, now: number) => Promise<{ profileId: string; intent: CampusIdsIntent } | null>;
  consumeTicket: (ticketHmac: string, now: number) => Promise<boolean>;
  findApprovedByProfile: (profileId: string) => Promise<CampusIdentityRecord | null>;
  findApprovedByHmac: (providerId: string, hmac: string) => Promise<CampusIdentityRecord | null>;
  insertApproved: (record: CampusIdentityRecord) => Promise<void>;
  revokeApproved: (profileId: string, now: number) => Promise<CampusIdentityRecord | null>;
  applyUnbindEffects: (profileId: string, now: number) => Promise<UnbindEffects>;
};

export type ListingTakedownSnapshot = {
  id: string;
  ownerId: string;
  status: string;
};

export type OfferTakedownSnapshot = {
  id: string;
  listingId: string;
  status: string;
};

export const MOCK_CAS_ASSERTIONS: Record<string, CasAssertion> = {
  mock_student: {
    campusUserId: "mock-campus-001",
    legalName: "测学生",
    identityType: "student",
  },
  mock_student_relogin: {
    campusUserId: "mock-campus-001",
    legalName: "测学生",
    identityType: "student",
  },
  mock_staff: {
    campusUserId: "mock-campus-002",
    legalName: "测教工",
    identityType: "staff",
  },
  mock_nameless: {
    campusUserId: "mock-campus-003",
    legalName: "",
    identityType: "student",
  },
  mock_other: {
    campusUserId: "mock-campus-004",
    legalName: "另一人",
    identityType: "student",
  },
};

type IdsStatePayload = {
  v: 1;
  intent: CampusIdsIntent;
  profileId: string;
  nonce: string;
  exp: number;
};

export type CampusIdsFail = { ok: false; code: ErrorCode; details?: Record<string, unknown> };
export type CampusIdsStartOk = { ok: true; url: string; expiresAt: string };
export type CampusIdsCallbackOk = {
  ok: true;
  intent: CampusIdsIntent;
  profileId: string;
  identityType: CampusIdentityType;
  effects?: UnbindEffects;
};

export function campusUserHmac(secret: string, schoolId: string, campusUserId: string): string {
  return hmacSha256Hex(secret, `campus:${schoolId}:${campusUserId.trim()}`);
}

export function ticketHmac(secret: string, ticket: string): string {
  return hmacSha256Hex(secret, `ticket:${ticket}`);
}

export function signIdsState(payload: IdsStatePayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${hmacSha256Hex(secret, body)}`;
}

export function verifyIdsState(token: string, secret: string, now: number): IdsStatePayload | null {
  const dot = token.lastIndexOf(".");
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!safeEqual(hmacSha256Hex(secret, body), sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as IdsStatePayload;
    if (parsed.v !== 1) return null;
    if (parsed.intent !== "bind" && parsed.intent !== "unbind") return null;
    if (!parsed.profileId || !parsed.nonce) return null;
    if (!Number.isFinite(parsed.exp) || parsed.exp <= now) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function planUnbindTakedown(input: {
  listings: ListingTakedownSnapshot[];
  wanted: ListingTakedownSnapshot[];
  offers: OfferTakedownSnapshot[];
  openDealListingIds: Iterable<string>;
}): UnbindEffects {
  const open = new Set(input.openDealListingIds);
  const listingIds = input.listings
    .filter((row) => row.status === "active" && !open.has(row.id))
    .map((row) => row.id);
  const wantedIds = input.wanted.filter((row) => row.status === "active").map((row) => row.id);
  const taken = new Set(listingIds);
  const expiredOfferIds = input.offers
    .filter((row) => taken.has(row.listingId) && (row.status === "proposed" || row.status === "countered"))
    .map((row) => row.id);
  return { listingIds, wantedIds, expiredOfferIds };
}

export function createMockCasAdapter(): CasAdapter {
  return {
    async validateTicket(ticket: string) {
      const assertion =
        MOCK_CAS_ASSERTIONS[ticket] ??
        (ticket.startsWith("mock_staff")
          ? MOCK_CAS_ASSERTIONS.mock_staff
          : ticket.startsWith("mock_student")
            ? MOCK_CAS_ASSERTIONS.mock_student
            : undefined);
      if (!assertion) return { error: "invalid" };
      if (!assertion.legalName.trim()) return { error: "missing_name" };
      return assertion;
    },
  };
}

export class MemoryCampusIdsStore implements CampusIdsStore {
  readonly records: CampusIdentityRecord[] = [];
  readonly listings: ListingTakedownSnapshot[] = [];
  readonly wanted: ListingTakedownSnapshot[] = [];
  readonly offers: OfferTakedownSnapshot[] = [];
  readonly openDealListingIds = new Set<string>();
  private readonly states = new Map<string, { profileId: string; intent: CampusIdsIntent; expiresAt: number; consumed?: boolean }>();
  private readonly tickets = new Set<string>();

  async putState(nonce: string, profileId: string, intent: CampusIdsIntent, expiresAt: number): Promise<void> {
    this.states.set(nonce, { profileId, intent, expiresAt });
  }

  async consumeState(nonce: string, now: number): Promise<{ profileId: string; intent: CampusIdsIntent } | null> {
    const row = this.states.get(nonce);
    if (!row || row.consumed || row.expiresAt <= now) return null;
    row.consumed = true;
    return { profileId: row.profileId, intent: row.intent };
  }

  async consumeTicket(hmac: string): Promise<boolean> {
    if (this.tickets.has(hmac)) return false;
    this.tickets.add(hmac);
    return true;
  }

  async findApprovedByProfile(profileId: string): Promise<CampusIdentityRecord | null> {
    return this.records.find((row) => row.profileId === profileId && row.status === "approved") ?? null;
  }

  async findApprovedByHmac(providerId: string, hmac: string): Promise<CampusIdentityRecord | null> {
    return (
      this.records.find(
        (row) => row.providerId === providerId && row.externalIdHmac === hmac && row.status === "approved",
      ) ?? null
    );
  }

  async insertApproved(record: CampusIdentityRecord): Promise<void> {
    this.records.push(record);
  }

  async revokeApproved(profileId: string, now: number): Promise<CampusIdentityRecord | null> {
    const row = await this.findApprovedByProfile(profileId);
    if (!row) return null;
    row.status = "revoked";
    row.unboundAt = now;
    return row;
  }

  async applyUnbindEffects(profileId: string): Promise<UnbindEffects> {
    const plan = planUnbindTakedown({
      listings: this.listings.filter((row) => row.ownerId === profileId),
      wanted: this.wanted.filter((row) => row.ownerId === profileId),
      offers: this.offers,
      openDealListingIds: this.openDealListingIds,
    });
    for (const id of plan.listingIds) {
      const row = this.listings.find((item) => item.id === id);
      if (row) row.status = "removed";
    }
    for (const id of plan.wantedIds) {
      const row = this.wanted.find((item) => item.id === id);
      if (row) row.status = "cancelled";
    }
    for (const id of plan.expiredOfferIds) {
      const row = this.offers.find((item) => item.id === id);
      if (row) row.status = "expired";
    }
    return plan;
  }
}

function fail(code: ErrorCode, details?: Record<string, unknown>): CampusIdsFail {
  return details ? { ok: false, code, details } : { ok: false, code };
}

function randomNonce(): string {
  return randomBytes(16).toString("hex");
}

export async function startCampusIds(
  input: {
    intent: CampusIdsIntent;
    profileId: string;
    campusStatus: string;
    h5PublicUrl: string;
    stateSecret: string;
    now: number;
    store: CampusIdsStore;
    nonce?: string;
  },
): Promise<CampusIdsStartOk | CampusIdsFail> {
  if (input.stateSecret.length < 32) return fail("INTERNAL");
  if (input.intent === "bind" && input.campusStatus === "verified") {
    return fail("INVALID_STATE", { reason: "already_bound" });
  }
  if (input.intent === "unbind" && input.campusStatus !== "verified") {
    return fail("INVALID_STATE", { reason: "not_bound" });
  }
  const nonce = input.nonce ?? randomNonce();
  const exp = input.now + IDS_STATE_TTL_MS;
  await input.store.putState(nonce, input.profileId, input.intent, exp);
  const token = signIdsState(
    { v: 1, intent: input.intent, profileId: input.profileId, nonce, exp },
    input.stateSecret,
  );
  const base = input.h5PublicUrl.replace(/\/+$/, "");
  return {
    ok: true,
    url: `${base}?state=${encodeURIComponent(token)}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export async function completeCampusIdsCallback(input: {
  state: string;
  ticket?: string;
  service: string;
  schoolId: string;
  providerId?: string;
  campusIdSecret: string;
  stateSecret: string;
  now: number;
  store: CampusIdsStore;
  cas: CasAdapter;
  encryptLegalName: (name: string) => string;
}): Promise<CampusIdsCallbackOk | CampusIdsFail> {
  if (input.campusIdSecret.length < 32 || input.stateSecret.length < 32) return fail("INTERNAL");
  const payload = verifyIdsState(input.state, input.stateSecret, input.now);
  if (!payload) return fail("INVALID_INPUT", { reason: "state" });
  const consumed = await input.store.consumeState(payload.nonce, input.now);
  if (!consumed || consumed.profileId !== payload.profileId || consumed.intent !== payload.intent) {
    return fail("INVALID_STATE", { reason: "state_replay" });
  }
  if (!input.ticket) return fail("INVALID_INPUT", { reason: "cancelled" });

  const used = await input.store.consumeTicket(ticketHmac(input.stateSecret, input.ticket), input.now);
  if (!used) return fail("INVALID_STATE", { reason: "ticket_replay" });

  const assertion = await input.cas.validateTicket(input.ticket, input.service);
  if ("error" in assertion) {
    return assertion.error === "missing_name"
      ? fail("INVALID_STATE", { reason: "missing_name" })
      : fail("INVALID_STATE", { reason: "ticket" });
  }

  const providerId = input.providerId ?? PILOT_IDS_PROVIDER_ID;
  const hmac = campusUserHmac(input.campusIdSecret, input.schoolId, assertion.campusUserId);

  if (payload.intent === "bind") {
    const taken = await input.store.findApprovedByHmac(providerId, hmac);
    if (taken && taken.profileId !== payload.profileId) {
      return fail("CAMPUS_IDENTITY_TAKEN");
    }
    const existing = await input.store.findApprovedByProfile(payload.profileId);
    if (existing) {
      if (existing.externalIdHmac === hmac) {
        return { ok: true, intent: "bind", profileId: payload.profileId, identityType: existing.identityType };
      }
      return fail("CONFLICT", { reason: "profile_bound" });
    }
    await input.store.insertApproved({
      id: newId("cvr_"),
      profileId: payload.profileId,
      providerId,
      schoolId: input.schoolId,
      status: "approved",
      identityType: assertion.identityType,
      externalIdHmac: hmac,
      legalNameCiphertext: input.encryptLegalName(assertion.legalName.trim()),
      boundAt: input.now,
      unboundAt: null,
      expiresAt: input.now + IDS_BIND_TTL_MS,
    });
    return { ok: true, intent: "bind", profileId: payload.profileId, identityType: assertion.identityType };
  }

  const current = await input.store.findApprovedByProfile(payload.profileId);
  if (!current) return fail("INVALID_STATE", { reason: "not_bound" });
  if (current.externalIdHmac !== hmac) return fail("CAMPUS_UNBIND_MISMATCH");
  await input.store.revokeApproved(payload.profileId, input.now);
  const effects = await input.store.applyUnbindEffects(payload.profileId, input.now);
  return {
    ok: true,
    intent: "unbind",
    profileId: payload.profileId,
    identityType: current.identityType,
    effects,
  };
}

export function xmlLocalText(xml: string, localName: string): string | null {
  const pattern = new RegExp(
    `<(?:[A-Za-z0-9_-]+:)?${localName}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[A-Za-z0-9_-]+:)?${localName}>`,
    "i",
  );
  const match = pattern.exec(xml);
  if (!match?.[1]) return null;
  return match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
}

export function createHttpCasAdapter(input: {
  validateUrl: string;
  nameAttr?: string;
  identityAttr?: string;
}): CasAdapter {
  return {
    async validateTicket(ticket, service) {
      const join = input.validateUrl.includes("?") ? "&" : "?";
      const url = `${input.validateUrl}${join}service=${encodeURIComponent(service)}&ticket=${encodeURIComponent(ticket)}`;
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      const xml = await response.text();
      return assertionFromCasXml(xml, input.nameAttr || undefined, input.identityAttr || undefined);
    },
  };
}

export function assertionFromCasXml(
  xml: string,
  nameAttr: string | undefined,
  identityAttr: string | undefined,
): CasAssertion | { error: "invalid" | "missing_name" } {
  if (/cas:authenticationFailure/i.test(xml)) return { error: "invalid" };
  const campusUserId = xmlLocalText(xml, "user");
  if (!campusUserId) return { error: "invalid" };
  const legalName = nameAttr ? xmlLocalText(xml, nameAttr) ?? "" : "";
  if (!legalName.trim()) return { error: "missing_name" };
  let identityType: CampusIdentityType = "unknown";
  if (identityAttr) {
    const raw = (xmlLocalText(xml, identityAttr) ?? "").toLowerCase();
    if (raw.includes("staff") || raw.includes("faculty") || raw.includes("教")) identityType = "staff";
    else if (raw.includes("stu") || raw.includes("学")) identityType = "student";
  }
  return { campusUserId, legalName: legalName.trim(), identityType };
}
