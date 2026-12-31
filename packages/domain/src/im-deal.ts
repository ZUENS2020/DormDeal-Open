import { createHmac } from "node:crypto";
import { deflateSync } from "node:zlib";

import type {
  ErrorCode,
  ImContextView,
  ImKind,
  ImRole,
  ImThreadCard,
  ImUserSigView,
} from "@dormdeal/contracts";
import { newId } from "@dormdeal/shared";

import type { ListingSnapshot, ListingStore } from "./listing.js";
import type { ProfileDirectory } from "./profiles.js";
import type { WantedSnapshot, WantedStore } from "./wanted.js";

export type ImContextRecord = {
  contextId: string;
  conversationKey: string;
  listingId: string | null;
  wantedId: string | null;
  buyerId: string;
  sellerId: string;
  status: "open" | "closed";
  buyerConfirmedAt: number | null;
  sellerConfirmedAt: number | null;
  dealId: string | null;
  createdAt: number;
  updatedAt: number;
};

export type ChatMessageRecord = {
  messageId: string;
  contextId: string;
  senderId: string;
  clientMessageId: string;
  kind: "text" | "image" | "file";
  body: string;
  mediaPath: string | null;
  mediaName: string | null;
  mediaBytes: number | null;
  mime: string | null;
  createdAt: number;
};

export type DealLockRecord = {
  dealId: string;
  listingId: string | null;
  wantedId: string | null;
  buyerId: string;
  sellerId: string;
  acceptedOfferId: string | null;
  agreedPrice: string;
  status: import("@dormdeal/contracts").DealLifecycleStatus;
  version: number;
};

export type ImDealStore = {
  get(contextId: string): Promise<ImContextRecord | null>;
  getByListingBuyer(listingId: string, buyerId: string): Promise<ImContextRecord | null>;
  getByWantedSeller(wantedId: string, sellerId: string): Promise<ImContextRecord | null>;
  insert(record: ImContextRecord): Promise<void>;
  /** Atomically write only one side's confirm timestamp (or clear it). */
  saveConfirmSide(input: {
    contextId: string;
    role: ImRole;
    confirmedAt: number | null;
    updatedAt: number;
  }): Promise<ImContextRecord | null>;
  /** Attach a deal id only when the context still has none. */
  attachDeal(input: {
    contextId: string;
    dealId: string;
    updatedAt: number;
  }): Promise<ImContextRecord | null>;
  /** Clear both confirms and deal id after unlock. */
  clearDealState(input: {
    contextId: string;
    expectedDealId: string;
    updatedAt: number;
  }): Promise<ImContextRecord | null>;
  touch(contextId: string, updatedAt: number): Promise<void>;
  listForActor(actorId: string, limit: number): Promise<ImContextRecord[]>;
  listMessages(
    contextId: string,
    limit: number,
    before?: { createdAt: number; messageId: string },
  ): Promise<ChatMessageRecord[]>;
  findMessageByClientId(
    senderId: string,
    clientMessageId: string,
  ): Promise<ChatMessageRecord | null>;
  insertMessage(record: ChatMessageRecord): Promise<void>;
  insertOutbox(input: {
    eventId: string;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    payload: Record<string, unknown>;
  }): Promise<void>;
  insertDeal(record: DealLockRecord): Promise<void>;
  getDeal(dealId: string): Promise<DealLockRecord | null>;
  saveDeal(record: DealLockRecord): Promise<boolean>;
  insertDealEvent(input: {
    id: string;
    dealId: string;
    actorId: string;
    eventType: string;
    fromStatus: string;
    toStatus: string;
  }): Promise<void>;
};

export type ImCredentials = {
  enabled?: boolean;
  sdkAppId?: string;
  secretKey?: string;
};

export type ImFailure = { ok: false; code: ErrorCode; details?: unknown };
export type ImOk<T> = { ok: true; data: T };
export type ImResult<T> = ImOk<T> | ImFailure;

function fail(code: ErrorCode, details?: unknown): ImFailure {
  return details === undefined ? { ok: false, code } : { ok: false, code, details };
}

function ok<T>(data: T): ImOk<T> {
  return { ok: true, data };
}

function conversationKey(input: { listingId?: string; wantedId?: string; peerId: string }): string {
  if (input.wantedId) return `wanted:${input.wantedId}:seller:${input.peerId}`;
  return `listing:${input.listingId}:buyer:${input.peerId}`;
}

function isParticipant(record: ImContextRecord, actorId: string): boolean {
  return actorId === record.buyerId || actorId === record.sellerId;
}

function roleOf(record: ImContextRecord, actorId: string): ImRole | null {
  if (actorId === record.buyerId) return "buyer";
  if (actorId === record.sellerId) return "seller";
  return null;
}

type ChatSubject = {
  kind: ImKind;
  listingId: string | null;
  wantedId: string | null;
  title: string;
  status: ImContextView["listingStatus"];
  price: string | null;
  coverPath: string | null;
};

function listingSubject(listing: ListingSnapshot | null): ChatSubject | null {
  if (!listing) return null;
  const cover =
    listing.media.slice().sort((a, b) => a.sortOrder - b.sortOrder)[0]?.objectPath ?? null;
  return {
    kind: "listing",
    listingId: listing.listingId,
    wantedId: null,
    title: listing.title || "闲置",
    status: listing.status,
    price: listing.price ?? null,
    coverPath: cover,
  };
}

function wantedSubject(wanted: WantedSnapshot | null): ChatSubject | null {
  if (!wanted) return null;
  const cover =
    wanted.media.slice().sort((a, b) => a.sortOrder - b.sortOrder)[0]?.objectPath ?? null;
  return {
    kind: "wanted",
    listingId: null,
    wantedId: wanted.wantedId,
    title: wanted.title || "求购",
    status: wanted.status,
    price: wanted.maxPrice ?? null,
    coverPath: cover,
  };
}

function confirmHint(input: {
  kind: ImKind;
  locked: boolean;
  iConfirmed: boolean;
  peerConfirmed: boolean;
}): string {
  if (input.locked) return "已锁定，线下当面完成钱货";
  if (input.iConfirmed && !input.peerConfirmed) return "已确认，等对方确认";
  if (!input.iConfirmed && input.peerConfirmed) return "对方已确认，确认后锁定";
  return input.kind === "wanted"
    ? "双方确认后这条求购会从广场锁定，线下当面交易"
    : "双方确认后锁定，线下当面交易";
}

type PeerPublic = {
  nickname: string | null;
  avatarPath: string | null;
  campusStatus: ImContextView["peerCampusStatus"];
  schoolName: string | null;
};

export function toContextView(
  record: ImContextRecord,
  subject: ChatSubject | null,
  actorId: string,
  peer: PeerPublic,
): ImContextView | null {
  const myRole = roleOf(record, actorId);
  if (!myRole) return null;
  const buyerConfirmed = Boolean(record.buyerConfirmedAt);
  const sellerConfirmed = Boolean(record.sellerConfirmedAt);
  const iConfirmed = myRole === "buyer" ? buyerConfirmed : sellerConfirmed;
  const peerConfirmed = myRole === "buyer" ? sellerConfirmed : buyerConfirmed;
  const kind = subject?.kind ?? (record.wantedId ? "wanted" : "listing");
  const listingStatus = subject?.status ?? "removed";
  const locked = listingStatus === "reserved" && Boolean(record.dealId);
  const canConfirm =
    !locked && listingStatus === "active" && !iConfirmed && record.status === "open";
  const canCancel = record.status === "open" && (iConfirmed || locked);
  return {
    contextId: record.contextId,
    kind,
    listingId: subject?.listingId ?? record.listingId,
    wantedId: subject?.wantedId ?? record.wantedId,
    listingTitle: subject?.title || (kind === "wanted" ? "求购" : "闲置"),
    listingStatus,
    listingPrice: subject?.price ?? null,
    coverPath: subject?.coverPath ?? null,
    peerNickname: peer.nickname,
    peerAvatarPath: peer.avatarPath,
    peerCampusStatus: peer.campusStatus,
    peerSchoolName: peer.schoolName,
    peerUserId: actorId === record.buyerId ? record.sellerId : record.buyerId,
    myRole,
    buyerConfirmed,
    sellerConfirmed,
    iConfirmed,
    peerConfirmed,
    locked,
    canConfirm,
    canCancel,
    confirmHint: confirmHint({ kind, locked, iConfirmed, peerConfirmed }),
    dealId: record.dealId,
  };
}

async function peerPublicOf(
  directory: ProfileDirectory | undefined,
  record: ImContextRecord,
  actorId: string,
): Promise<PeerPublic> {
  const peerId = actorId === record.buyerId ? record.sellerId : record.buyerId;
  const profile = await directory?.get(peerId);
  if (!profile || profile.accountStatus !== "active") {
    return { nickname: null, avatarPath: null, campusStatus: null, schoolName: null };
  }
  return {
    nickname: profile.nickname ?? null,
    avatarPath: profile.avatarPath ?? null,
    campusStatus: profile.campusStatus ?? null,
    // Only surface school once campus is verified; pilot default otherwise looks identical across peers.
    schoolName: profile.campusStatus === "verified" ? (profile.schoolName ?? null) : null,
  };
}

async function loadSubject(
  record: ImContextRecord,
  listings: ListingStore,
  wanted?: WantedStore,
): Promise<ChatSubject | null> {
  if (record.wantedId) return wantedSubject((await wanted?.get(record.wantedId)) ?? null);
  if (!record.listingId) return null;
  return listingSubject(await listings.get(record.listingId));
}

async function viewOf(
  record: ImContextRecord,
  listings: ListingStore,
  actorId: string,
  directory?: ProfileDirectory,
  wanted?: WantedStore,
): Promise<ImContextView | null> {
  const [subject, peer] = await Promise.all([
    loadSubject(record, listings, wanted),
    peerPublicOf(directory, record, actorId),
  ]);
  return toContextView(record, subject, actorId, peer);
}

type ChatInput = {
  actorId: string;
  directory?: ProfileDirectory;
  wanted?: WantedStore;
};

export function issueUserSig(userId: string, credentials?: ImCredentials): ImUserSigView {
  const sdkAppId = Number(credentials?.sdkAppId);
  const secretKey = credentials?.secretKey?.trim() ?? "";
  const expireSeconds = 60 * 60 * 24 * 7;
  if (
    !credentials?.enabled ||
    !Number.isInteger(sdkAppId) ||
    sdkAppId <= 0 ||
    secretKey.length < 8
  ) {
    return {
      imEnabled: false,
      userId,
      sdkAppId: null,
      userSig: null,
      expireAt: null,
    };
  }
  const now = Math.floor(Date.now() / 1000);
  const content = `TLS.identifier:${userId}\nTLS.sdkappid:${sdkAppId}\nTLS.time:${now}\nTLS.expire:${expireSeconds}\n`;
  const sig = createHmac("sha256", secretKey).update(content).digest("base64");
  const payload = JSON.stringify({
    "TLS.ver": "2.0",
    "TLS.identifier": userId,
    "TLS.sdkappid": sdkAppId,
    "TLS.time": now,
    "TLS.expire": expireSeconds,
    "TLS.sig": sig,
  });
  const compressed = deflateSync(Buffer.from(payload)).toString("base64");
  const userSig = compressed.replace(/\+/g, "*").replace(/\//g, "-").replace(/=/g, "_");
  return {
    imEnabled: true,
    userId,
    sdkAppId,
    userSig,
    expireAt: (now + expireSeconds) * 1000,
  };
}

export async function openContext(
  store: ImDealStore,
  listings: ListingStore,
  input: ChatInput & {
    listingId?: string;
    wantedId?: string;
    now: number;
  },
): Promise<ImResult<ImContextView>> {
  if (input.wantedId) {
    const wanted = await input.wanted?.get(input.wantedId);
    if (!wanted) return fail("RESOURCE_NOT_FOUND");
    if (wanted.buyerId === input.actorId) return fail("FORBIDDEN", { reason: "buyer_use_inbox" });
    const existing = await store.getByWantedSeller(input.wantedId, input.actorId);
    if (existing) {
      const view = await viewOf(existing, listings, input.actorId, input.directory, input.wanted);
      return view ? ok(view) : fail("FORBIDDEN");
    }
    if (wanted.status !== "active") {
      return fail("INVALID_STATE", { status: wanted.status });
    }
    const record: ImContextRecord = {
      contextId: newId("imc_"),
      conversationKey: conversationKey({ wantedId: input.wantedId, peerId: input.actorId }),
      listingId: null,
      wantedId: input.wantedId,
      buyerId: wanted.buyerId,
      sellerId: input.actorId,
      status: "open",
      buyerConfirmedAt: null,
      sellerConfirmedAt: null,
      dealId: null,
      createdAt: input.now,
      updatedAt: input.now,
    };
    await store.insert(record);
    const view = await viewOf(record, listings, input.actorId, input.directory, input.wanted);
    return view ? ok(view) : fail("INTERNAL");
  }
  if (!input.listingId) return fail("INVALID_INPUT");
  const listing = await listings.get(input.listingId);
  if (!listing) return fail("RESOURCE_NOT_FOUND");
  if (listing.sellerId === input.actorId) return fail("FORBIDDEN", { reason: "seller_use_inbox" });
  const existing = await store.getByListingBuyer(input.listingId, input.actorId);
  if (existing) {
    const view = await viewOf(existing, listings, input.actorId, input.directory, input.wanted);
    return view ? ok(view) : fail("FORBIDDEN");
  }
  if (listing.status !== "active") {
    return fail("INVALID_STATE", { status: listing.status });
  }
  const record: ImContextRecord = {
    contextId: newId("imc_"),
    conversationKey: conversationKey({ listingId: input.listingId, peerId: input.actorId }),
    listingId: input.listingId,
    wantedId: null,
    buyerId: input.actorId,
    sellerId: listing.sellerId,
    status: "open",
    buyerConfirmedAt: null,
    sellerConfirmedAt: null,
    dealId: null,
    createdAt: input.now,
    updatedAt: input.now,
  };
  await store.insert(record);
  const view = await viewOf(record, listings, input.actorId, input.directory, input.wanted);
  return view ? ok(view) : fail("INTERNAL");
}

export async function getContext(
  store: ImDealStore,
  listings: ListingStore,
  input: ChatInput & { contextId: string },
): Promise<ImResult<ImContextView>> {
  const record = await store.get(input.contextId);
  if (!record) return fail("RESOURCE_NOT_FOUND");
  if (!isParticipant(record, input.actorId)) return fail("FORBIDDEN");
  const view = await viewOf(record, listings, input.actorId, input.directory, input.wanted);
  return view ? ok(view) : fail("FORBIDDEN");
}

export async function listThreads(
  store: ImDealStore,
  listings: ListingStore,
  input: ChatInput & { limit: number },
): Promise<ImThreadCard[]> {
  const rows = await store.listForActor(input.actorId, input.limit);
  const items = (
    await Promise.all(
      rows.map(async (record) => {
        const [view, latest] = await Promise.all([
          viewOf(record, listings, input.actorId, input.directory, input.wanted),
          store.listMessages(record.contextId, 1),
        ]);
        if (!view) return null;
        const last = latest[latest.length - 1];
        const lastBody = last
          ? last.kind === "image"
            ? last.body.trim() || "[图片]"
            : last.kind === "file"
              ? last.body.trim() || `[文件] ${last.mediaName || "附件"}`
              : last.body
          : "";
        return {
          contextId: view.contextId,
          kind: view.kind,
          listingId: view.listingId,
          wantedId: view.wantedId,
          listingTitle: view.listingTitle,
          listingStatus: view.listingStatus,
          coverPath: view.coverPath,
          peerNickname: view.peerNickname,
          peerAvatarPath: view.peerAvatarPath,
          peerCampusStatus: view.peerCampusStatus,
          peerSchoolName: view.peerSchoolName,
          lastBody,
          lastAt: last?.createdAt ?? record.updatedAt,
          myRole: view.myRole,
          peerUserId: view.peerUserId,
          locked: view.locked,
        } satisfies ImThreadCard;
      }),
    )
  ).filter((item): item is ImThreadCard => item !== null);
  return items.sort((a, b) => b.lastAt - a.lastAt || b.contextId.localeCompare(a.contextId));
}

export async function listMessages(
  store: ImDealStore,
  listings: ListingStore,
  input: ChatInput & {
    contextId: string;
    limit: number;
    before?: string;
  },
): Promise<ImResult<{ context: ImContextView; items: ChatMessageRecord[] }>> {
  const record = await store.get(input.contextId);
  if (!record) return fail("RESOURCE_NOT_FOUND");
  if (!isParticipant(record, input.actorId)) return fail("FORBIDDEN");
  const view = await viewOf(record, listings, input.actorId, input.directory, input.wanted);
  if (!view) return fail("FORBIDDEN");
  let cursor: { createdAt: number; messageId: string } | undefined;
  if (input.before) {
    const page = await store.listMessages(input.contextId, 200);
    const found = page.find((row) => row.messageId === input.before);
    if (found) cursor = { createdAt: found.createdAt, messageId: found.messageId };
  }
  const items = await store.listMessages(input.contextId, input.limit, cursor);
  return ok({ context: view, items });
}

export async function sendMessage(
  store: ImDealStore,
  listings: ListingStore,
  input: ChatInput & {
    contextId: string;
    clientMessageId: string;
    kind?: "text" | "image" | "file";
    body?: string;
    mediaPath?: string;
    mediaName?: string;
    mediaBytes?: number;
    mime?: string;
    now: number;
  },
): Promise<
  ImResult<{ context: ImContextView; message: ChatMessageRecord; deduplicated: boolean }>
> {
  const kind = input.kind ?? "text";
  const body = (input.body ?? "").trim();
  if (kind === "text" && !body) return fail("INVALID_INPUT", { field: "body" });
  if (kind !== "text" && !input.mediaPath?.trim())
    return fail("INVALID_INPUT", { field: "mediaPath" });

  const existing = await store.findMessageByClientId(input.actorId, input.clientMessageId);
  if (existing) {
    if (existing.contextId !== input.contextId)
      return fail("CONFLICT", { reason: "client_message_id" });
    const record = await store.get(input.contextId);
    if (!record || !isParticipant(record, input.actorId)) return fail("FORBIDDEN");
    const view = await viewOf(record, listings, input.actorId, input.directory, input.wanted);
    if (!view) return fail("FORBIDDEN");
    return ok({ context: view, message: existing, deduplicated: true });
  }

  const record = await store.get(input.contextId);
  if (!record) return fail("RESOURCE_NOT_FOUND");
  if (!isParticipant(record, input.actorId)) return fail("FORBIDDEN");
  if (record.status !== "open") return fail("INVALID_STATE", { status: record.status });
  const subject = await loadSubject(record, listings, input.wanted);
  if (
    !subject ||
    subject.status === "removed" ||
    subject.status === "blocked" ||
    subject.status === "cancelled" ||
    subject.status === "fulfilled" ||
    subject.status === "expired" ||
    subject.status === "sold"
  ) {
    return fail("INVALID_STATE", { status: subject?.status });
  }

  const mediaPath = input.mediaPath?.trim() || null;
  if (mediaPath) {
    const prefix = `chat/${input.contextId}/`;
    if (!mediaPath.startsWith(prefix)) return fail("INVALID_INPUT", { field: "mediaPath" });
  }

  const message: ChatMessageRecord = {
    messageId: newId("msg_"),
    contextId: record.contextId,
    senderId: input.actorId,
    clientMessageId: input.clientMessageId,
    kind,
    body:
      kind === "text" ? body : body || (kind === "image" ? "" : input.mediaName?.trim() || "附件"),
    mediaPath,
    mediaName: input.mediaName?.trim() || null,
    mediaBytes: input.mediaBytes ?? null,
    mime: input.mime?.trim() || null,
    createdAt: input.now,
  };
  try {
    await store.insertMessage(message);
  } catch {
    const raced = await store.findMessageByClientId(input.actorId, input.clientMessageId);
    if (raced && raced.contextId === input.contextId) {
      const view = await viewOf(record, listings, input.actorId, input.directory, input.wanted);
      if (!view) return fail("FORBIDDEN");
      return ok({ context: view, message: raced, deduplicated: true });
    }
    throw new Error("chat_message_insert_failed");
  }
  await store.touch(record.contextId, input.now);
  record.updatedAt = input.now;
  const peerUserId = input.actorId === record.buyerId ? record.sellerId : record.buyerId;
  await store.insertOutbox({
    eventId: newId("evt_"),
    eventType: "chat.message.created",
    aggregateType: "im_context",
    aggregateId: record.contextId,
    payload: {
      messageId: message.messageId,
      contextId: message.contextId,
      senderId: message.senderId,
      peerUserId,
      kind: message.kind,
      body: message.body,
      mediaPath: message.mediaPath,
      mediaName: message.mediaName,
    },
  });
  const view = await viewOf(record, listings, input.actorId, input.directory, input.wanted);
  if (!view) return fail("FORBIDDEN");
  return ok({ context: view, message, deduplicated: false });
}

async function lockSubject(
  record: ImContextRecord,
  listings: ListingStore,
  wanted: WantedStore | undefined,
  now: number,
  actorId: string,
  requestId: string,
): Promise<ImResult<{ price: string }>> {
  if (record.wantedId) {
    if (!wanted) return fail("INTERNAL");
    const current = await wanted.get(record.wantedId);
    if (!current || current.status !== "active") {
      return fail("INVALID_STATE", { status: current?.status });
    }
    const reserved = {
      ...current,
      status: "reserved" as const,
      version: current.version + 1,
      updatedAt: now,
    };
    const saved = await wanted.save(reserved);
    if (!saved) return fail("CONFLICT", { expectedVersion: current.version });
    await wanted.insertOutbox({
      eventId: newId("evt_"),
      eventType: "deal.reserved",
      aggregateType: "wanted",
      aggregateId: current.wantedId,
      payload: {
        wantedId: current.wantedId,
        profileId: record.sellerId,
        buyerId: record.buyerId,
        sellerId: record.sellerId,
        requestId,
      },
    });
    return ok({ price: current.maxPrice ?? "0" });
  }
  if (!record.listingId) return fail("RESOURCE_NOT_FOUND");
  const current = await listings.get(record.listingId);
  if (!current || current.status !== "active") {
    return fail("INVALID_STATE", { status: current?.status });
  }
  const reserved = {
    ...current,
    status: "reserved" as const,
    version: current.version + 1,
    updatedAt: now,
  };
  const saved = await listings.save(reserved);
  if (!saved) return fail("CONFLICT", { expectedVersion: current.version });
  await listings.appendStatusHistory({
    id: newId("lsh_"),
    listingId: current.listingId,
    fromStatus: current.status,
    toStatus: "reserved",
    actorId,
    reason: "dual_confirm_lock",
    requestId,
  });
  await listings.insertOutbox({
    eventId: newId("evt_"),
    eventType: "deal.reserved",
    aggregateType: "listing",
    aggregateId: current.listingId,
    payload: {
      listingId: current.listingId,
      profileId: record.buyerId,
      buyerId: record.buyerId,
      sellerId: record.sellerId,
      requestId,
    },
  });
  return ok({ price: current.price ?? "0" });
}

async function unlockSubject(
  record: ImContextRecord,
  listings: ListingStore,
  wanted: WantedStore | undefined,
  now: number,
  actorId: string,
  requestId: string,
): Promise<ImResult<true>> {
  if (record.wantedId) {
    if (!wanted) return fail("INTERNAL");
    const current = await wanted.get(record.wantedId);
    if (!current || current.status !== "reserved") {
      return fail("INVALID_STATE", { status: current?.status });
    }
    const released = {
      ...current,
      status: "active" as const,
      version: current.version + 1,
      updatedAt: now,
    };
    const saved = await wanted.save(released);
    if (!saved) return fail("CONFLICT", { expectedVersion: current.version });
    await wanted.insertOutbox({
      eventId: newId("evt_"),
      eventType: "deal.cancelled",
      aggregateType: "deal",
      aggregateId: record.dealId ?? current.wantedId,
      payload: {
        wantedId: current.wantedId,
        buyerId: record.buyerId,
        sellerId: record.sellerId,
        requestId,
      },
    });
    return ok(true);
  }
  if (!record.listingId) return fail("RESOURCE_NOT_FOUND");
  const listing = await listings.get(record.listingId);
  if (!listing || listing.status !== "reserved") {
    return fail("INVALID_STATE", { status: listing?.status });
  }
  const released = {
    ...listing,
    status: "active" as const,
    version: listing.version + 1,
    updatedAt: now,
  };
  const saved = await listings.save(released);
  if (!saved) return fail("CONFLICT", { expectedVersion: listing.version });
  await listings.appendStatusHistory({
    id: newId("lsh_"),
    listingId: listing.listingId,
    fromStatus: listing.status,
    toStatus: "active",
    actorId,
    reason: "dual_confirm_unlock",
    requestId,
  });
  await listings.insertOutbox({
    eventId: newId("evt_"),
    eventType: "deal.cancelled",
    aggregateType: "deal",
    aggregateId: record.dealId ?? listing.listingId,
    payload: {
      listingId: listing.listingId,
      buyerId: record.buyerId,
      sellerId: record.sellerId,
      requestId,
    },
  });
  return ok(true);
}

async function subjectPrice(
  record: ImContextRecord,
  listings: ListingStore,
  wanted: WantedStore | undefined,
): Promise<string> {
  if (record.wantedId) {
    const current = await wanted?.get(record.wantedId);
    return current?.maxPrice ?? "0";
  }
  if (!record.listingId) return "0";
  const current = await listings.get(record.listingId);
  return current?.price ?? "0";
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Create an accepted deal and CAS-attach it. Does not reserve/unlock the subject. */
async function attachAcceptedDeal(
  store: ImDealStore,
  confirmed: ImContextRecord,
  input: {
    price: string;
    actorId: string;
    now: number;
  },
): Promise<ImResult<ImContextRecord>> {
  const dealId = newId("deal_");
  try {
    await store.insertDeal({
      dealId,
      listingId: confirmed.listingId,
      wantedId: confirmed.wantedId,
      buyerId: confirmed.buyerId,
      sellerId: confirmed.sellerId,
      acceptedOfferId: null,
      agreedPrice: input.price,
      status: "accepted",
      version: 1,
    });
  } catch (error) {
    return fail("INTERNAL", { reason: "deal_insert_failed", detail: String(error) });
  }
  const attached = await store.attachDeal({
    contextId: confirmed.contextId,
    dealId,
    updatedAt: input.now,
  });
  if (!attached) {
    await store.saveDeal({
      dealId,
      listingId: confirmed.listingId,
      wantedId: confirmed.wantedId,
      buyerId: confirmed.buyerId,
      sellerId: confirmed.sellerId,
      acceptedOfferId: null,
      agreedPrice: input.price,
      status: "cancelled",
      version: 2,
    });
    const winner = await store.get(confirmed.contextId);
    if (winner?.dealId) return ok(winner);
    return fail("CONFLICT");
  }
  try {
    await store.insertDealEvent({
      id: newId("dev_"),
      dealId,
      actorId: input.actorId,
      eventType: "reserved",
      fromStatus: "none",
      toStatus: "accepted",
    });
  } catch {
    // best-effort audit
  }
  return ok(attached);
}

/**
 * After both confirms: reserve if needed, then attach a Deal.
 * Handles concurrent losers and reserved-without-deal orphans without returning a bare CONFLICT.
 */
async function completeDualConfirmLock(
  store: ImDealStore,
  listings: ListingStore,
  confirmed: ImContextRecord,
  input: ChatInput & { now: number; requestId: string },
): Promise<ImResult<ImContextRecord>> {
  let subject = await loadSubject(confirmed, listings, input.wanted);
  if (!subject) return fail("RESOURCE_NOT_FOUND");

  if (confirmed.dealId && subject.status === "reserved") return ok(confirmed);

  let reservedByUs = false;
  let price = await subjectPrice(confirmed, listings, input.wanted);

  if (subject.status === "active") {
    const locked = await lockSubject(
      confirmed,
      listings,
      input.wanted,
      input.now,
      input.actorId,
      input.requestId,
    );
    if (locked.ok) {
      reservedByUs = true;
      price = locked.data.price;
    } else {
      // Peer likely reserved first — wait briefly for their attach, then heal if orphaned.
      for (let attempt = 0; attempt < 4; attempt += 1) {
        if (attempt > 0) await wait(20 * attempt);
        const raced = await store.get(confirmed.contextId);
        if (raced?.dealId) return ok(raced);
        subject = await loadSubject(confirmed, listings, input.wanted);
        if (subject?.status === "reserved") {
          price = await subjectPrice(confirmed, listings, input.wanted);
          break;
        }
        if (attempt === 3 && subject?.status === "active") {
          // Peer unlocked after a failed attach; take the lock ourselves.
          const retry = await lockSubject(
            confirmed,
            listings,
            input.wanted,
            input.now,
            input.actorId,
            input.requestId,
          );
          if (!retry.ok) return retry;
          reservedByUs = true;
          price = retry.data.price;
        }
      }
      subject = await loadSubject(confirmed, listings, input.wanted);
      if (!subject) return fail("RESOURCE_NOT_FOUND");
      if (subject.status !== "reserved" && !reservedByUs) {
        const raced = await store.get(confirmed.contextId);
        if (raced?.dealId) return ok(raced);
        return locked;
      }
    }
  } else if (subject.status === "reserved") {
    // Orphan reserved (crash after reserve, before attach) — attach Deal without unlocking.
    price = await subjectPrice(confirmed, listings, input.wanted);
  } else {
    return fail("INVALID_STATE", { status: subject.status });
  }

  const attached = await attachAcceptedDeal(store, confirmed, {
    price,
    actorId: input.actorId,
    now: input.now,
  });
  if (attached.ok) return attached;

  if (attached.code === "CONFLICT") {
    const winner = await store.get(confirmed.contextId);
    if (winner?.dealId) return ok(winner);
  }

  if (reservedByUs) {
    await unlockSubject(
      confirmed,
      listings,
      input.wanted,
      input.now,
      input.actorId,
      input.requestId,
    );
  }
  return attached;
}

export async function confirmLock(
  store: ImDealStore,
  listings: ListingStore,
  input: ChatInput & {
    contextId: string;
    now: number;
    requestId: string;
  },
): Promise<ImResult<ImContextView>> {
  const record = await store.get(input.contextId);
  if (!record) return fail("RESOURCE_NOT_FOUND");
  const myRole = roleOf(record, input.actorId);
  if (!myRole) return fail("FORBIDDEN");
  if (record.status !== "open") return fail("INVALID_STATE", { status: record.status });
  const subject = await loadSubject(record, listings, input.wanted);
  if (!subject) return fail("RESOURCE_NOT_FOUND");

  if (subject.status === "reserved" && record.dealId) {
    const view = await viewOf(record, listings, input.actorId, input.directory, input.wanted);
    return view ? ok(view) : fail("FORBIDDEN");
  }
  if (subject.status !== "active" && subject.status !== "reserved") {
    return fail("INVALID_STATE", { status: subject.status });
  }

  const already = myRole === "buyer" ? record.buyerConfirmedAt : record.sellerConfirmedAt;
  let confirmed = record;
  if (!already) {
    const saved = await store.saveConfirmSide({
      contextId: record.contextId,
      role: myRole,
      confirmedAt: input.now,
      updatedAt: input.now,
    });
    if (!saved) return fail("RESOURCE_NOT_FOUND");
    confirmed = saved;
  } else {
    confirmed = (await store.get(record.contextId)) ?? record;
  }

  if (!confirmed.buyerConfirmedAt || !confirmed.sellerConfirmedAt) {
    const view = await viewOf(confirmed, listings, input.actorId, input.directory, input.wanted);
    return view ? ok(view) : fail("FORBIDDEN");
  }
  if (confirmed.dealId) {
    const view = await viewOf(confirmed, listings, input.actorId, input.directory, input.wanted);
    return view ? ok(view) : fail("FORBIDDEN");
  }

  const completed = await completeDualConfirmLock(store, listings, confirmed, input);
  if (!completed.ok) return completed;
  const view = await viewOf(completed.data, listings, input.actorId, input.directory, input.wanted);
  return view ? ok(view) : fail("INTERNAL");
}

export async function cancelLock(
  store: ImDealStore,
  listings: ListingStore,
  input: ChatInput & {
    contextId: string;
    now: number;
    requestId: string;
  },
): Promise<ImResult<ImContextView>> {
  const record = await store.get(input.contextId);
  if (!record) return fail("RESOURCE_NOT_FOUND");
  const myRole = roleOf(record, input.actorId);
  if (!myRole) return fail("FORBIDDEN");
  if (record.status !== "open") return fail("INVALID_STATE", { status: record.status });
  const subject = await loadSubject(record, listings, input.wanted);
  if (!subject) return fail("RESOURCE_NOT_FOUND");
  const locked = subject.status === "reserved" && Boolean(record.dealId);

  if (!locked) {
    const cleared = await store.saveConfirmSide({
      contextId: record.contextId,
      role: myRole,
      confirmedAt: null,
      updatedAt: input.now,
    });
    if (!cleared) return fail("RESOURCE_NOT_FOUND");
    const view = await viewOf(cleared, listings, input.actorId, input.directory, input.wanted);
    return view ? ok(view) : fail("FORBIDDEN");
  }

  const deal = await store.getDeal(record.dealId as string);
  if (!deal || deal.status !== "accepted") {
    return fail("INVALID_STATE", { dealStatus: deal?.status });
  }
  const cancelled = { ...deal, status: "cancelled" as const, version: deal.version + 1 };
  const dealSaved = await store.saveDeal(cancelled);
  if (!dealSaved) return fail("CONFLICT");

  const released = await unlockSubject(
    record,
    listings,
    input.wanted,
    input.now,
    input.actorId,
    input.requestId,
  );
  if (!released.ok) {
    const restored = await store.saveDeal({
      ...deal,
      status: "accepted",
      version: cancelled.version + 1,
    });
    if (!restored) return fail("CONFLICT", { reason: "unlock_failed_deal_restore_failed" });
    return released;
  }

  const cleared = await store.clearDealState({
    contextId: record.contextId,
    expectedDealId: deal.dealId,
    updatedAt: input.now,
  });
  try {
    await store.insertDealEvent({
      id: newId("dev_"),
      dealId: deal.dealId,
      actorId: input.actorId,
      eventType: "cancelled",
      fromStatus: deal.status,
      toStatus: "cancelled",
    });
  } catch {
    // best-effort
  }
  const finalRecord = cleared ?? {
    ...record,
    buyerConfirmedAt: null,
    sellerConfirmedAt: null,
    dealId: null,
    updatedAt: input.now,
  };
  const view = await viewOf(finalRecord, listings, input.actorId, input.directory, input.wanted);
  return view ? ok(view) : fail("INTERNAL");
}

export class MemoryImDealStore implements ImDealStore {
  readonly contexts = new Map<string, ImContextRecord>();
  readonly messages = new Map<string, ChatMessageRecord[]>();
  readonly deals = new Map<string, DealLockRecord>();
  readonly events: Array<{ dealId: string; eventType: string }> = [];
  readonly outbox: Array<{
    eventId: string;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    payload: Record<string, unknown>;
  }> = [];
  private readonly byClientId = new Map<string, ChatMessageRecord>();

  async get(contextId: string): Promise<ImContextRecord | null> {
    const row = this.contexts.get(contextId);
    return row ? { ...row } : null;
  }

  async getByListingBuyer(listingId: string, buyerId: string): Promise<ImContextRecord | null> {
    for (const row of this.contexts.values()) {
      if (row.listingId === listingId && row.buyerId === buyerId) return { ...row };
    }
    return null;
  }

  async getByWantedSeller(wantedId: string, sellerId: string): Promise<ImContextRecord | null> {
    for (const row of this.contexts.values()) {
      if (row.wantedId === wantedId && row.sellerId === sellerId) return { ...row };
    }
    return null;
  }

  async insert(record: ImContextRecord): Promise<void> {
    this.contexts.set(record.contextId, { ...record });
    this.messages.set(record.contextId, []);
  }

  async saveConfirmSide(input: {
    contextId: string;
    role: ImRole;
    confirmedAt: number | null;
    updatedAt: number;
  }): Promise<ImContextRecord | null> {
    const current = this.contexts.get(input.contextId);
    if (!current) return null;
    const next: ImContextRecord = {
      ...current,
      updatedAt: input.updatedAt,
      buyerConfirmedAt: input.role === "buyer" ? input.confirmedAt : current.buyerConfirmedAt,
      sellerConfirmedAt: input.role === "seller" ? input.confirmedAt : current.sellerConfirmedAt,
    };
    this.contexts.set(input.contextId, next);
    return { ...next };
  }

  async attachDeal(input: {
    contextId: string;
    dealId: string;
    updatedAt: number;
  }): Promise<ImContextRecord | null> {
    const current = this.contexts.get(input.contextId);
    if (!current || current.dealId) return null;
    const next: ImContextRecord = {
      ...current,
      dealId: input.dealId,
      updatedAt: input.updatedAt,
    };
    this.contexts.set(input.contextId, next);
    return { ...next };
  }

  async clearDealState(input: {
    contextId: string;
    expectedDealId: string;
    updatedAt: number;
  }): Promise<ImContextRecord | null> {
    const current = this.contexts.get(input.contextId);
    if (!current || current.dealId !== input.expectedDealId) return null;
    const next: ImContextRecord = {
      ...current,
      buyerConfirmedAt: null,
      sellerConfirmedAt: null,
      dealId: null,
      updatedAt: input.updatedAt,
    };
    this.contexts.set(input.contextId, next);
    return { ...next };
  }

  async touch(contextId: string, updatedAt: number): Promise<void> {
    const current = this.contexts.get(contextId);
    if (!current) return;
    this.contexts.set(contextId, { ...current, updatedAt });
  }

  async listForActor(actorId: string, limit: number): Promise<ImContextRecord[]> {
    return [...this.contexts.values()]
      .filter((row) => row.buyerId === actorId || row.sellerId === actorId)
      .sort((a, b) => b.updatedAt - a.updatedAt || b.contextId.localeCompare(a.contextId))
      .slice(0, limit)
      .map((row) => ({ ...row }));
  }

  async listMessages(
    contextId: string,
    limit: number,
    before?: { createdAt: number; messageId: string },
  ): Promise<ChatMessageRecord[]> {
    const rows = [...(this.messages.get(contextId) ?? [])].sort(
      (a, b) => a.createdAt - b.createdAt || a.messageId.localeCompare(b.messageId),
    );
    const filtered = before
      ? rows.filter(
          (row) =>
            row.createdAt < before.createdAt ||
            (row.createdAt === before.createdAt && row.messageId < before.messageId),
        )
      : rows;
    return filtered.slice(-limit).map((row) => ({ ...row }));
  }

  async findMessageByClientId(
    senderId: string,
    clientMessageId: string,
  ): Promise<ChatMessageRecord | null> {
    const row = this.byClientId.get(`${senderId}:${clientMessageId}`);
    return row ? { ...row } : null;
  }

  async insertMessage(record: ChatMessageRecord): Promise<void> {
    const key = `${record.senderId}:${record.clientMessageId}`;
    if (this.byClientId.has(key)) throw new Error("duplicate_client_message_id");
    const current = this.messages.get(record.contextId) ?? [];
    const copy = { ...record };
    current.push(copy);
    this.messages.set(record.contextId, current);
    this.byClientId.set(key, copy);
  }

  async insertOutbox(input: {
    eventId: string;
    eventType: string;
    aggregateType: string;
    aggregateId: string;
    payload: Record<string, unknown>;
  }): Promise<void> {
    this.outbox.push({ ...input, payload: { ...input.payload } });
  }

  async insertDeal(record: DealLockRecord): Promise<void> {
    this.deals.set(record.dealId, { ...record });
  }

  async getDeal(dealId: string): Promise<DealLockRecord | null> {
    const row = this.deals.get(dealId);
    return row ? { ...row } : null;
  }

  async saveDeal(record: DealLockRecord): Promise<boolean> {
    const current = this.deals.get(record.dealId);
    if (!current || current.version !== record.version - 1) return false;
    this.deals.set(record.dealId, { ...record });
    return true;
  }

  async insertDealEvent(input: {
    id: string;
    dealId: string;
    actorId: string;
    eventType: string;
    fromStatus: string;
    toStatus: string;
  }): Promise<void> {
    this.events.push({ dealId: input.dealId, eventType: input.eventType });
  }
}
