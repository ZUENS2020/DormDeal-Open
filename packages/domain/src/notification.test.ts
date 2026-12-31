import { describe, expect, it } from "vitest";

import { MemoryNotificationStore, listNotifications, readNotifications } from "./notification.js";

function item(id: string, createdAt: string) {
  return {
    notificationId: id,
    kind: "system" as const,
    title: "系统通知",
    body: "测试通知",
    count: 1,
    target: { type: "none" as const, id: null },
    readAt: null,
    createdAt,
  };
}

describe("notification service", () => {
  it("keeps unread count aligned with paged list and idempotent bulk read", async () => {
    const store = new MemoryNotificationStore();
    store.seed(item("ntf_old", "2026-09-26T00:00:00.000Z"));
    store.seed(item("ntf_new", "2026-09-27T00:00:00.000Z"));

    const first = await listNotifications(store, "usr_1", { limit: 1 });
    expect(first).toMatchObject({
      items: [{ notificationId: "ntf_new" }],
      nextCursor: "ntf_new",
      unreadCount: 2,
    });

    await expect(readNotifications(store, "usr_1", { all: true })).resolves.toEqual({
      updated: 2,
      unreadCount: 0,
    });
    await expect(readNotifications(store, "usr_1", { all: true })).resolves.toEqual({
      updated: 0,
      unreadCount: 0,
    });
  });
});
