import {
  cosineSimilarity,
  type PlazaSearchView,
} from "@dormdeal/contracts";

import {
  campusByCode,
  PILOT_SCHOOL_ID,
} from "./catalog.js";
import {
  createCampusHashEmbedder,
  listingDocumentText,
  listingToCard,
  upsertTextEmbeddings,
  wantedDocumentText,
  wantedToCard,
  type Embedder,
  type EmbeddingStore,
} from "./embeddings.js";
import type { ListingStore } from "./listing.js";
import type { WantedStore } from "./wanted.js";

const SEARCH_CANDIDATE_LIMIT = 200;
const HASH_SEMANTIC_FLOOR = 0.02;
const RELATIVE_CUTOFF = 0.12;

function semanticFloor(embedder: Embedder): number {
  return embedder.semanticFloor ?? HASH_SEMANTIC_FLOOR;
}

function decodeCursor(cursor: string | undefined): { publishedAt: number; id: string } | null {
  if (!cursor) return null;
  const sep = cursor.lastIndexOf(":");
  if (sep <= 0) return null;
  const publishedAt = Number(cursor.slice(0, sep));
  const id = cursor.slice(sep + 1);
  if (!Number.isFinite(publishedAt) || !id) return null;
  return { publishedAt, id };
}

function encodeCursor(publishedAt: number, id: string): string {
  return `${publishedAt}:${id}`;
}

function applyRecencyCursor<T extends { publishedAt: number | null; id: string }>(
  rows: T[],
  cursor: string | undefined,
): T[] {
  const decoded = decodeCursor(cursor);
  if (!decoded) return rows;
  return rows.filter((row) => {
    const published = row.publishedAt ?? 0;
    if (published < decoded.publishedAt) return true;
    if (published > decoded.publishedAt) return false;
    return row.id < decoded.id;
  });
}

async function vectorsFor<T extends { id: string; text: string }>(
  embeddings: EmbeddingStore | undefined,
  embedder: Embedder,
  entityType: "listing" | "wanted",
  rows: T[],
): Promise<Map<string, number[]>> {
  const found = embeddings
    ? await embeddings.getMany(
        entityType,
        rows.map((row) => row.id),
        embedder.model,
      )
    : new Map();
  const vectors = new Map<string, number[]>();
  const missing: T[] = [];
  for (const row of rows) {
    const existing = found.get(row.id);
    if (existing && existing.embedding.length === embedder.dimension) {
      vectors.set(row.id, existing.embedding);
      continue;
    }
    missing.push(row);
  }
  if (missing.length === 0 || embedder.remote) return vectors;
  if (embeddings) {
    const records = await upsertTextEmbeddings(
      embeddings,
      embedder,
      missing.map((row) => ({
        entityType,
        entityId: row.id,
        text: row.text,
      })),
    );
    for (const record of records) vectors.set(record.entityId, record.embedding);
    return vectors;
  }
  const texts = missing.map((row) => row.text);
  const generated = embedder.embedMany
    ? await embedder.embedMany(texts, "document")
    : await Promise.all(texts.map((text) => embedder.embed(text, "document")));
  missing.forEach((row, index) => {
    const vector = generated[index];
    if (vector) vectors.set(row.id, vector);
  });
  return vectors;
}

function rankByQuery<S>(
  docs: Array<{ id: string; snapshot: S }>,
  queryVec: number[],
  vectors: Map<string, number[]>,
  floor: number,
  limit: number,
  tieBreak: (left: S, right: S) => number,
): Array<{ snapshot: S; score: number }> {
  const ranked = docs
    .map((row) => ({
      snapshot: row.snapshot,
      score: cosineSimilarity(queryVec, vectors.get(row.id) ?? []),
    }))
    .filter((row) => row.score >= floor)
    .sort((a, b) => b.score - a.score || tieBreak(a.snapshot, b.snapshot));
  const top = ranked[0]?.score ?? 0;
  return ranked.filter((row) => row.score >= top - RELATIVE_CUTOFF).slice(0, limit);
}

function recencyResult(
  items: PlazaSearchView["items"],
  nextCursor: string | null,
  model: string,
  degradedReason: string | null,
): PlazaSearchView {
  return {
    items,
    nextCursor,
    ranking: "recency",
    model,
    degradedReason,
  };
}

export async function searchListings(
  store: ListingStore,
  input: {
    query?: string;
    campusCode?: "south" | "north" | null;
    categoryId?: string;
    cursor?: string;
    limit?: number;
    embeddings?: EmbeddingStore;
    embedder?: Embedder;
  },
): Promise<PlazaSearchView> {
  const embedder = input.embedder ?? createCampusHashEmbedder();
  const limit = input.limit ?? 20;
  const campusId = input.campusCode ? campusByCode(input.campusCode)?.id ?? null : null;
  const snapshots = await store.listActiveForSearch({
    schoolId: PILOT_SCHOOL_ID,
    campusId,
    categoryId: input.categoryId ?? null,
    limit: SEARCH_CANDIDATE_LIMIT,
  });
  const query = input.query?.trim() ?? "";
  if (!query) {
    const dated = snapshots
      .map((item) => ({ ...item, id: item.listingId }))
      .sort(
        (a, b) =>
          (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || b.listingId.localeCompare(a.listingId),
      );
    const page = applyRecencyCursor(
      dated.map((item) => ({ publishedAt: item.publishedAt, id: item.listingId, snapshot: item })),
      input.cursor,
    ).slice(0, limit);
    const last = page[page.length - 1];
    return recencyResult(
      page.map((row) => listingToCard(row.snapshot, null)),
      last ? encodeCursor(last.publishedAt ?? 0, last.id) : null,
      embedder.model,
      null,
    );
  }

  const docs = snapshots.map((snapshot) => ({
    id: snapshot.listingId,
    text: listingDocumentText(snapshot),
    snapshot,
  }));
  let vectors: Map<string, number[]>;
  let queryVec: number[];
  try {
    vectors = await vectorsFor(input.embeddings, embedder, "listing", docs);
    queryVec = await embedder.embed(query, "query");
  } catch {
    return recencyResult(
      snapshots.slice(0, limit).map((row) => listingToCard(row, null)),
      null,
      embedder.model,
      "embedding_unavailable",
    );
  }
  if (embedder.remote && vectors.size === 0) {
    return recencyResult(
      snapshots.slice(0, limit).map((row) => listingToCard(row, null)),
      null,
      embedder.model,
      "embedding_index_warming",
    );
  }
  const ranked = rankByQuery(
    docs,
    queryVec,
    vectors,
    semanticFloor(embedder),
    limit,
    (a, b) =>
      (b.publishedAt ?? 0) - (a.publishedAt ?? 0) || b.listingId.localeCompare(a.listingId),
  );
  return {
    items: ranked.map((row) => listingToCard(row.snapshot, Number(row.score.toFixed(4)))),
    nextCursor: null,
    ranking: "semantic",
    model: embedder.model,
    degradedReason: null,
  };
}

export async function searchWanted(
  store: WantedStore,
  input: {
    query?: string;
    campusCode?: "south" | "north" | null;
    categoryId?: string;
    cursor?: string;
    limit?: number;
    embeddings?: EmbeddingStore;
    embedder?: Embedder;
  },
): Promise<PlazaSearchView> {
  const embedder = input.embedder ?? createCampusHashEmbedder();
  const limit = input.limit ?? 20;
  const campusId = input.campusCode ? campusByCode(input.campusCode)?.id ?? null : null;
  const snapshots = await store.listActiveForSearch({
    schoolId: PILOT_SCHOOL_ID,
    campusId,
    categoryId: input.categoryId ?? null,
    limit: SEARCH_CANDIDATE_LIMIT,
  });
  const query = input.query?.trim() ?? "";
  if (!query) {
    const dated = snapshots.map((item) => ({
      publishedAt: item.updatedAt,
      id: item.wantedId,
      snapshot: item,
    }));
    const page = applyRecencyCursor(dated, input.cursor).slice(0, limit);
    const last = page[page.length - 1];
    return recencyResult(
      page.map((row) => wantedToCard(row.snapshot, null)),
      last ? encodeCursor(last.publishedAt, last.id) : null,
      embedder.model,
      null,
    );
  }
  const docs = snapshots.map((snapshot) => ({
    id: snapshot.wantedId,
    text: wantedDocumentText(snapshot),
    snapshot,
  }));
  let vectors: Map<string, number[]>;
  let queryVec: number[];
  try {
    vectors = await vectorsFor(input.embeddings, embedder, "wanted", docs);
    queryVec = await embedder.embed(query, "query");
  } catch {
    return recencyResult(
      snapshots.slice(0, limit).map((row) => wantedToCard(row, null)),
      null,
      embedder.model,
      "embedding_unavailable",
    );
  }
  if (embedder.remote && vectors.size === 0) {
    return recencyResult(
      snapshots.slice(0, limit).map((row) => wantedToCard(row, null)),
      null,
      embedder.model,
      "embedding_index_warming",
    );
  }
  const ranked = rankByQuery(
    docs,
    queryVec,
    vectors,
    semanticFloor(embedder),
    limit,
    (a, b) => b.wantedId.localeCompare(a.wantedId),
  );
  return {
    items: ranked.map((row) => wantedToCard(row.snapshot, Number(row.score.toFixed(4)))),
    nextCursor: null,
    ranking: "semantic",
    model: embedder.model,
    degradedReason: null,
  };
}
