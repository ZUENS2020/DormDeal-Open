import { describe, expect, it, vi } from "vitest";

vi.mock("./mysql.js", () => ({ execSql: vi.fn() }));

import { createMysqlAdminOps } from "./admin-ops.js";

describe("admin moderation notification events", () => {
  it.each([
    { decision: "pass" as const, listingEvent: "listing.activated", appealStatus: "approved" },
    { decision: "reject" as const, listingEvent: "listing.blocked", appealStatus: "rejected" },
    {
      decision: "needs_edit" as const,
      listingEvent: "listing.needs_edit",
      appealStatus: "rejected",
    },
  ])(
    "emits listing and appeal result events for $decision decisions",
    async ({ decision, listingEvent, appealStatus }) => {
      const runSql = vi.fn(async (sql: string) => {
        if (sql.startsWith("SELECT * FROM listings")) {
          return [
            {
              id: "lst_1",
              seller_id: "usr_seller",
              school_id: "sch_xidian",
              campus_id: "cmp_xidian_south",
              meetup_spot_id: null,
              meetup_note: "宿舍楼下",
              category_id: "cat_daily",
              title: "台灯",
              description: "九成新",
              price: "20.00",
              item_condition: "九成新",
              status: "moderation_pending",
              version: 1,
              published_at: null,
              deleted_at: null,
              created_at: "2026-09-27T00:00:00.000Z",
              updated_at: "2026-09-27T00:00:00.000Z",
              feedback: "none",
              feedback_message: null,
            },
          ];
        }
        if (sql.startsWith("SELECT * FROM listing_media")) return [];
        if (sql.startsWith("SELECT version FROM listings")) return [{ version: 2 }];
        if (sql.startsWith("SELECT id, profile_id FROM listing_appeals")) {
          return [{ id: "apl_1", profile_id: "usr_seller" }];
        }
        return { affectedRows: 1 };
      });
      const ops = createMysqlAdminOps({ runSql });

      await expect(
        ops.decideContent("lst_1", decision, {
          actorId: "admin_1",
          role: "platform_admin",
          schoolId: null,
          requestId: "req_review",
          reason: "内容不符合校园交易规范",
        }),
      ).resolves.toEqual({ ok: true });

      const outboxParams = runSql.mock.calls
        .filter(([sql]) => String(sql).startsWith("INSERT INTO outbox_events"))
        .map(([, params]) => params as unknown[]);
      expect(outboxParams.map((params) => params[1])).toEqual([listingEvent, "appeal.resolved"]);
      expect(JSON.parse(String(outboxParams[1]?.[4]))).toMatchObject({
        profileId: "usr_seller",
        appealId: "apl_1",
        listingId: "lst_1",
        status: appealStatus,
      });
    },
  );
});
