import { describe, expect, it } from "vitest";

import { NotificationListViewSchema, NotificationReadInputSchema } from "./notification.js";

describe("notification contracts", () => {
  it("accepts single and bulk read commands", () => {
    expect(NotificationReadInputSchema.parse({ notificationId: "ntf_01" })).toEqual({
      notificationId: "ntf_01",
    });
    expect(NotificationReadInputSchema.parse({ all: true })).toEqual({ all: true });
    expect(NotificationReadInputSchema.safeParse({ all: false }).success).toBe(false);
  });

  it("rejects client-only or sensitive fields from list items", () => {
    const parsed = NotificationListViewSchema.parse({
      items: [
        {
          notificationId: "ntf_01",
          kind: "deal",
          title: "交易已锁定",
          body: "请按约定完成面交。",
          count: 1,
          target: { type: "listing", id: "lst_01" },
          readAt: null,
          createdAt: "2026-09-27T00:00:00.000Z",
          openid: "must-not-leak",
        },
      ],
      nextCursor: null,
      unreadCount: 1,
    });
    expect(parsed.items[0]).not.toHaveProperty("openid");
  });
});
