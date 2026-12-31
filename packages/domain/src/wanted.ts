import {
  MEDIA_ID_PATTERN,
  coerceMoneyText,
  type ErrorCode,
  type OwnerWantedCard,
  type WantedView,
} from "@dormdeal/contracts";
import { newId } from "@dormdeal/shared";

import { campusByCode, campusCodeById, categoryById, PILOT_SCHOOL_ID } from "./catalog.js";
import type { StorageAdapter } from "./listing.js";
import type { OutboxInsert } from "./listing.js";

export type WantedStatus =
  | "draft"
  | "parsing"
  | "needs_edit"
  | "awaiting_confirmation"
  | "active"
  | "reserved"
  | "fulfilled"
  | "cancelled"
  | "expired"
  | "blocked";

export type WantedMediaRecord = {
  mediaId: string;
  wantedId: string;
  objectPath: string;
  sortOrder: number;
};

export type WantedRecord = {
  wantedId: string;
  buyerId: string;
  schoolId: string;
  campusId: string | null;
  meetupSpotId: string | null;
  meetupNote: string;
  categoryId: string | null;
  title: string;
  rawText: string;
  maxPrice: string | null;
  status: WantedStatus;
  version: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
};

export type WantedSnapshot = WantedRecord & { media: WantedMediaRecord[] };

export type WantedSearchFilter = {
  schoolId: string;
  campusId?: string | null;
  categoryId?: string | null;
  limit: number;
};

export type WantedMineCounts = { open: number; closed: number };

export type WantedStore = {
  create(record: WantedRecord): Promise<void>;
  get(wantedId: string): Promise<WantedSnapshot | null>;
  getMany?(wantedIds: string[]): Promise<WantedSnapshot[]>;
  save(record: WantedRecord): Promise<boolean>;
  upsertMedia(item: WantedMediaRecord): Promise<void>;
  listActiveForSearch(filter: WantedSearchFilter): Promise<WantedSnapshot[]>;
  countByBuyer(buyerId: string): Promise<WantedMineCounts>;
  listByBuyer(
    buyerId: string,
    limit: number,
    statuses?: readonly WantedStatus[],
  ): Promise<WantedSnapshot[]>;
  insertOutbox(event: OutboxInsert): Promise<void>;
};

export class MemoryWantedStore implements WantedStore {
  readonly wanted = new Map<string, WantedRecord>();
  readonly media = new Map<string, WantedMediaRecord[]>();
  readonly outbox: OutboxInsert[] = [];

  async create(record: WantedRecord): Promise<void> {
    this.wanted.set(record.wantedId, { ...record });
    this.media.set(record.wantedId, []);
  }

  async get(wantedId: string): Promise<WantedSnapshot | null> {
    const record = this.wanted.get(wantedId);
    if (!record || record.deletedAt) return null;
    return { ...record, media: [...(this.media.get(wantedId) ?? [])] };
  }

  async getMany(wantedIds: string[]): Promise<WantedSnapshot[]> {
    const snapshots = await Promise.all(wantedIds.map((wantedId) => this.get(wantedId)));
    return snapshots.filter((row): row is WantedSnapshot => Boolean(row));
  }

  async save(record: WantedRecord): Promise<boolean> {
    const current = this.wanted.get(record.wantedId);
    if (!current || current.version !== record.version - 1) return false;
    this.wanted.set(record.wantedId, { ...record });
    return true;
  }

  async upsertMedia(item: WantedMediaRecord): Promise<void> {
    const current = this.media.get(item.wantedId) ?? [];
    this.media.set(item.wantedId, [
      ...current.filter((row) => row.mediaId !== item.mediaId),
      { ...item },
    ]);
  }

  async listActiveForSearch(filter: WantedSearchFilter): Promise<WantedSnapshot[]> {
    return [...this.wanted.values()]
      .filter((row) => {
        if (row.status !== "active" || row.deletedAt) return false;
        if (row.schoolId !== filter.schoolId) return false;
        if (filter.campusId && row.campusId !== filter.campusId) return false;
        if (filter.categoryId && row.categoryId !== filter.categoryId) return false;
        return true;
      })
      .sort((a, b) => b.updatedAt - a.updatedAt || b.wantedId.localeCompare(a.wantedId))
      .slice(0, filter.limit)
      .map((row) => ({ ...row, media: [...(this.media.get(row.wantedId) ?? [])] }));
  }

  async countByBuyer(buyerId: string): Promise<WantedMineCounts> {
    const counts: WantedMineCounts = { open: 0, closed: 0 };
    for (const row of this.wanted.values()) {
      if (row.buyerId !== buyerId || row.deletedAt) continue;
      counts[mineBucketForWanted(row.status)] += 1;
    }
    return counts;
  }

  async listByBuyer(
    buyerId: string,
    limit: number,
    statuses?: readonly WantedStatus[],
  ): Promise<WantedSnapshot[]> {
    return [...this.wanted.values()]
      .filter(
        (row) =>
          row.buyerId === buyerId && !row.deletedAt && (!statuses || statuses.includes(row.status)),
      )
      .sort((a, b) => b.updatedAt - a.updatedAt || b.wantedId.localeCompare(a.wantedId))
      .slice(0, limit)
      .map((row) => ({ ...row, media: [...(this.media.get(row.wantedId) ?? [])] }));
  }

  async insertOutbox(event: OutboxInsert): Promise<void> {
    this.outbox.push({ ...event, payload: { ...event.payload } });
  }
}

export type WantedFailure = { ok: false; code: ErrorCode; details?: unknown };
export type WantedResult<T> = { ok: true; data: T } | WantedFailure;

function fail(code: ErrorCode, details?: unknown): WantedFailure {
  return details === undefined ? { ok: false, code } : { ok: false, code, details };
}

export function toWantedView(snapshot: WantedSnapshot, actorId: string): WantedView {
  return {
    wantedId: snapshot.wantedId,
    ownerProfileId: snapshot.buyerId,
    status: snapshot.status,
    version: snapshot.version,
    title: snapshot.title,
    description: snapshot.rawText,
    categoryId: snapshot.categoryId,
    categoryName: categoryById(snapshot.categoryId)?.name ?? null,
    maxPrice: coerceMoneyText(snapshot.maxPrice),
    campusId: snapshot.campusId,
    campusCode: campusCodeById(snapshot.campusId),
    meetupSpotId: snapshot.meetupSpotId,
    meetupNote: snapshot.meetupNote,
    media: snapshot.media
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((item) => ({
        mediaId: item.mediaId,
        objectPath: item.objectPath,
        sortOrder: item.sortOrder,
      })),
    isOwner: snapshot.buyerId === actorId,
  };
}

export async function createWanted(
  store: WantedStore,
  input: {
    buyerId: string;
    now: number;
    title: string;
    description?: string;
    categoryId?: string;
    maxPrice?: string;
    campusCode?: "south" | "north" | null;
    meetupSpotId?: string | null;
    meetupNote?: string;
  },
): Promise<WantedResult<WantedView>> {
  const title = input.title.trim();
  const description = input.description?.trim() ?? "";
  if (!title || title.length > 80) return fail("INVALID_INPUT", { field: "title" });
  if (description.length > 2000) return fail("INVALID_INPUT", { field: "description" });
  if (input.categoryId && !categoryById(input.categoryId)) {
    return fail("INVALID_INPUT", { field: "categoryId" });
  }
  const maxPrice = coerceMoneyText(input.maxPrice);
  if (input.maxPrice && !maxPrice) return fail("INVALID_INPUT", { field: "maxPrice" });
  if (maxPrice && !/^\d{1,8}(?:\.\d{1,2})?$/.test(maxPrice)) {
    return fail("INVALID_INPUT", { field: "maxPrice" });
  }
  if (maxPrice && Number(maxPrice) <= 0) return fail("INVALID_INPUT", { field: "maxPrice" });
  let campusId: string | null = null;
  if (input.campusCode) {
    const campus = campusByCode(input.campusCode);
    if (!campus) return fail("INVALID_INPUT", { field: "campusCode" });
    campusId = campus.id;
  }
  const meetupSpotId: string | null = null;
  if (input.meetupSpotId !== undefined && input.meetupSpotId !== null) {
    return fail("INVALID_INPUT", { field: "meetupSpotId" });
  }
  const meetupNote = (input.meetupNote ?? "").trim().slice(0, 80);
  const wantedId = newId("wnt_");
  const record: WantedRecord = {
    wantedId,
    buyerId: input.buyerId,
    schoolId: PILOT_SCHOOL_ID,
    campusId,
    meetupSpotId,
    meetupNote,
    categoryId: input.categoryId ?? null,
    title,
    rawText: description,
    maxPrice,
    status: "active",
    version: 1,
    createdAt: input.now,
    updatedAt: input.now,
    deletedAt: null,
  };
  await store.create(record);
  await store.insertOutbox({
    eventId: newId("evt_"),
    eventType: "wanted.activated",
    aggregateType: "wanted",
    aggregateId: wantedId,
    payload: { wantedId, buyerId: input.buyerId },
  });
  const snapshot = await store.get(wantedId);
  if (!snapshot) return fail("INTERNAL");
  return { ok: true, data: toWantedView(snapshot, input.buyerId) };
}

export async function getWanted(
  store: WantedStore,
  wantedId: string,
  actorId: string,
): Promise<WantedResult<WantedView>> {
  const snapshot = await store.get(wantedId);
  if (!snapshot) return fail("RESOURCE_NOT_FOUND");
  if (snapshot.status !== "active" && snapshot.buyerId !== actorId) {
    return fail("RESOURCE_NOT_FOUND");
  }
  return { ok: true, data: toWantedView(snapshot, actorId) };
}

export function toWantedFeedCard(snapshot: WantedSnapshot): OwnerWantedCard {
  const campusCode = campusCodeById(snapshot.campusId);
  const campusName = campusCode === "south" ? "南校区" : campusCode === "north" ? "北校区" : "";
  const cover = snapshot.media.slice().sort((a, b) => a.sortOrder - b.sortOrder)[0]?.objectPath;
  return {
    id: snapshot.wantedId,
    title: snapshot.title,
    price: coerceMoneyText(snapshot.maxPrice),
    location: snapshot.meetupNote || campusName,
    coverFileID: cover ?? null,
    status: snapshot.status,
    version: snapshot.version,
  };
}

export type WantedMineBucket = "open" | "closed";

export function mineBucketForWanted(status: WantedStatus): WantedMineBucket {
  if (
    status === "active" ||
    status === "reserved" ||
    status === "draft" ||
    status === "parsing" ||
    status === "needs_edit" ||
    status === "awaiting_confirmation"
  ) {
    return "open";
  }
  return "closed";
}

export function statusesForWantedBucket(bucket: WantedMineBucket): WantedStatus[] {
  if (bucket === "open")
    return ["draft", "parsing", "needs_edit", "awaiting_confirmation", "active", "reserved"];
  return ["fulfilled", "cancelled", "expired", "blocked"];
}

export async function listMineWanted(
  store: WantedStore,
  buyerId: string,
  bucket: WantedMineBucket = "open",
  limit = 30,
  includeItems = true,
): Promise<{
  bucket: WantedMineBucket;
  items: OwnerWantedCard[];
  counts: WantedMineCounts;
}> {
  const counts = await store.countByBuyer(buyerId);
  if (!includeItems) return { bucket, items: [], counts };
  const snapshots = await store.listByBuyer(buyerId, limit, statusesForWantedBucket(bucket));
  return {
    bucket,
    items: snapshots.map((row) => toWantedFeedCard(row)),
    counts,
  };
}

const MAX_WANTED_MEDIA = 6;
const WANTED_DRAFT_FILE = /^(med_[0-9A-HJKMNP-TV-Z]{26})\.(jpg|jpeg|png|webp)$/;

export async function attachWantedMedia(
  store: WantedStore,
  storage: StorageAdapter,
  input: { buyerId: string; wantedId: string; objectPaths: string[]; maxMedia?: number },
): Promise<WantedResult<WantedView>> {
  const snapshot = await store.get(input.wantedId);
  if (!snapshot) return fail("RESOURCE_NOT_FOUND");
  if (snapshot.buyerId !== input.buyerId) return fail("FORBIDDEN");
  const prefix = `listing-drafts/${input.buyerId}/${input.wantedId}/`;
  const unique = [...new Set(input.objectPaths)];
  const maxMedia = input.maxMedia ?? MAX_WANTED_MEDIA;
  if (unique.length < 1 || unique.length > maxMedia) {
    return fail("INVALID_INPUT", { field: "objectPaths" });
  }
  if (snapshot.media.length + unique.length > maxMedia) {
    return fail("INVALID_INPUT", { reason: "too_many_media" });
  }
  let sortOrder = snapshot.media.length;
  for (const objectPath of unique) {
    if (!objectPath.startsWith(prefix)) return fail("FORBIDDEN", { reason: "path_escape" });
    const file = objectPath.slice(prefix.length);
    const parsed = WANTED_DRAFT_FILE.exec(file);
    if (!parsed || !MEDIA_ID_PATTERN.test(parsed[1] ?? "")) {
      return fail("INVALID_INPUT", { field: "objectPaths" });
    }
    const present = await storage.exists(objectPath);
    if (!present) return fail("INVALID_STATE", { reason: "object_missing" });
    const ext = parsed[2] === "jpeg" ? "jpg" : parsed[2];
    const mediaId = parsed[1] ?? "";
    const publicPath = `listing-public/${snapshot.schoolId}/${input.wantedId}/${mediaId}.${ext}`;
    await storage.copy(objectPath, publicPath);
    await store.upsertMedia({
      mediaId,
      wantedId: input.wantedId,
      objectPath: publicPath,
      sortOrder,
    });
    sortOrder += 1;
  }
  const updated = await store.get(input.wantedId);
  if (!updated) return fail("INTERNAL");
  return { ok: true, data: toWantedView(updated, input.buyerId) };
}
