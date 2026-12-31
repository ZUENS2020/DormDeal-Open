import { sha256Hex } from "@dormdeal/shared";

import { PILOT_SCHOOL_ID } from "./catalog.js";
import {
  listingInterestDocument,
  listingDocumentText,
  upsertTextEmbeddings,
  wantedInterestDocument,
  wantedDocumentText,
  type Embedder,
  type EmbeddingStore,
} from "./embeddings.js";
import type { ListingStore } from "./listing.js";
import type { WantedStore } from "./wanted.js";

export const PLAZA_EMBED_BACKFILL_LIMIT = 16;
const SEARCH_CANDIDATE_LIMIT = 200;

export async function backfillPlazaEmbeddings(input: {
  listings: ListingStore;
  wanted: WantedStore;
  embeddings: EmbeddingStore;
  embedder: Embedder;
  limit?: number;
}): Promise<{ listings: number; wanted: number; listingInterest: number; wantedInterest: number }> {
  const limit = input.limit ?? PLAZA_EMBED_BACKFILL_LIMIT;
  const listingSnapshots = await input.listings.listActiveForSearch({
    schoolId: PILOT_SCHOOL_ID,
    campusId: null,
    categoryId: null,
    limit: SEARCH_CANDIDATE_LIMIT,
  });
  const wantedSnapshots = await input.wanted.listActiveForSearch({
    schoolId: PILOT_SCHOOL_ID,
    campusId: null,
    categoryId: null,
    limit: SEARCH_CANDIDATE_LIMIT,
  });
  const listingDocs = listingSnapshots.map((snapshot) => ({
    entityType: "listing" as const,
    entityId: snapshot.listingId,
    text: listingDocumentText(snapshot),
  }));
  const wantedDocs = wantedSnapshots.map((snapshot) => ({
    entityType: "wanted" as const,
    entityId: snapshot.wantedId,
    text: wantedDocumentText(snapshot),
  }));
  const listingInterestDocs = listingSnapshots.map((snapshot) => ({
    entityType: "listing_interest" as const,
    entityId: snapshot.listingId,
    text: listingInterestDocument(snapshot),
  }));
  const wantedInterestDocs = wantedSnapshots.map((snapshot) => ({
    entityType: "wanted_interest" as const,
    entityId: snapshot.wantedId,
    text: wantedInterestDocument(snapshot),
  }));
  const listingFound = await input.embeddings.getMany(
    "listing",
    listingDocs.map((row) => row.entityId),
    input.embedder.model,
  );
  const wantedFound = await input.embeddings.getMany(
    "wanted",
    wantedDocs.map((row) => row.entityId),
    input.embedder.model,
  );
  const listingInterestFound = await input.embeddings.getMany(
    "listing_interest",
    listingInterestDocs.map((row) => row.entityId),
    input.embedder.model,
  );
  const wantedInterestFound = await input.embeddings.getMany(
    "wanted_interest",
    wantedInterestDocs.map((row) => row.entityId),
    input.embedder.model,
  );
  const listingMissing = listingDocs.filter((row) => {
    const current = listingFound.get(row.entityId);
    return (
      !current ||
      current.dimension !== input.embedder.dimension ||
      current.contentHash !== sha256Hex(row.text)
    );
  });
  const wantedMissing = wantedDocs.filter((row) => {
    const current = wantedFound.get(row.entityId);
    return (
      !current ||
      current.dimension !== input.embedder.dimension ||
      current.contentHash !== sha256Hex(row.text)
    );
  });
  const listingInterestMissing = listingInterestDocs.filter((row) => {
    const current = listingInterestFound.get(row.entityId);
    return (
      !current ||
      current.dimension !== input.embedder.dimension ||
      current.contentHash !== sha256Hex(row.text)
    );
  });
  const wantedInterestMissing = wantedInterestDocs.filter((row) => {
    const current = wantedInterestFound.get(row.entityId);
    return (
      !current ||
      current.dimension !== input.embedder.dimension ||
      current.contentHash !== sha256Hex(row.text)
    );
  });
  const listingBatch: typeof listingMissing = [];
  const wantedBatch: typeof wantedMissing = [];
  const listingInterestBatch: typeof listingInterestMissing = [];
  const wantedInterestBatch: typeof wantedInterestMissing = [];
  let selected = 0;
  for (let offset = 0; selected < limit; offset += 1) {
    let found = false;
    const listing = listingMissing[offset];
    if (listing && selected < limit) {
      listingBatch.push(listing);
      selected += 1;
      found = true;
    }
    const wanted = wantedMissing[offset];
    if (wanted && selected < limit) {
      wantedBatch.push(wanted);
      selected += 1;
      found = true;
    }
    const listingInterest = listingInterestMissing[offset];
    if (listingInterest && selected < limit) {
      listingInterestBatch.push(listingInterest);
      selected += 1;
      found = true;
    }
    const wantedInterest = wantedInterestMissing[offset];
    if (wantedInterest && selected < limit) {
      wantedInterestBatch.push(wantedInterest);
      selected += 1;
      found = true;
    }
    if (!found) break;
  }
  const listingRecords = await upsertTextEmbeddings(input.embeddings, input.embedder, listingBatch);
  const wantedRecords = await upsertTextEmbeddings(input.embeddings, input.embedder, wantedBatch);
  const listingInterestRecords = await upsertTextEmbeddings(
    input.embeddings,
    input.embedder,
    listingInterestBatch,
  );
  const wantedInterestRecords = await upsertTextEmbeddings(
    input.embeddings,
    input.embedder,
    wantedInterestBatch,
  );
  return {
    listings: listingRecords.length,
    wanted: wantedRecords.length,
    listingInterest: listingInterestRecords.length,
    wantedInterest: wantedInterestRecords.length,
  };
}
