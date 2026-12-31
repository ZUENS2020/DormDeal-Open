import { afterAll, describe, expect, inject, it, vi } from "vitest";

vi.mock("../../cloudfunctions/runtime/mysql.js", () => ({ execSql: vi.fn() }));

import { sendMessage } from "@dormdeal/domain";
import { createMysqlImDealStore } from "../../cloudfunctions/runtime/im-deal.js";
import { createMysqlListingStore } from "../../cloudfunctions/runtime/listings.js";
import { sqlField, sqlRows } from "../../cloudfunctions/runtime/sql-result.js";
import { createMysqlTestClient, createSqlExecutor } from "./support/client.js";
import { createImContextFixture, createMarketplaceFixture, fixtureId } from "./support/fixtures.js";
import { createRaceBarrier } from "./support/race.js";

const pool = createMysqlTestClient(inject("mysqlDatabase"));
const execute = createSqlExecutor(pool);
const store = createMysqlImDealStore(execute);
const listings = createMysqlListingStore(execute);

afterAll(async () => pool.end());

describe("IM client message idempotency on real MySQL", () => {
  it("resolves concurrent duplicates to one durable message and outbox event", async () => {
    for (let iteration = 0; iteration < 5; iteration += 1) {
      const fixture = await createMarketplaceFixture(execute);
      const contextId = await createImContextFixture(execute, fixture);
      const clientMessageId = fixtureId("client");
      const barrier = createRaceBarrier(2);
      const send = async () => {
        await barrier.arrive();
        return sendMessage(store, listings, {
          actorId: fixture.buyerId,
          contextId,
          clientMessageId,
          body: "same logical message",
          now: Date.now(),
        });
      };

      const results = await Promise.all([send(), send()]);
      expect(results.every((result) => result.ok)).toBe(true);
      if (!results[0]!.ok || !results[1]!.ok) throw new Error("send failed");
      expect(results[0]!.data.message.messageId).toBe(results[1]!.data.message.messageId);
      expect(results.map((result) => result.data.deduplicated).sort()).toEqual([false, true]);

      const messages = sqlRows(
        await execute("SELECT * FROM chat_messages WHERE sender_id = ? AND client_message_id = ?", [
          fixture.buyerId,
          clientMessageId,
        ]),
      );
      expect(messages).toHaveLength(1);
      const outbox = sqlRows(
        await execute(
          "SELECT * FROM outbox_events WHERE event_type = 'chat.message.created' AND JSON_UNQUOTE(JSON_EXTRACT(payload, '$.messageId')) = ?",
          [results[0]!.data.message.messageId],
        ),
      );
      expect(outbox).toHaveLength(1);
    }
  });

  it("scopes client IDs by sender and maps media fields", async () => {
    const fixture = await createMarketplaceFixture(execute);
    const contextId = await createImContextFixture(execute, fixture);
    const clientMessageId = fixtureId("shared");
    const mediaPath = `chat/${contextId}/proof.png`;

    const [buyer, seller] = await Promise.all([
      sendMessage(store, listings, {
        actorId: fixture.buyerId,
        contextId,
        clientMessageId,
        kind: "image",
        mediaPath,
        mediaName: "proof.png",
        mediaBytes: 4096,
        mime: "image/png",
        now: Date.now(),
      }),
      sendMessage(store, listings, {
        actorId: fixture.sellerId,
        contextId,
        clientMessageId,
        body: "same client ID, different sender",
        now: Date.now(),
      }),
    ]);

    expect(buyer.ok).toBe(true);
    expect(seller.ok).toBe(true);
    const rows = sqlRows(
      await execute("SELECT * FROM chat_messages WHERE client_message_id = ?", [clientMessageId]),
    );
    expect(rows).toHaveLength(2);
    const image = rows.find((row) => sqlField(row, "kind") === "image");
    expect(image).toMatchObject({
      media_path: mediaPath,
      media_name: "proof.png",
      media_bytes: 4096,
      mime: "image/png",
    });
  });
});
