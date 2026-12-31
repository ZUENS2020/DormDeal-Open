import {
  CAMPUS_EMBEDDING_DIM,
  CAMPUS_EMBEDDING_MODEL,
  coerceMoneyText,
  embedCampusText,
  listingSearchDocument,
  type PlazaCard,
} from "@dormdeal/contracts";
import { sha256Hex } from "@dormdeal/shared";

import { campusCodeById, categoryById, PILOT_CAMPUSES } from "./catalog.js";
import type { ListingSnapshot } from "./listing.js";
import type { WantedSnapshot } from "./wanted.js";

export type EmbeddingRecord = {
  entityType: "listing" | "wanted" | "listing_interest" | "wanted_interest";
  entityId: string;
  model: string;
  dimension: number;
  embedding: number[];
  contentHash: string;
};

export type EmbeddingStore = {
  getMany(
    entityType: EmbeddingRecord["entityType"],
    entityIds: string[],
    model: string,
  ): Promise<Map<string, EmbeddingRecord>>;
  upsert(record: EmbeddingRecord): Promise<void>;
};

export class MemoryEmbeddingStore implements EmbeddingStore {
  readonly rows = new Map<string, EmbeddingRecord>();

  private key(entityType: string, entityId: string, model: string): string {
    return `${entityType}:${entityId}:${model}`;
  }

  async getMany(
    entityType: EmbeddingRecord["entityType"],
    entityIds: string[],
    model: string,
  ): Promise<Map<string, EmbeddingRecord>> {
    const found = new Map<string, EmbeddingRecord>();
    for (const id of entityIds) {
      const row = this.rows.get(this.key(entityType, id, model));
      if (row) found.set(id, { ...row, embedding: [...row.embedding] });
    }
    return found;
  }

  async upsert(record: EmbeddingRecord): Promise<void> {
    this.rows.set(this.key(record.entityType, record.entityId, record.model), {
      ...record,
      embedding: [...record.embedding],
    });
  }
}

export type EmbeddingRole = "query" | "document";

export type Embedder = {
  model: string;
  dimension: number;
  remote?: boolean;
  semanticFloor?: number;
  embed(text: string, role?: EmbeddingRole): Promise<number[]>;
  embedMany?(texts: string[], role?: EmbeddingRole): Promise<number[][]>;
};

export function createCampusHashEmbedder(): Embedder {
  return {
    model: CAMPUS_EMBEDDING_MODEL,
    dimension: CAMPUS_EMBEDDING_DIM,
    remote: false,
    semanticFloor: 0.02,
    async embed(text: string) {
      return embedCampusText(text);
    },
    async embedMany(texts: string[]) {
      return texts.map((text) => embedCampusText(text));
    },
  };
}

export function listingDocumentText(snapshot: ListingSnapshot, meetupName?: string | null): string {
  const campus =
    snapshot.campusId === PILOT_CAMPUSES.south.id
      ? PILOT_CAMPUSES.south.name
      : snapshot.campusId === PILOT_CAMPUSES.north.id
        ? PILOT_CAMPUSES.north.name
        : null;
  const price = coerceMoneyText(snapshot.price);
  return listingSearchDocument({
    title: snapshot.title,
    description: snapshot.description,
    categoryName: categoryById(snapshot.categoryId)?.name ?? null,
    condition: snapshot.condition,
    price,
    campusName: campus,
    meetupName: meetupName ?? (snapshot.meetupNote || null),
  });
}

export function wantedDocumentText(snapshot: WantedSnapshot, meetupName?: string | null): string {
  const campus =
    snapshot.campusId === PILOT_CAMPUSES.south.id
      ? PILOT_CAMPUSES.south.name
      : snapshot.campusId === PILOT_CAMPUSES.north.id
        ? PILOT_CAMPUSES.north.name
        : null;
  const price = coerceMoneyText(snapshot.maxPrice);
  return listingSearchDocument({
    title: snapshot.title,
    description: snapshot.rawText,
    categoryName: categoryById(snapshot.categoryId)?.name ?? null,
    priceLabel: price ? `预算 ¥${price}` : null,
    campusName: campus,
    meetupName: meetupName ?? (snapshot.meetupNote || null),
  });
}

/**
 * Recommendation embeddings deliberately omit price and location. Those are
 * independent ranking signals, and including them in the semantic document
 * would make a price or campus change look like a change of user intent.
 */
export function listingInterestDocument(snapshot: ListingSnapshot): string {
  return listingSearchDocument({
    title: snapshot.title,
    description: snapshot.description,
    categoryName: categoryById(snapshot.categoryId)?.name ?? null,
    condition: snapshot.condition,
  });
}

export function wantedInterestDocument(snapshot: WantedSnapshot): string {
  return listingSearchDocument({
    title: snapshot.title,
    description: snapshot.rawText,
    categoryName: categoryById(snapshot.categoryId)?.name ?? null,
  });
}

const EMBED_BATCH = 10;

export async function upsertTextEmbeddings(
  store: EmbeddingStore,
  embedder: Embedder,
  inputs: Array<{
    entityType: EmbeddingRecord["entityType"];
    entityId: string;
    text: string;
  }>,
): Promise<EmbeddingRecord[]> {
  if (inputs.length === 0) return [];
  const entityType = inputs[0]?.entityType ?? "listing";
  const existing = await store.getMany(
    entityType,
    inputs.map((input) => input.entityId),
    embedder.model,
  );
  const ready: EmbeddingRecord[] = [];
  const pending: Array<{ input: (typeof inputs)[number]; contentHash: string }> = [];
  for (const input of inputs) {
    const contentHash = sha256Hex(input.text);
    const current = existing.get(input.entityId);
    if (
      current &&
      current.contentHash === contentHash &&
      current.dimension === embedder.dimension
    ) {
      ready.push(current);
      continue;
    }
    pending.push({ input, contentHash });
  }
  for (let offset = 0; offset < pending.length; offset += EMBED_BATCH) {
    const chunk = pending.slice(offset, offset + EMBED_BATCH);
    const texts = chunk.map((row) => row.input.text);
    const vectors = embedder.embedMany
      ? await embedder.embedMany(texts, "document")
      : await Promise.all(texts.map((text) => embedder.embed(text, "document")));
    for (let index = 0; index < chunk.length; index += 1) {
      const row = chunk[index];
      const embedding = vectors[index];
      if (!row || !embedding) continue;
      const record: EmbeddingRecord = {
        entityType: row.input.entityType,
        entityId: row.input.entityId,
        model: embedder.model,
        dimension: embedder.dimension,
        embedding,
        contentHash: row.contentHash,
      };
      await store.upsert(record);
      ready.push(record);
    }
  }
  return ready;
}

export async function upsertTextEmbedding(
  store: EmbeddingStore,
  embedder: Embedder,
  input: {
    entityType: EmbeddingRecord["entityType"];
    entityId: string;
    text: string;
  },
): Promise<EmbeddingRecord> {
  const [record] = await upsertTextEmbeddings(store, embedder, [input]);
  if (!record) throw new Error("embedding_upsert_empty");
  return record;
}

export function listingToCard(
  snapshot: ListingSnapshot,
  score: number | null,
  meetupName?: string | null,
): PlazaCard {
  const campusCode = campusCodeById(snapshot.campusId);
  const cover = snapshot.media.slice().sort((a, b) => a.sortOrder - b.sortOrder)[0]?.objectPath;
  return {
    id: snapshot.listingId,
    title: snapshot.title,
    description: snapshot.description,
    price: coerceMoneyText(snapshot.price),
    categoryId: snapshot.categoryId,
    categoryName: categoryById(snapshot.categoryId)?.name ?? null,
    campusCode,
    campusName: campusCode ? PILOT_CAMPUSES[campusCode].name : null,
    meetupSpotId: snapshot.meetupSpotId,
    meetupSpotName: meetupName ?? (snapshot.meetupNote || null),
    meetupNote: snapshot.meetupNote || null,
    coverPath: cover ?? null,
    publishedAt: snapshot.publishedAt,
    score,
  };
}

export function wantedToCard(
  snapshot: WantedSnapshot,
  score: number | null,
  meetupName?: string | null,
): PlazaCard {
  const campusCode = campusCodeById(snapshot.campusId);
  const cover = snapshot.media.slice().sort((a, b) => a.sortOrder - b.sortOrder)[0]?.objectPath;
  return {
    id: snapshot.wantedId,
    title: snapshot.title,
    description: snapshot.rawText,
    price: coerceMoneyText(snapshot.maxPrice),
    categoryId: snapshot.categoryId,
    categoryName: categoryById(snapshot.categoryId)?.name ?? null,
    campusCode,
    campusName: campusCode ? PILOT_CAMPUSES[campusCode].name : null,
    meetupSpotId: snapshot.meetupSpotId,
    meetupSpotName: meetupName ?? (snapshot.meetupNote || null),
    meetupNote: snapshot.meetupNote || null,
    coverPath: cover ?? null,
    publishedAt: snapshot.updatedAt,
    score,
  };
}
