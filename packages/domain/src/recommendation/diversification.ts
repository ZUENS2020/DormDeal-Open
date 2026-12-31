export type RankedCandidate<T> = {
  item: T;
  id: string;
  ownerId: string;
  categoryId: string | null;
  score: number;
  reasons: string[];
};

export function diversifyTopTwenty<T>(rows: RankedCandidate<T>[]): RankedCandidate<T>[] {
  const selected: RankedCandidate<T>[] = [];
  const deferred: RankedCandidate<T>[] = [];
  const owners = new Map<string, number>();
  const categories = new Map<string, number>();
  for (const row of rows) {
    if (selected.length >= 20) {
      deferred.push(row);
      continue;
    }
    const ownerCount = owners.get(row.ownerId) ?? 0;
    const categoryKey = row.categoryId ?? "__none__";
    const categoryCount = categories.get(categoryKey) ?? 0;
    if (ownerCount >= 2 || categoryCount >= 3) {
      deferred.push(row);
      continue;
    }
    selected.push(row);
    owners.set(row.ownerId, ownerCount + 1);
    categories.set(categoryKey, categoryCount + 1);
  }
  if (selected.length < 20) {
    selected.push(...deferred.splice(0, 20 - selected.length));
  }
  return [...selected, ...deferred];
}
