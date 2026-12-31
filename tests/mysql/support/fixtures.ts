import { randomUUID } from "node:crypto";

export type SqlExecutor = (sql: string, params?: unknown[]) => Promise<unknown>;

export function fixtureId(prefix: string): string {
  return `${prefix}_${randomUUID().replaceAll("-", "")}`.slice(0, 32);
}

export interface MarketplaceFixture {
  schoolId: string;
  campusId: string;
  categoryId: string;
  sellerId: string;
  buyerId: string;
  listingId: string;
}

export async function createMarketplaceFixture(
  execute: SqlExecutor,
  overrides: Partial<MarketplaceFixture> = {},
): Promise<MarketplaceFixture> {
  const fixture: MarketplaceFixture = {
    schoolId: fixtureId("school"),
    campusId: fixtureId("campus"),
    categoryId: fixtureId("category"),
    sellerId: fixtureId("seller"),
    buyerId: fixtureId("buyer"),
    listingId: fixtureId("listing"),
    ...overrides,
  };

  await execute("INSERT INTO schools (id, code, name, status) VALUES (?, ?, ?, 'active')", [
    fixture.schoolId,
    fixture.schoolId,
    "DOR-43 School",
  ]);
  await execute("INSERT INTO campuses (id, school_id, code, name) VALUES (?, ?, ?, ?)", [
    fixture.campusId,
    fixture.schoolId,
    fixture.campusId,
    "DOR-43 Campus",
  ]);
  await execute(
    "INSERT INTO categories (id, code, name, status, sort_order) VALUES (?, ?, ?, 'active', 0)",
    [fixture.categoryId, fixture.categoryId, "DOR-43 Category"],
  );
  await execute(
    "INSERT INTO profiles (id, status, nickname) VALUES (?, 'active', ?), (?, 'active', ?)",
    [fixture.sellerId, "Seller", fixture.buyerId, "Buyer"],
  );
  await execute(
    `INSERT INTO listings
      (id, seller_id, school_id, campus_id, category_id, title, price, status, version)
     VALUES (?, ?, ?, ?, ?, 'DOR-43 listing', 123.45, 'active', 1)`,
    [fixture.listingId, fixture.sellerId, fixture.schoolId, fixture.campusId, fixture.categoryId],
  );
  return fixture;
}

export async function createImContextFixture(
  execute: SqlExecutor,
  fixture: MarketplaceFixture,
  contextId = fixtureId("context"),
): Promise<string> {
  await execute(
    `INSERT INTO im_contexts
      (id, conversation_key, listing_id, buyer_id, seller_id, status, deal_id)
     VALUES (?, ?, ?, ?, ?, 'open', '')`,
    [
      contextId,
      `listing:${fixture.listingId}:buyer:${fixture.buyerId}`,
      fixture.listingId,
      fixture.buyerId,
      fixture.sellerId,
    ],
  );
  return contextId;
}

export async function createOutboxFixture(
  execute: SqlExecutor,
  overrides: { id?: string; status?: string; availableAt?: Date } = {},
): Promise<string> {
  const id = overrides.id ?? fixtureId("outbox");
  await execute(
    `INSERT INTO outbox_events
      (id, event_type, aggregate_type, aggregate_id, payload, status, available_at)
     VALUES (?, 'dor43.test', 'test', ?, ?, ?, ?)`,
    [
      id,
      id,
      JSON.stringify({ id }),
      overrides.status ?? "pending",
      overrides.availableAt ?? new Date(),
    ],
  );
  return id;
}
