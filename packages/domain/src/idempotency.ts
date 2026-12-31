export type IdempotencyRecord = {
  scope: string;
  actorId: string;
  key: string;
  requestHash: string;
  responseJson: string;
  expiresAt: number;
};

export type IdempotencyLookup =
  | { kind: "miss" }
  | { kind: "replay"; record: IdempotencyRecord }
  | { kind: "conflict" };

export class MemoryIdempotencyStore {
  private readonly rows = new Map<string, IdempotencyRecord>();

  private id(scope: string, actorId: string, key: string): string {
    return `${scope}|${actorId}|${key}`;
  }

  lookup(scope: string, actorId: string, key: string, requestHash: string, now: number): IdempotencyLookup {
    const current = this.rows.get(this.id(scope, actorId, key));
    if (!current || current.expiresAt <= now) return { kind: "miss" };
    if (current.requestHash !== requestHash) return { kind: "conflict" };
    return { kind: "replay", record: current };
  }

  put(record: IdempotencyRecord): void {
    this.rows.set(this.id(record.scope, record.actorId, record.key), record);
  }
}
