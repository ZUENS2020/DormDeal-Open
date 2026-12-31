import { describe, expect, it, vi } from "vitest";

vi.mock("./mysql.js", () => ({ execSql: vi.fn() }));

import {
  deliverInAppNotification,
  deliverNotificationsWithoutBlocking,
  notificationsForEvent,
} from "./notification-delivery.js";

describe("notification delivery", () => {
  it("uses centralized templates and aggregates chat events", () => {
    expect(
      notificationsForEvent("evt_1", "chat.message.created", "ctx_1", {
        contextId: "ctx_1",
        peerUserId: "usr_peer",
        kind: "text",
        body: "  你好   在吗  ",
      }),
    ).toEqual([
      expect.objectContaining({
        recipientId: "usr_peer",
        kind: "message",
        body: "你好 在吗",
        aggregate: true,
        target: { type: "chat", id: "ctx_1" },
      }),
    ]);
  });

  it("covers the frozen event template families", () => {
    const cases = [
      ["match.created", { recipientId: "usr_1", listingId: "lst_1" }, "match"],
      ["offer.accepted", { recipientId: "usr_1", listingId: "lst_1" }, "offer"],
      ["deal.completed", { profileId: "usr_1", listingId: "lst_1" }, "deal"],
      ["campus_verification.approved", { profileId: "usr_1" }, "verification"],
      ["listing.blocked", { profileId: "usr_1", listingId: "lst_1" }, "moderation"],
      ["appeal.resolved", { profileId: "usr_1", appealId: "apl_1" }, "appeal"],
      ["system.announcement", { profileId: "usr_1" }, "system"],
    ] as const;
    for (const [eventType, payload, kind] of cases) {
      expect(notificationsForEvent("evt_1", eventType, "agg_1", payload)[0]?.kind).toBe(kind);
    }
  });

  it("deduplicates the same channel, recipient and event before aggregation", async () => {
    const runSql = vi
      .fn()
      .mockResolvedValueOnce({ affectedRows: 1 })
      .mockResolvedValueOnce({ affectedRows: 1 })
      .mockResolvedValueOnce({ affectedRows: 1 })
      .mockResolvedValueOnce({ affectedRows: 1 })
      .mockResolvedValueOnce({ affectedRows: 1 })
      .mockResolvedValueOnce({ affectedRows: 0 })
      .mockResolvedValueOnce([{ status: "sent" }]);
    const request = {
      eventId: "evt_1",
      recipientId: "usr_peer",
      kind: "message" as const,
      title: "新消息",
      body: "你好",
      target: { type: "chat" as const, id: "ctx_1" },
      aggregate: true,
    };
    await expect(deliverInAppNotification(request, runSql)).resolves.toBe("aggregated");
    await expect(deliverInAppNotification(request, runSql)).resolves.toBe("duplicate");
    expect(runSql).toHaveBeenCalledTimes(7);
  });

  it("resumes an aggregate whose delivery marker was written before the payload update failed", async () => {
    const runSql = vi
      .fn()
      .mockResolvedValueOnce({ affectedRows: 1 })
      .mockResolvedValueOnce({ affectedRows: 1 })
      .mockRejectedValueOnce(new Error("aggregate_update_failed"))
      .mockResolvedValueOnce({ affectedRows: 0 })
      .mockResolvedValueOnce({ affectedRows: 0 })
      .mockResolvedValueOnce([{ status: "pending" }])
      .mockResolvedValueOnce({ affectedRows: 1 })
      .mockResolvedValueOnce({ affectedRows: 1 });
    const request = {
      eventId: "evt_partial",
      recipientId: "usr_peer",
      kind: "message" as const,
      title: "新消息",
      body: "可恢复预览",
      target: { type: "chat" as const, id: "ctx_1" },
      aggregate: true,
    };

    await expect(deliverInAppNotification(request, runSql)).rejects.toThrow(
      "aggregate_update_failed",
    );
    await expect(deliverInAppNotification(request, runSql)).resolves.toBe("aggregated");

    const aggregateUpdates = runSql.mock.calls.filter(([sql]) =>
      String(sql).startsWith("UPDATE notifications SET payload"),
    );
    expect(aggregateUpdates).toHaveLength(2);
    expect(String(aggregateUpdates[1]?.[0])).toContain("SELECT COUNT(*)");
  });

  it("defers a failed notification without blocking the original event consumer", async () => {
    const deliver = vi.fn().mockRejectedValue(new Error("notification_sql_failed"));
    const runSql = vi.fn().mockResolvedValue({ affectedRows: 1 });
    const onFailure = vi.fn();
    const businessSideEffect = vi.fn();

    await expect(
      deliverNotificationsWithoutBlocking(
        "evt_source",
        "chat.message.created",
        "ctx_1",
        { peerUserId: "usr_peer", body: "你好" },
        { deliver, runSql, onFailure },
      ),
    ).resolves.toBe("deferred");
    businessSideEffect();

    expect(businessSideEffect).toHaveBeenCalledOnce();
    expect(onFailure).toHaveBeenCalledWith(expect.any(Error));
    expect(runSql.mock.calls[0]?.[1]?.[1]).toBe("notification.delivery.retry");
    expect(String(runSql.mock.calls[0]?.[1]?.[4])).toContain('"sourceEventId":"evt_source"');
  });

  it("keeps the source event retryable when the retry event cannot be persisted", async () => {
    const deliveryError = new Error("notification_sql_failed");
    const retryError = new Error("outbox_insert_failed");
    const onFailure = vi.fn();

    await expect(
      deliverNotificationsWithoutBlocking(
        "evt_source",
        "chat.message.created",
        "ctx_1",
        { peerUserId: "usr_peer", body: "你好" },
        {
          deliver: vi.fn().mockRejectedValue(deliveryError),
          runSql: vi.fn().mockRejectedValue(retryError),
          onFailure,
        },
      ),
    ).rejects.toThrow("outbox_insert_failed");

    expect(onFailure).toHaveBeenNthCalledWith(1, deliveryError);
    expect(onFailure).toHaveBeenNthCalledWith(2, retryError);
  });
});
