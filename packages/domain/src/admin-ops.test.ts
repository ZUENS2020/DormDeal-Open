import { describe, expect, it } from "vitest";

import { MemoryAdminOps, parseAdminListQuery, parseReason } from "./admin-ops.js";

describe("admin ops helpers", () => {
  it("requires an 8-character reason", () => {
    expect(parseReason({ reason: "short" })).toBeNull();
    expect(parseReason({ reason: "looks-ok-now" })).toBe("looks-ok-now");
  });

  it("reads whitelist filters from the query string", () => {
    const query = parseAdminListQuery(
      new URLSearchParams("status=pending&limit=10&hack=1"),
      "/v1/moderation/content",
    );
    expect(query).toMatchObject({ limit: 10, filters: { status: "pending" } });
    expect(query.filters.hack).toBeUndefined();
  });

  it("pages and decides content in memory", async () => {
    const ops = new MemoryAdminOps();
    ops.content.push({
      id: "lst_1",
      kind: "listing",
      title: "显示器",
      status: "moderation_pending",
      feedback: "manual_review",
      price: "200",
      schoolId: "sch_xidian",
      ownerId: "usr_1",
      createdAt: "2026-09-17T00:00:00.000Z",
    });
    const listed = await ops.listContent({ limit: 20, filters: { status: "pending" }, sort: "created_at" }, null);
    expect(listed.items).toHaveLength(1);
    const decided = await ops.decideContent("lst_1", "pass", {
      actorId: "admin_ok",
      role: "platform_admin",
      schoolId: null,
      requestId: "r1",
      reason: "manual-pass-ok",
    });
    expect(decided).toEqual({ ok: true });
    expect(ops.content[0]?.status).toBe("active");
  });

  it("filters chat threads by listing, user, and keyword", async () => {
    const query = parseAdminListQuery(
      new URLSearchParams("listingId=lst_1&userId=usr_buyer&q=显示器"),
      "/v1/chats",
    );
    expect(query.filters).toEqual({ listingId: "lst_1", userId: "usr_buyer", q: "显示器" });

    const ops = new MemoryAdminOps();
    ops.chats.push(
      {
        id: "imc_1",
        kind: "listing",
        listingId: "lst_1",
        wantedId: null,
        title: "显示器",
        subjectStatus: "active",
        buyerId: "usr_buyer",
        sellerId: "usr_seller",
        schoolId: "sch_xidian",
        locked: false,
        createdAt: "2026-09-17T00:00:00.000Z",
      },
      {
        id: "imc_2",
        kind: "wanted",
        listingId: null,
        wantedId: "wan_1",
        title: "求购台灯",
        subjectStatus: "active",
        buyerId: "usr_other",
        sellerId: "usr_seller",
        schoolId: "sch_xidian",
        locked: false,
        createdAt: "2026-09-16T00:00:00.000Z",
      },
    );
    ops.chatMessages.imc_1 = [
      {
        messageId: "im_1",
        senderId: "usr_buyer",
        body: "还在吗",
        createdAt: "2026-09-17T01:00:00.000Z",
        source: "im",
      },
    ];
    const listed = await ops.listChats(query, null);
    expect(listed.items.map((item) => item.id)).toEqual(["imc_1"]);
    const messages = await ops.getChatMessages("imc_1", null);
    expect(messages?.items).toHaveLength(1);
  });
});
