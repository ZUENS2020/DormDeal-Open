import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, inject, it, vi } from "vitest";

import { applyMigrations } from "./support/database.js";
import { createMysqlTestClient } from "./support/client.js";

describe("MySQL migration runner", () => {
  it("reports the migration filename when SQL fails", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "dormdeal-migration-"));
    const query = vi.fn().mockRejectedValue(new Error("syntax error"));
    await writeFile(path.join(directory, "99999999999999_invalid.sql"), "INVALID SQL;");

    try {
      await expect(applyMigrations({ query }, directory)).rejects.toThrow(
        /99999999999999_invalid\.sql/,
      );
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("applies the full schema with critical constraints and indexes", async () => {
    const databaseName = inject("mysqlDatabase");
    const client = createMysqlTestClient(databaseName);
    try {
      const [tableResult] = await client.query(
        "SELECT table_name FROM information_schema.tables WHERE table_schema = ? AND table_name IN ('deals', 'im_contexts', 'chat_messages', 'favorites', 'interactions', 'outbox_events')",
        [databaseName],
      );
      const tables = (tableResult as Array<{ TABLE_NAME: string }>).map((row) => row.TABLE_NAME);
      expect(new Set(tables)).toEqual(
        new Set([
          "deals",
          "im_contexts",
          "chat_messages",
          "favorites",
          "interactions",
          "outbox_events",
        ]),
      );

      const [constraintResult] = await client.query(
        "SELECT constraint_name, constraint_type FROM information_schema.table_constraints WHERE constraint_schema = ? AND constraint_name IN ('uq_chat_sender_client', 'fk_chat_sender', 'chk_outbox_status')",
        [databaseName],
      );
      const constraints = new Map(
        (constraintResult as Array<{ CONSTRAINT_NAME: string; CONSTRAINT_TYPE: string }>).map(
          (row) => [row.CONSTRAINT_NAME, row.CONSTRAINT_TYPE],
        ),
      );
      expect(constraints).toEqual(
        new Map([
          ["uq_chat_sender_client", "UNIQUE"],
          ["fk_chat_sender", "FOREIGN KEY"],
          ["chk_outbox_status", "CHECK"],
        ]),
      );

      const [indexResult] = await client.query(
        "SELECT index_name FROM information_schema.statistics WHERE table_schema = ? AND table_name = 'outbox_events' AND index_name IN ('PRIMARY', 'idx_outbox_queue', 'idx_outbox_locked')",
        [databaseName],
      );
      const indexes = (indexResult as Array<{ INDEX_NAME: string }>).map((row) => row.INDEX_NAME);
      expect(new Set(indexes)).toEqual(
        new Set(["PRIMARY", "idx_outbox_queue", "idx_outbox_locked"]),
      );
      const [offerIndexes] = await client.query(
        "SELECT table_name, index_name, column_name, seq_in_index FROM information_schema.statistics WHERE table_schema = ? AND index_name IN ('idx_offers_status_expires', 'idx_deals_accepted_offer') ORDER BY table_name, index_name, seq_in_index",
        [databaseName],
      );
      expect(offerIndexes).toEqual([
        expect.objectContaining({ TABLE_NAME: "deals", INDEX_NAME: "idx_deals_accepted_offer", COLUMN_NAME: "accepted_offer_id", SEQ_IN_INDEX: 1 }),
        expect.objectContaining({ TABLE_NAME: "offers", INDEX_NAME: "idx_offers_status_expires", COLUMN_NAME: "status", SEQ_IN_INDEX: 1 }),
        expect.objectContaining({ TABLE_NAME: "offers", INDEX_NAME: "idx_offers_status_expires", COLUMN_NAME: "expires_at", SEQ_IN_INDEX: 2 }),
      ]);
    } finally {
      await client.end();
    }
  });
});
