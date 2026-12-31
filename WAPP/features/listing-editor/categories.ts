/** Demo-flow / AI labels → catalog category ids used by draft create/update. */
export const CATEGORY_IDS: Record<string, string> = {
  数码: "cat_digital",
  教材书籍: "cat_books",
  课本: "cat_books",
  日用: "cat_daily",
  生活: "cat_daily",
  服饰: "cat_apparel",
  美妆护理: "cat_beauty",
  其他: "cat_other",
};

const CATEGORY_ID_TO_LABEL: Record<string, string> = {
  cat_digital: "数码",
  cat_books: "教材书籍",
  cat_daily: "日用",
  cat_apparel: "服饰",
  cat_beauty: "美妆护理",
  cat_other: "其他",
};

export function categoryIdFromLabel(label: string): string {
  return CATEGORY_IDS[label] || "cat_other";
}

export function categoryLabelFromSuggestion(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (CATEGORY_IDS[trimmed]) return trimmed;
  if (CATEGORY_ID_TO_LABEL[trimmed]) return CATEGORY_ID_TO_LABEL[trimmed];
  // Fuzzy: suggestion contains a known label
  for (const label of Object.keys(CATEGORY_IDS)) {
    if (trimmed.includes(label)) return label;
  }
  return undefined;
}
