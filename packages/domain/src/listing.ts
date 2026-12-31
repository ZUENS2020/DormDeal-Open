import type {
  ErrorCode,
  ListingDraftView,
  ListingFeedback,
  ListingPublicView,
  OwnerListingCard,
} from "@dormdeal/contracts";
import { LISTING_CONDITIONS, coerceMoneyText } from "@dormdeal/contracts";
import { newId } from "@dormdeal/shared";

import {
  DRAFT_TTL_MS,
  MAX_LISTING_MEDIA,
  MAX_UPLOAD_BYTES,
  PILOT_SCHOOL_ID,
  UPLOAD_SESSION_TTL_MS,
  campusByCode,
  campusCodeById,
  categoryById,
} from "./catalog.js";

export type ListingStatus =
  | "draft"
  | "ai_processing"
  | "needs_edit"
  | "awaiting_confirmation"
  | "moderation_pending"
  | "active"
  | "reserved"
  | "sold"
  | "removed"
  | "expired"
  | "blocked";

export type ListingMediaRecord = {
  mediaId: string;
  listingId: string;
  bucketId: string;
  objectPath: string;
  kind: "image";
  sortOrder: number;
  moderationStatus: "pending" | "passed" | "rejected";
  sha256: string | null;
};

export type UploadSessionRecord = {
  sessionId: string;
  listingId: string;
  profileId: string;
  mediaId: string;
  mime: "image/jpeg" | "image/png" | "image/webp";
  maxBytes: number;
  objectPath: string;
  status: "pending" | "completed" | "expired" | "abandoned";
  expiresAt: number;
};

export type ListingRecord = {
  listingId: string;
  sellerId: string;
  schoolId: string;
  campusId: string | null;
  meetupSpotId: string | null;
  meetupNote: string;
  categoryId: string | null;
  title: string;
  description: string;
  price: string | null;
  condition: (typeof LISTING_CONDITIONS)[number] | null;
  status: ListingStatus;
  version: number;
  publishedAt: number | null;
  deletedAt: number | null;
  createdAt: number;
  updatedAt: number;
  feedback: ListingFeedback;
  feedbackMessage: string | null;
};

export type ListingSnapshot = ListingRecord & { media: ListingMediaRecord[] };

export type OutboxInsert = {
  eventId: string;
  eventType: string;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
};

export type ListingSearchFilter = {
  schoolId: string;
  campusId?: string | null;
  categoryId?: string | null;
  limit: number;
};

export type ListingMineCounts = { selling: number; drafts: number; ended: number };

export type ListingStore = {
  create(record: ListingRecord): Promise<void>;
  get(listingId: string): Promise<ListingSnapshot | null>;
  getMany?(listingIds: string[]): Promise<ListingSnapshot[]>;
  save(record: ListingRecord): Promise<boolean>;
  listActiveForSearch(filter: ListingSearchFilter): Promise<ListingSnapshot[]>;
  countBySeller(sellerId: string): Promise<ListingMineCounts>;
  listBySeller(
    sellerId: string,
    limit: number,
    statuses?: readonly ListingStatus[],
  ): Promise<ListingSnapshot[]>;
  listExpiredDrafts(now: number, ttlMs: number): Promise<ListingRecord[]>;
  listMedia(listingId: string): Promise<ListingMediaRecord[]>;
  replaceMedia(listingId: string, media: ListingMediaRecord[]): Promise<void>;
  upsertMedia(media: ListingMediaRecord): Promise<void>;
  putSession(session: UploadSessionRecord): Promise<void>;
  getSession(sessionId: string): Promise<UploadSessionRecord | null>;
  saveSession(session: UploadSessionRecord): Promise<void>;
  listExpiredSessions(now: number): Promise<UploadSessionRecord[]>;
  appendStatusHistory(input: {
    id: string;
    listingId: string;
    fromStatus: ListingStatus | null;
    toStatus: ListingStatus;
    actorId: string;
    reason?: string;
    requestId?: string;
  }): Promise<void>;
  insertOutbox(event: OutboxInsert): Promise<void>;
  insertModerationResult(input: {
    id: string;
    listingId: string;
    provider: string;
    result: string;
    labels: string[];
    severity?: string | null;
    confidence?: number | null;
    message?: string | null;
    providerRequestId?: string | null;
    decisionJson?: Record<string, unknown> | null;
    modelOutput?: string | null;
  }): Promise<void>;
};

export type StorageAdapter = {
  exists(objectPath: string): Promise<boolean>;
  put(objectPath: string): Promise<void>;
  copy(fromPath: string, toPath: string): Promise<void>;
  tempUrl?(objectPath: string): Promise<string | null>;
};

export class MemoryStorageAdapter implements StorageAdapter {
  private readonly objects = new Set<string>();

  async exists(objectPath: string): Promise<boolean> {
    return this.objects.has(objectPath);
  }

  async put(objectPath: string): Promise<void> {
    this.objects.add(objectPath);
  }

  async copy(fromPath: string, toPath: string): Promise<void> {
    if (!this.objects.has(fromPath)) throw new Error("object_missing");
    this.objects.add(toPath);
  }
}

export class MemoryListingStore implements ListingStore {
  readonly listings = new Map<string, ListingRecord>();
  readonly media = new Map<string, ListingMediaRecord[]>();
  readonly sessions = new Map<string, UploadSessionRecord>();
  readonly outbox: OutboxInsert[] = [];
  readonly history: Array<{ listingId: string; toStatus: ListingStatus }> = [];
  readonly moderation: Array<{
    listingId: string;
    result: string;
    provider?: string;
    labels?: string[];
    severity?: string | null;
    confidence?: number | null;
    message?: string | null;
    providerRequestId?: string | null;
    decisionJson?: Record<string, unknown> | null;
    modelOutput?: string | null;
  }> = [];

  async create(record: ListingRecord): Promise<void> {
    this.listings.set(record.listingId, { ...record });
    this.media.set(record.listingId, []);
  }

  async get(listingId: string): Promise<ListingSnapshot | null> {
    const record = this.listings.get(listingId);
    if (!record || record.deletedAt) return null;
    return { ...record, media: [...(this.media.get(listingId) ?? [])] };
  }

  async getMany(listingIds: string[]): Promise<ListingSnapshot[]> {
    const snapshots = await Promise.all(listingIds.map((listingId) => this.get(listingId)));
    return snapshots.filter((row): row is ListingSnapshot => Boolean(row));
  }

  async save(record: ListingRecord): Promise<boolean> {
    const current = this.listings.get(record.listingId);
    if (!current || current.version !== record.version - 1) return false;
    this.listings.set(record.listingId, { ...record });
    return true;
  }

  async listActiveForSearch(filter: ListingSearchFilter): Promise<ListingSnapshot[]> {
    return [...this.listings.values()]
      .filter((row) => {
        if (row.status !== "active" || row.deletedAt) return false;
        if (row.schoolId !== filter.schoolId) return false;
        if (filter.campusId && row.campusId !== filter.campusId) return false;
        if (filter.categoryId && row.categoryId !== filter.categoryId) return false;
        return true;
      })
      .sort(
        (a, b) =>
          (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || b.listingId.localeCompare(a.listingId),
      )
      .slice(0, filter.limit)
      .map((row) => ({ ...row, media: [...(this.media.get(row.listingId) ?? [])] }));
  }

  async countBySeller(sellerId: string): Promise<ListingMineCounts> {
    const counts: ListingMineCounts = { selling: 0, drafts: 0, ended: 0 };
    for (const row of this.listings.values()) {
      if (row.sellerId !== sellerId || row.deletedAt) continue;
      counts[mineBucketForListing(row.status)] += 1;
    }
    return counts;
  }

  async listBySeller(
    sellerId: string,
    limit: number,
    statuses?: readonly ListingStatus[],
  ): Promise<ListingSnapshot[]> {
    return [...this.listings.values()]
      .filter(
        (row) =>
          row.sellerId === sellerId &&
          !row.deletedAt &&
          (!statuses || statuses.includes(row.status)),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt || b.listingId.localeCompare(a.listingId))
      .slice(0, limit)
      .map((row) => ({ ...row, media: [...(this.media.get(row.listingId) ?? [])] }));
  }

  async listExpiredDrafts(now: number, ttlMs: number): Promise<ListingRecord[]> {
    return [...this.listings.values()].filter(
      (row) => row.status === "draft" && !row.deletedAt && now - row.updatedAt > ttlMs,
    );
  }

  async listMedia(listingId: string): Promise<ListingMediaRecord[]> {
    return [...(this.media.get(listingId) ?? [])];
  }

  async replaceMedia(listingId: string, media: ListingMediaRecord[]): Promise<void> {
    this.media.set(
      listingId,
      media.map((item) => ({ ...item })),
    );
  }

  async upsertMedia(item: ListingMediaRecord): Promise<void> {
    const current = this.media.get(item.listingId) ?? [];
    const next = current.filter((row) => row.mediaId !== item.mediaId);
    next.push({ ...item });
    next.sort((a, b) => a.sortOrder - b.sortOrder);
    this.media.set(item.listingId, next);
  }

  async putSession(session: UploadSessionRecord): Promise<void> {
    this.sessions.set(session.sessionId, { ...session });
  }

  async getSession(sessionId: string): Promise<UploadSessionRecord | null> {
    const row = this.sessions.get(sessionId);
    return row ? { ...row } : null;
  }

  async saveSession(session: UploadSessionRecord): Promise<void> {
    this.sessions.set(session.sessionId, { ...session });
  }

  async listExpiredSessions(now: number): Promise<UploadSessionRecord[]> {
    return [...this.sessions.values()].filter(
      (row) => row.status === "pending" && row.expiresAt <= now,
    );
  }

  async appendStatusHistory(input: { listingId: string; toStatus: ListingStatus }): Promise<void> {
    this.history.push({ listingId: input.listingId, toStatus: input.toStatus });
  }

  async insertOutbox(event: OutboxInsert): Promise<void> {
    this.outbox.push(event);
  }

  async insertModerationResult(input: {
    id: string;
    listingId: string;
    provider: string;
    result: string;
    labels: string[];
    severity?: string | null;
    confidence?: number | null;
    message?: string | null;
    providerRequestId?: string | null;
    decisionJson?: Record<string, unknown> | null;
    modelOutput?: string | null;
  }): Promise<void> {
    this.moderation.push({
      listingId: input.listingId,
      result: input.result,
      provider: input.provider,
      labels: [...input.labels],
      severity: input.severity ?? null,
      confidence: input.confidence ?? null,
      message: input.message ?? null,
      providerRequestId: input.providerRequestId ?? null,
      decisionJson: input.decisionJson ?? null,
      modelOutput: input.modelOutput ?? null,
    });
  }
}

export type ListingFailure = { ok: false; code: ErrorCode; details?: unknown };
export type ListingOk<T> = { ok: true; data: T };
export type ListingResult<T> = ListingOk<T> | ListingFailure;

function fail(code: ErrorCode, details?: unknown): ListingFailure {
  return details === undefined ? { ok: false, code } : { ok: false, code, details };
}

function ok<T>(data: T): ListingOk<T> {
  return { ok: true, data };
}

function extensionFor(mime: UploadSessionRecord["mime"]): "jpg" | "png" | "webp" {
  if (mime === "image/png") return "png";
  if (mime === "image/webp") return "webp";
  return "jpg";
}

function campusLabel(campusId: string | null): string | null {
  const campusCode = campusCodeById(campusId);
  if (campusCode === "south") return "南校区";
  if (campusCode === "north") return "北校区";
  return null;
}

function coverFileIDOf(media: ListingMediaRecord[]): string | null {
  return media.slice().sort((a, b) => a.sortOrder - b.sortOrder)[0]?.objectPath ?? null;
}

export function toPublicView(snapshot: ListingSnapshot, actorId: string): ListingPublicView {
  const category = categoryById(snapshot.categoryId);
  const campusCode = campusCodeById(snapshot.campusId);
  return {
    id: snapshot.listingId,
    listingId: snapshot.listingId,
    ownerProfileId: snapshot.sellerId,
    title: snapshot.title,
    description: snapshot.description,
    price: coerceMoneyText(snapshot.price),
    categoryId: snapshot.categoryId,
    categoryName: category?.name ?? null,
    campusCode,
    campusName: campusLabel(snapshot.campusId),
    meetupSpotId: snapshot.meetupSpotId,
    meetupSpotName: snapshot.meetupNote || null,
    meetupNote: snapshot.meetupNote || null,
    coverPath: coverFileIDOf(snapshot.media),
    publishedAt: snapshot.publishedAt,
    score: null,
    condition: snapshot.condition,
    status: snapshot.status,
    version: snapshot.version,
    media: snapshot.media
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => ({
        mediaId: item.mediaId,
        objectPath: item.objectPath,
        kind: item.kind,
        sortOrder: item.sortOrder,
        moderationStatus: item.moderationStatus,
      })),
    isOwner: snapshot.sellerId === actorId,
    isFavorited: false,
  };
}

export type ListingMineBucket = "selling" | "drafts" | "ended";

export function mineBucketForListing(status: ListingStatus): ListingMineBucket {
  if (status === "active" || status === "reserved" || status === "moderation_pending")
    return "selling";
  if (status === "sold" || status === "removed" || status === "expired" || status === "blocked")
    return "ended";
  return "drafts";
}

export function statusesForMineBucket(bucket: ListingMineBucket): ListingStatus[] {
  if (bucket === "selling") return ["active", "reserved", "moderation_pending"];
  if (bucket === "ended") return ["sold", "removed", "expired", "blocked"];
  return ["draft", "ai_processing", "needs_edit", "awaiting_confirmation"];
}

export function toOwnerView(snapshot: ListingSnapshot): ListingPublicView {
  return toPublicView(snapshot, snapshot.sellerId);
}

export function toOwnerCard(snapshot: ListingSnapshot): OwnerListingCard {
  return {
    id: snapshot.listingId,
    title: snapshot.title,
    price: coerceMoneyText(snapshot.price),
    location: snapshot.meetupNote || campusLabel(snapshot.campusId) || "",
    coverFileID: coverFileIDOf(snapshot.media),
    status: snapshot.status,
    version: snapshot.version,
  };
}

export async function listMineListings(
  store: ListingStore,
  sellerId: string,
  bucket: ListingMineBucket = "selling",
  limit = 30,
  includeItems = true,
): Promise<{
  bucket: ListingMineBucket;
  items: Array<OwnerListingCard>;
  counts: ListingMineCounts;
}> {
  const counts = await store.countBySeller(sellerId);
  if (!includeItems) return { bucket, items: [], counts };
  const snapshots = await store.listBySeller(sellerId, limit, statusesForMineBucket(bucket));
  return {
    bucket,
    items: snapshots.map((row) => toOwnerCard(row)),
    counts,
  };
}

export async function getPublicListing(
  store: ListingStore,
  listingId: string,
  actorId: string,
): Promise<ListingResult<ListingPublicView>> {
  const snapshot = await store.get(listingId);
  if (!snapshot) return fail("RESOURCE_NOT_FOUND");
  const isOwner = snapshot.sellerId === actorId;
  if (snapshot.status !== "active" && !isOwner) return fail("RESOURCE_NOT_FOUND");
  return ok(toPublicView(snapshot, actorId));
}

export function toDraftView(snapshot: ListingSnapshot): ListingDraftView {
  const category = categoryById(snapshot.categoryId);
  return {
    listingId: snapshot.listingId,
    status: snapshot.status,
    version: snapshot.version,
    title: snapshot.title,
    description: snapshot.description,
    categoryId: snapshot.categoryId,
    categoryName: category?.name ?? null,
    price: coerceMoneyText(snapshot.price),
    condition: snapshot.condition,
    campusId: snapshot.campusId,
    campusCode: campusCodeById(snapshot.campusId),
    meetupSpotId: snapshot.meetupSpotId,
    meetupNote: snapshot.meetupNote,
    feedback: snapshot.feedback,
    feedbackMessage: snapshot.feedbackMessage,
    media: snapshot.media
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => ({
        mediaId: item.mediaId,
        objectPath: item.objectPath,
        kind: item.kind,
        sortOrder: item.sortOrder,
        moderationStatus: item.moderationStatus,
      })),
  };
}

function assertOwner(snapshot: ListingSnapshot, sellerId: string): ListingFailure | null {
  if (snapshot.sellerId !== sellerId) return fail("FORBIDDEN");
  return null;
}

/** Draft fields + media may change in these states (including while AI extract runs). */
const EDITABLE: ReadonlySet<ListingStatus> = new Set([
  "draft",
  "ai_processing",
  "needs_edit",
  "awaiting_confirmation",
]);

/** Publish must wait until AI extract finishes — do not race moderation with hy3 extract. */
const PUBLISHABLE: ReadonlySet<ListingStatus> = new Set([
  "draft",
  "needs_edit",
  "awaiting_confirmation",
]);

export async function createListingDraft(
  store: ListingStore,
  input: {
    sellerId: string;
    now: number;
    title?: string;
    description?: string;
    categoryId?: string;
    price?: string;
    condition?: ListingRecord["condition"];
    campusCode?: "south" | "north" | null;
    meetupSpotId?: string | null;
    meetupNote?: string;
  },
): Promise<ListingResult<ListingDraftView>> {
  const parsed = parseDraftFields(input, true);
  if (!parsed.ok) return parsed;
  const listingId = newId("lst_");
  const record: ListingRecord = {
    listingId,
    sellerId: input.sellerId,
    schoolId: PILOT_SCHOOL_ID,
    campusId: parsed.data.campusId,
    meetupSpotId: parsed.data.meetupSpotId,
    meetupNote: parsed.data.meetupNote,
    categoryId: parsed.data.categoryId,
    title: parsed.data.title,
    description: parsed.data.description,
    price: parsed.data.price,
    condition: parsed.data.condition,
    status: "draft",
    version: 1,
    publishedAt: null,
    deletedAt: null,
    createdAt: input.now,
    updatedAt: input.now,
    feedback: "none",
    feedbackMessage: null,
  };
  await store.create(record);
  const snapshot = await store.get(listingId);
  if (!snapshot) return fail("INTERNAL");
  return ok(toDraftView(snapshot));
}

export async function getListingDraft(
  store: ListingStore,
  listingId: string,
  sellerId: string,
): Promise<ListingResult<ListingDraftView>> {
  const snapshot = await store.get(listingId);
  if (!snapshot) return fail("RESOURCE_NOT_FOUND");
  const denied = assertOwner(snapshot, sellerId);
  if (denied) return denied;
  return ok(toDraftView(snapshot));
}

export async function updateListingDraft(
  store: ListingStore,
  input: {
    sellerId: string;
    listingId: string;
    expectedVersion: number;
    now: number;
    title?: string;
    description?: string;
    categoryId?: string;
    price?: string;
    condition?: ListingRecord["condition"];
    campusCode?: "south" | "north" | null;
    meetupSpotId?: string | null;
    meetupNote?: string;
    mediaOrder?: string[];
  },
): Promise<ListingResult<ListingDraftView>> {
  const snapshot = await store.get(input.listingId);
  if (!snapshot) return fail("RESOURCE_NOT_FOUND");
  const denied = assertOwner(snapshot, input.sellerId);
  if (denied) return denied;
  if (!EDITABLE.has(snapshot.status)) return fail("INVALID_STATE", { status: snapshot.status });
  if (snapshot.version !== input.expectedVersion) {
    return fail("CONFLICT", { expectedVersion: snapshot.version });
  }
  const parsed = parseDraftFields(
    {
      ...snapshot,
      ...input,
      meetupSpotId: input.meetupSpotId === undefined ? null : input.meetupSpotId,
    },
    true,
  );
  if (!parsed.ok) return parsed;
  if (input.mediaOrder) {
    const reordered = reorderMedia(snapshot.media, input.mediaOrder);
    if (!reordered.ok) return reordered;
    await store.replaceMedia(snapshot.listingId, reordered.data);
  }
  const next: ListingRecord = {
    ...snapshot,
    ...parsed.data,
    version: snapshot.version + 1,
    updatedAt: input.now,
    status: snapshot.status === "needs_edit" ? "awaiting_confirmation" : snapshot.status,
  };
  const saved = await store.save(next);
  if (!saved) return fail("CONFLICT", { expectedVersion: snapshot.version });
  const updated = await store.get(snapshot.listingId);
  if (!updated) return fail("INTERNAL");
  return ok(toDraftView(updated));
}

export async function createUploadSession(
  store: ListingStore,
  input: {
    sellerId: string;
    listingId: string;
    mime: UploadSessionRecord["mime"];
    byteSize: number;
    now: number;
    maxMedia?: number;
    maxBytes?: number;
  },
): Promise<
  ListingResult<{
    sessionId: string;
    mediaId: string;
    cloudPath: string;
    expiresAt: number;
    maxBytes: number;
    mime: UploadSessionRecord["mime"];
  }>
> {
  const maxBytes = input.maxBytes ?? MAX_UPLOAD_BYTES;
  const maxMedia = input.maxMedia ?? MAX_LISTING_MEDIA;
  if (input.byteSize > maxBytes) return fail("INVALID_INPUT", { reason: "file_too_large" });
  const snapshot = await store.get(input.listingId);
  if (!snapshot) return fail("RESOURCE_NOT_FOUND");
  const denied = assertOwner(snapshot, input.sellerId);
  if (denied) return denied;
  if (!EDITABLE.has(snapshot.status)) return fail("INVALID_STATE", { status: snapshot.status });
  if (snapshot.media.length >= maxMedia) {
    return fail("INVALID_INPUT", { reason: "too_many_media" });
  }
  const mediaId = newId("med_");
  const sessionId = newId("ups_");
  const objectPath = `listing-drafts/${input.sellerId}/${input.listingId}/${mediaId}.${extensionFor(input.mime)}`;
  const session: UploadSessionRecord = {
    sessionId,
    listingId: input.listingId,
    profileId: input.sellerId,
    mediaId,
    mime: input.mime,
    maxBytes,
    objectPath,
    status: "pending",
    expiresAt: input.now + UPLOAD_SESSION_TTL_MS,
  };
  await store.putSession(session);
  return ok({
    sessionId,
    mediaId,
    cloudPath: objectPath,
    expiresAt: session.expiresAt,
    maxBytes: session.maxBytes,
    mime: session.mime,
  });
}

export async function completeUpload(
  store: ListingStore,
  storage: StorageAdapter,
  input: { sellerId: string; sessionId: string; now: number; sha256?: string },
): Promise<ListingResult<ListingDraftView>> {
  const session = await store.getSession(input.sessionId);
  if (!session) return fail("RESOURCE_NOT_FOUND");
  if (session.profileId !== input.sellerId) return fail("FORBIDDEN");
  if (session.status === "completed") {
    const existing = await store.get(session.listingId);
    if (!existing) return fail("RESOURCE_NOT_FOUND");
    return ok(toDraftView(existing));
  }
  if (session.status !== "pending" || session.expiresAt <= input.now) {
    return fail("INVALID_STATE", { status: session.status });
  }
  if (!session.objectPath.startsWith(`listing-drafts/${input.sellerId}/${session.listingId}/`)) {
    return fail("FORBIDDEN", { reason: "path_escape" });
  }
  const snapshot = await store.get(session.listingId);
  if (!snapshot) return fail("RESOURCE_NOT_FOUND");
  if (!EDITABLE.has(snapshot.status)) return fail("INVALID_STATE", { status: snapshot.status });
  const present = await storage.exists(session.objectPath);
  if (!present) return fail("INVALID_STATE", { reason: "object_missing" });
  const sortOrder = snapshot.media.length;
  await store.upsertMedia({
    mediaId: session.mediaId,
    listingId: session.listingId,
    bucketId: "listing-drafts",
    objectPath: session.objectPath,
    kind: "image",
    sortOrder,
    moderationStatus: "pending",
    sha256: input.sha256 ?? null,
  });
  session.status = "completed";
  await store.saveSession(session);
  const updated = await store.get(session.listingId);
  if (!updated) return fail("INTERNAL");
  return ok(toDraftView(updated));
}

export async function publishListing(
  store: ListingStore,
  input: {
    sellerId: string;
    listingId: string;
    expectedVersion: number;
    now: number;
    requestId: string;
  },
): Promise<ListingResult<ListingDraftView>> {
  const snapshot = await store.get(input.listingId);
  if (!snapshot) return fail("RESOURCE_NOT_FOUND");
  const denied = assertOwner(snapshot, input.sellerId);
  if (denied) return denied;
  if (snapshot.status === "moderation_pending") return ok(toDraftView(snapshot));
  if (snapshot.status === "active") return fail("INVALID_STATE", { status: snapshot.status });
  if (!PUBLISHABLE.has(snapshot.status)) return fail("INVALID_STATE", { status: snapshot.status });
  if (snapshot.version !== input.expectedVersion) {
    return fail("CONFLICT", { expectedVersion: snapshot.version });
  }
  const invalid = validatePublishable(snapshot);
  if (invalid) return invalid;
  const next: ListingRecord = {
    ...snapshot,
    status: "moderation_pending",
    version: snapshot.version + 1,
    updatedAt: input.now,
    feedback: "none",
    feedbackMessage: null,
  };
  const saved = await store.save(next);
  if (!saved) return fail("CONFLICT", { expectedVersion: snapshot.version });
  await store.appendStatusHistory({
    id: newId("lsh_"),
    listingId: snapshot.listingId,
    fromStatus: snapshot.status,
    toStatus: "moderation_pending",
    actorId: input.sellerId,
    reason: "publish",
    requestId: input.requestId,
  });
  await store.insertOutbox({
    eventId: newId("evt_"),
    eventType: "listing.moderation_requested",
    aggregateType: "listing",
    aggregateId: snapshot.listingId,
    payload: { listingId: snapshot.listingId, requestId: input.requestId },
  });
  const updated = await store.get(snapshot.listingId);
  if (!updated) return fail("INTERNAL");
  return ok(toDraftView(updated));
}

const REMOVABLE: ReadonlySet<ListingStatus> = new Set(["active", "reserved", "moderation_pending"]);

export async function removeListing(
  store: ListingStore,
  input: {
    sellerId: string;
    listingId: string;
    expectedVersion: number;
    now: number;
    requestId: string;
  },
): Promise<ListingResult<ListingPublicView>> {
  const snapshot = await store.get(input.listingId);
  if (!snapshot) return fail("RESOURCE_NOT_FOUND");
  const denied = assertOwner(snapshot, input.sellerId);
  if (denied) return denied;
  if (snapshot.status === "removed") return ok(toOwnerView(snapshot));
  if (!REMOVABLE.has(snapshot.status)) return fail("INVALID_STATE", { status: snapshot.status });
  if (snapshot.version !== input.expectedVersion) {
    return fail("CONFLICT", { expectedVersion: snapshot.version });
  }
  const next: ListingRecord = {
    ...snapshot,
    status: "removed",
    version: snapshot.version + 1,
    updatedAt: input.now,
  };
  const saved = await store.save(next);
  if (!saved) return fail("CONFLICT", { expectedVersion: snapshot.version });
  await store.appendStatusHistory({
    id: newId("lsh_"),
    listingId: snapshot.listingId,
    fromStatus: snapshot.status,
    toStatus: "removed",
    actorId: input.sellerId,
    reason: "owner_remove",
    requestId: input.requestId,
  });
  await store.insertOutbox({
    eventId: newId("evt_"),
    eventType: "listing.removed",
    aggregateType: "listing",
    aggregateId: snapshot.listingId,
    payload: { listingId: snapshot.listingId, requestId: input.requestId },
  });
  const updated = await store.get(snapshot.listingId);
  if (!updated) return fail("INTERNAL");
  return ok(toOwnerView(updated));
}

export async function purgeExpiredListingArtifacts(
  store: ListingStore,
  now: number,
  ttlMs = DRAFT_TTL_MS,
): Promise<{ drafts: number; sessions: number }> {
  const sessions = await store.listExpiredSessions(now);
  for (const session of sessions) {
    session.status = "expired";
    await store.saveSession(session);
  }
  const drafts = await store.listExpiredDrafts(now, ttlMs);
  for (const draft of drafts) {
    const next: ListingRecord = {
      ...draft,
      deletedAt: now,
      version: draft.version + 1,
      updatedAt: now,
      status: "expired",
    };
    await store.save(next);
  }
  return { drafts: drafts.length, sessions: sessions.length };
}

function parseDraftFields(
  input: {
    title?: string | null;
    description?: string | null;
    categoryId?: string | null;
    price?: string | null;
    condition?: ListingRecord["condition"];
    campusCode?: "south" | "north" | null;
    campusId?: string | null;
    meetupSpotId?: string | null;
    meetupNote?: string | null;
  },
  allowPartial: boolean,
): ListingResult<{
  title: string;
  description: string;
  categoryId: string | null;
  price: string | null;
  condition: ListingRecord["condition"];
  campusId: string | null;
  meetupSpotId: string | null;
  meetupNote: string;
}> {
  const title = input.title?.trim() ?? "";
  const description = input.description?.trim() ?? "";
  if (title.length > 80) return fail("INVALID_INPUT", { field: "title" });
  if (description.length > 2000) return fail("INVALID_INPUT", { field: "description" });
  if (input.categoryId && !categoryById(input.categoryId)) {
    return fail("INVALID_INPUT", { field: "categoryId" });
  }
  const price = coerceMoneyText(input.price);
  if (input.price && !price) return fail("INVALID_INPUT", { field: "price" });
  if (price && !/^\d{1,8}(?:\.\d{1,2})?$/.test(price)) {
    return fail("INVALID_INPUT", { field: "price" });
  }
  if (price && Number(price) <= 0) return fail("INVALID_INPUT", { field: "price" });
  if (input.condition && !LISTING_CONDITIONS.includes(input.condition)) {
    return fail("INVALID_INPUT", { field: "condition" });
  }
  let campusId = input.campusId ?? null;
  if (input.campusCode !== undefined) {
    if (input.campusCode === null) campusId = null;
    else {
      const campus = campusByCode(input.campusCode);
      if (!campus) return fail("INVALID_INPUT", { field: "campusCode" });
      campusId = campus.id;
    }
  }
  const meetupSpotId: string | null = null;
  if (input.meetupSpotId !== undefined && input.meetupSpotId !== null) {
    return fail("INVALID_INPUT", { field: "meetupSpotId" });
  }
  const meetupNote = (input.meetupNote ?? "").trim().slice(0, 80);
  if (!allowPartial && !title) return fail("INVALID_INPUT", { field: "title" });
  return ok({
    title,
    description,
    categoryId: input.categoryId ?? null,
    price,
    condition: input.condition ?? null,
    campusId,
    meetupSpotId,
    meetupNote,
  });
}

function validatePublishable(snapshot: ListingSnapshot): ListingFailure | null {
  if (!snapshot.title.trim()) return fail("INVALID_INPUT", { field: "title" });
  const price = coerceMoneyText(snapshot.price);
  if (!price || Number(price) <= 0) return fail("INVALID_INPUT", { field: "price" });
  if (!snapshot.categoryId || !categoryById(snapshot.categoryId)) {
    return fail("INVALID_INPUT", { field: "categoryId" });
  }
  if (snapshot.media.length < 1) return fail("INVALID_INPUT", { field: "media" });
  if (snapshot.media.some((item) => !item.objectPath.startsWith("listing-drafts/"))) {
    return fail("FORBIDDEN", { reason: "media_path" });
  }
  return null;
}

function reorderMedia(
  current: ListingMediaRecord[],
  order: string[],
): ListingResult<ListingMediaRecord[]> {
  if (new Set(order).size !== order.length) return fail("INVALID_INPUT", { field: "mediaOrder" });
  const byId = new Map(current.map((item) => [item.mediaId, item]));
  if (order.some((id) => !byId.has(id))) return fail("INVALID_INPUT", { field: "mediaOrder" });
  return ok(
    order.map((id, index) => {
      const item = byId.get(id);
      if (!item) throw new Error("media_missing");
      return { ...item, sortOrder: index };
    }),
  );
}
