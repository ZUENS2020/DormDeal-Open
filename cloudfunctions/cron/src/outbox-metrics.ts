type OutboxMetricRow = { status?: unknown; n?: unknown; age_seconds?: unknown };

function rowsOf(value: unknown): OutboxMetricRow[] {
  if (Array.isArray(value)) return value as OutboxMetricRow[];
  if (value && typeof value === "object") {
    if ("data" in value) {
      const data = value.data;
      if (Array.isArray(data)) return data as OutboxMetricRow[];
      if (
        data &&
        typeof data === "object" &&
        "executeResultList" in data &&
        Array.isArray(data.executeResultList)
      ) {
        return data.executeResultList as OutboxMetricRow[];
      }
    }
    if ("executeResultList" in value && Array.isArray(value.executeResultList)) {
      return value.executeResultList as OutboxMetricRow[];
    }
    if ("n" in value || "age_seconds" in value || "status" in value) {
      return [value as OutboxMetricRow];
    }
  }
  return [];
}

export function numberOf(value: unknown): number {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) && number >= 0 ? number : 0;
}

function sumRows(value: unknown, include: (status: unknown) => boolean): number {
  return rowsOf(value).reduce(
    (total, row) => (include(row.status) ? total + numberOf(row.n) : total),
    0,
  );
}

export function extractQueueDepth(value: unknown): number {
  return sumRows(value, (status) => status !== "dead_letter");
}

export function extractDeadLetterCount(value: unknown): number {
  return rowsOf(value).reduce((total, row) => {
    if (row.status && row.status !== "dead_letter") return total;
    return total + numberOf(row.n);
  }, 0);
}

export function extractOutboxMetrics(
  depthValue: unknown,
  deadLetterValue?: unknown,
): { depth: number; deadLetter: number } {
  return {
    depth: extractQueueDepth(depthValue),
    deadLetter:
      deadLetterValue === undefined
        ? extractDeadLetterCount(depthValue)
        : extractDeadLetterCount(deadLetterValue),
  };
}

export function oldestOutboxAge(value: unknown): number {
  const rows = rowsOf(value).filter((row) => row.status !== "dead_letter");
  return numberOf(rows[0]?.age_seconds);
}
