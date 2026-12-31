import { LISTING_ID_PATTERN } from "@dormdeal/contracts";

export type LocalMedia = {
  mediaId: string;
  path: string;
  progress: number;
  status: "local" | "uploading" | "uploaded" | "failed";
};

export type LocalDraft = {
  listingId: string;
  version: number;
  title: string;
  description: string;
  categoryId: string | null;
  categoryName: string | null;
  price: string;
  condition: string;
  campusCode: "south" | "north" | null;
  meetupSpotId: string | null;
  meetupNote: string;
  status: string;
  feedback: string;
  feedbackMessage: string | null;
  media: LocalMedia[];
  updatedAt: number;
};

export const LOCAL_DRAFT_KEY = "dd.listing.draft.v1";

export function createLocalDraftStore(storage: {
  getStorageSync: (key: string) => unknown;
  setStorageSync: (key: string, data: unknown) => void;
  removeStorageSync: (key: string) => void;
}) {
  function read(): LocalDraft | null {
    try {
      const value = storage.getStorageSync(LOCAL_DRAFT_KEY);
      if (!value || typeof value !== "object" || !("listingId" in value)) return null;
      const row = value as Partial<LocalDraft>;
      return {
        listingId: String(row.listingId),
        version: typeof row.version === "number" ? row.version : 1,
        title: String(row.title ?? ""),
        description: String(row.description ?? ""),
        categoryId: row.categoryId ?? null,
        categoryName: row.categoryName ?? null,
        price: String(row.price ?? ""),
        condition: String(row.condition ?? "八成新"),
        campusCode: row.campusCode === "south" || row.campusCode === "north" ? row.campusCode : null,
        meetupSpotId: row.meetupSpotId ?? null,
        meetupNote: typeof row.meetupNote === "string" ? row.meetupNote : "",
        status: String(row.status ?? "draft"),
        feedback: String(row.feedback ?? "none"),
        feedbackMessage: row.feedbackMessage ?? null,
        media: Array.isArray(row.media) ? row.media : [],
        updatedAt: typeof row.updatedAt === "number" ? row.updatedAt : Date.now(),
      };
    } catch {
      return null;
    }
  }
  return {
    read,
    write(draft: LocalDraft) {
      storage.setStorageSync(LOCAL_DRAFT_KEY, draft);
    },
    clear() {
      storage.removeStorageSync(LOCAL_DRAFT_KEY);
    },
  };
}

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function asServerListingId(listingId?: string | null): string | undefined {
  if (!listingId) return undefined;
  return LISTING_ID_PATTERN.test(listingId) ? listingId : undefined;
}

export function newLocalId(prefix: "lst" | "med" | "cmsg", now = Date.now()): string {
  let time = now;
  const timeChars: string[] = [];
  for (let i = 0; i < 10; i += 1) {
    timeChars.push(CROCKFORD[time % 32]);
    time = Math.floor(time / 32);
  }
  let rand = "";
  for (let i = 0; i < 16; i += 1) rand += CROCKFORD[Math.floor(Math.random() * 32)];
  return `${prefix}_${timeChars.reverse().join("")}${rand}`;
}
