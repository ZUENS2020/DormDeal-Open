import { RECOMMENDATION_ALGORITHM_VERSION } from "@dormdeal/contracts";
import { sha256Hex } from "@dormdeal/shared";

import { DAY_MS } from "./model.js";

export function timeDecay(weight: number, ageMs: number, halfLifeDays: number): number {
  if (weight <= 0) return 0;
  const age = Math.max(0, ageMs);
  return weight * 2 ** -(age / (halfLifeDays * DAY_MS));
}

export function normalizeVector(values: number[]): number[] {
  let squared = 0;
  for (const value of values) squared += value * value;
  const norm = Math.sqrt(squared);
  if (norm < 1e-9) return values.map(() => 0);
  return values.map((value) => value / norm);
}

export function weightedVector(
  dimension: number,
  items: Array<{ vector: number[]; weight: number }>,
): number[] | null {
  const total = new Array<number>(dimension).fill(0);
  let weightSum = 0;
  for (const item of items) {
    if (item.vector.length !== dimension || item.weight <= 0) continue;
    weightSum += item.weight;
    for (let index = 0; index < dimension; index += 1) {
      total[index] = (total[index] ?? 0) + (item.vector[index] ?? 0) * item.weight;
    }
  }
  return weightSum > 0 ? normalizeVector(total) : null;
}

export function weightedQuantile(
  values: Array<{ value: number; weight: number }>,
  quantile: number,
): number | null {
  const rows = values
    .filter((row) => Number.isFinite(row.value) && row.value > 0 && row.weight > 0)
    .sort((a, b) => a.value - b.value);
  const total = rows.reduce((sum, row) => sum + row.weight, 0);
  if (rows.length < 2 || total <= 0) return null;
  const threshold = total * quantile;
  let seen = 0;
  for (const row of rows) {
    seen += row.weight;
    if (seen >= threshold) return row.value;
  }
  return rows[rows.length - 1]?.value ?? null;
}

export function priceFit(candidatePrice: number | null, userMedian: number | null): number {
  if (!candidatePrice || candidatePrice <= 0 || !userMedian || userMedian <= 0) return 0.5;
  return Math.exp(-Math.abs(Math.log(candidatePrice / userMedian)) / 0.8);
}

export function stableExploration(input: {
  profileId: string;
  itemId: string;
  now: number;
  algorithmVersion?: string;
}): number {
  const day = Math.floor(input.now / DAY_MS);
  const hash = sha256Hex(
    `${input.profileId}\0${input.itemId}\0${day}\0${input.algorithmVersion ?? RECOMMENDATION_ALGORITHM_VERSION}`,
  );
  return Number.parseInt(hash.slice(0, 8), 16) / 0xffffffff;
}

export function numericPrice(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}
