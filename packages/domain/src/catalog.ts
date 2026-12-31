export const PILOT_SCHOOL_ID = "sch_xidian";
export const PILOT_SCHOOL_NAME = "西安电子科技大学";

export const LISTING_CATEGORIES = [
  { id: "cat_digital", code: "digital", name: "数码" },
  { id: "cat_books", code: "books", name: "教材书籍" },
  { id: "cat_daily", code: "daily", name: "日用" },
  { id: "cat_apparel", code: "apparel", name: "服饰" },
  { id: "cat_beauty", code: "beauty", name: "美妆护理" },
  { id: "cat_other", code: "other", name: "其他" },
] as const;

export const PILOT_CAMPUSES = {
  south: { id: "cmp_xidian_south", code: "south", name: "南校区" },
  north: { id: "cmp_xidian_north", code: "north", name: "北校区" },
} as const;

export type PilotCampusCode = keyof typeof PILOT_CAMPUSES;

const CATEGORY_BY_ID = new Map<string, (typeof LISTING_CATEGORIES)[number]>(
  LISTING_CATEGORIES.map((item) => [item.id, item]),
);

export function categoryById(id: string | null | undefined) {
  if (!id) return null;
  return CATEGORY_BY_ID.get(id) ?? null;
}

export function campusByCode(code: string | null | undefined) {
  if (!code) return null;
  if (code === "south" || code === "north") return PILOT_CAMPUSES[code];
  return null;
}

export function campusCodeById(id: string | null | undefined): PilotCampusCode | null {
  if (!id) return null;
  if (id === PILOT_CAMPUSES.south.id) return "south";
  if (id === PILOT_CAMPUSES.north.id) return "north";
  return null;
}

export const DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const UPLOAD_SESSION_TTL_MS = 10 * 60 * 1000;
export const MAX_LISTING_MEDIA = 9;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
