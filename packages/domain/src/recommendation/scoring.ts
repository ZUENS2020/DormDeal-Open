import { cosineSimilarity } from "@dormdeal/contracts";

import type { ListingSnapshot } from "../listing.js";
import type { WantedSnapshot } from "../wanted.js";
import { numericPrice } from "./math.js";
import { DAY_MS } from "./model.js";

function normalizedBlend(parts: Array<{ value: number | null; weight: number }>): number | null {
  let total = 0;
  let weights = 0;
  for (const part of parts) {
    if (part.value === null || !Number.isFinite(part.value)) continue;
    total += Math.max(0, Math.min(1, part.value)) * part.weight;
    weights += part.weight;
  }
  return weights > 0 ? total / weights : null;
}

export function wantedMaxSimilarity(candidate: number[], wantedVectors: number[][]): number | null {
  if (!wantedVectors.length) return null;
  return Math.max(
    ...wantedVectors.map((vector) => Math.max(0, cosineSimilarity(candidate, vector))),
  );
}

export function demandSemantic(input: {
  candidate: number[];
  wantedVectors: number[][];
  short: number[] | null;
  long: number[] | null;
}): number | null {
  const wantedMax = wantedMaxSimilarity(input.candidate, input.wantedVectors);
  const short = input.short ? Math.max(0, cosineSimilarity(input.candidate, input.short)) : null;
  const long = input.long ? Math.max(0, cosineSimilarity(input.candidate, input.long)) : null;
  return input.wantedVectors.length
    ? normalizedBlend([
        { value: wantedMax, weight: 0.55 },
        { value: short, weight: 0.3 },
        { value: long, weight: 0.15 },
      ])
    : normalizedBlend([
        { value: short, weight: 0.7 },
        { value: long, weight: 0.3 },
      ]);
}

export function listingQuality(item: ListingSnapshot): number {
  let score = 0.25;
  if (item.media.length) score += 0.25;
  if (item.description.trim().length >= 30) score += 0.2;
  if (item.categoryId) score += 0.1;
  if (item.condition) score += 0.1;
  if (numericPrice(item.price)) score += 0.1;
  return Math.min(1, score);
}

export function wantedQuality(item: WantedSnapshot): number {
  let score = 0.3;
  if (item.media.length) score += 0.2;
  if (item.rawText.trim().length >= 20) score += 0.2;
  if (item.categoryId) score += 0.15;
  if (numericPrice(item.maxPrice)) score += 0.15;
  return Math.min(1, score);
}

export function freshness(at: number | null, now: number): number {
  if (!at) return 0;
  return 2 ** -(Math.max(0, now - at) / (5 * DAY_MS));
}

export function recommendationReasons(input: {
  plaza: "sell" | "want";
  wantedSimilarity: number | null;
  shortSimilarity: number | null;
  longSimilarity: number | null;
  supplySimilarity: number | null;
  price: number;
  fresh: number;
}): string[] {
  const reasons: Array<{ text: string; strength: number }> = [];
  if (input.plaza === "sell") {
    if ((input.wantedSimilarity ?? 0) >= 0.16) {
      reasons.push({ text: "符合你的求购", strength: input.wantedSimilarity ?? 0 });
    }
    if ((input.shortSimilarity ?? 0) >= 0.16) {
      reasons.push({ text: "贴合近期关注", strength: input.shortSimilarity ?? 0 });
    }
    if ((input.longSimilarity ?? 0) >= 0.16) {
      reasons.push({ text: "符合长期偏好", strength: input.longSimilarity ?? 0 });
    }
  } else if ((input.supplySimilarity ?? 0) >= 0.16) {
    reasons.push({ text: "匹配你发布的物品", strength: input.supplySimilarity ?? 0 });
  }
  if (input.price >= 0.75) reasons.push({ text: "价格更合适", strength: input.price });
  if (input.fresh >= 0.8) reasons.push({ text: "刚刚发布", strength: input.fresh });
  reasons.sort((a, b) => b.strength - a.strength);
  return (reasons.length ? reasons : [{ text: "为你探索", strength: 0 }])
    .slice(0, 3)
    .map((row) => row.text);
}
