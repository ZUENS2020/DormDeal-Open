/** Offline campus embedding: concept axes + hashed character n-grams. Not substring matching. */

export const CAMPUS_EMBEDDING_MODEL = "dormdeal-campus-hash-v1";
export const CAMPUS_EMBEDDING_DIM = 256;

const CONCEPT_AXES: readonly (readonly string[])[] = [
  ["充电", "充电宝", "电源", "快充", "移动电源", "mah", "插头"],
  ["鼠标", "键盘", "耳机", "外设", "蓝牙", "无线"],
  ["教材", "课本", "高数", "模电", "信号", "考研", "词汇", "笔记", "线性"],
  ["宿舍", "寝室", "水壶", "吹风", "折叠桌", "床", "热水"],
  ["树莓派", "嵌入式", "示波器", "实验箱", "探头", "逻辑分析"],
  ["自行车", "骑行", "代步", "折叠"],
];

function fnv1a(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function l2normalize(values: number[]): number[] {
  let sum = 0;
  for (const value of values) sum += value * value;
  const norm = Math.sqrt(sum);
  if (norm < 1e-9) return values;
  return values.map((value) => value / norm);
}

export function normalizeSearchText(text: string): string {
  return text.normalize("NFKC").trim().toLocaleLowerCase().replace(/\s+/g, " ");
}

export function embedCampusText(text: string): number[] {
  const vec = new Array<number>(CAMPUS_EMBEDDING_DIM).fill(0);
  const normalized = normalizeSearchText(text);
  if (!normalized) return vec;
  for (let n = 2; n <= 3; n += 1) {
    for (let i = 0; i + n <= normalized.length; i += 1) {
      const gram = normalized.slice(i, i + n);
      if (!gram.trim()) continue;
      const hashed = fnv1a(gram);
      const index = hashed % CAMPUS_EMBEDDING_DIM;
      vec[index] += hashed & 1 ? 1 : -1;
    }
  }
  for (let axis = 0; axis < CONCEPT_AXES.length; axis += 1) {
    for (const term of CONCEPT_AXES[axis] ?? []) {
      if (normalized.includes(term)) vec[axis] += 4;
    }
  }
  return l2normalize(vec);
}

export function cosineSimilarity(left: number[], right: number[]): number {
  const len = Math.min(left.length, right.length);
  if (len === 0) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let i = 0; i < len; i += 1) {
    const a = left[i] ?? 0;
    const b = right[i] ?? 0;
    dot += a * b;
    leftNorm += a * a;
    rightNorm += b * b;
  }
  const denom = Math.sqrt(leftNorm) * Math.sqrt(rightNorm);
  return denom < 1e-9 ? 0 : dot / denom;
}

export function listingSearchDocument(input: {
  title: string;
  description: string;
  categoryName?: string | null;
  condition?: string | null;
  price?: string | null;
  priceLabel?: string | null;
  campusName?: string | null;
  meetupName?: string | null;
}): string {
  const priceText = (() => {
    const raw = (input.priceLabel || input.price || "").trim();
    if (!raw) return null;
    if (/^预算|^¥|^￥/.test(raw)) return raw;
    return `¥${raw}`;
  })();
  return [
    input.title,
    input.description,
    input.categoryName,
    input.condition,
    priceText,
    input.campusName,
    input.meetupName,
  ]
    .filter((part) => Boolean(part && String(part).trim()))
    .join("\n");
}

export type RankedHit<T> = { item: T; score: number };

export function rankByCampusEmbedding<T>(
  query: string,
  items: Array<{ item: T; text: string; vector?: number[] }>,
): RankedHit<T>[] {
  const queryVec = embedCampusText(query);
  return items
    .map((row) => ({
      item: row.item,
      score: cosineSimilarity(queryVec, row.vector ?? embedCampusText(row.text)),
    }))
    .sort((a, b) => b.score - a.score || 0);
}
