import { describe, expect, it, vi } from "vitest";

vi.mock("./mysql.js", () => ({ execSql: vi.fn() }));

import { createMysqlNotificationStore } from "./notifications.js";

describe("mysql notification store", () => {
  it("maps paged rows and keeps unread count actor-scoped", async () => {
    const runSql = vi
      .fn()
      .mockResolvedValueOnce({
        data: {
          executeResultList: [
            {
              id: "ntf_02",
              type: "message",
              entity_type: "chat",
              entity_id: "ctx_1",
              payload: JSON.stringify({ title: "新消息", body: "你好", count: 2 }),
              read_at: null,
              created_at: "2026-09-27 08:00:00.000",
            },
            {
              id: "ntf_01",
              type: "system",
              entity_type: "none",
              entity_id: "",
              payload: JSON.stringify({ title: "系统通知", body: "欢迎", count: 1 }),
              read_at: null,
              created_at: "2026-09-27 07:00:00.000",
            },
          ],
        },
      })
      .mockResolvedValueOnce({ data: { executeResultList: [{ n: 2 }] } });
    const store = createMysqlNotificationStore(runSql);
    await expect(store.list("usr_1", { limit: 1 })).resolves.toMatchObject({
      items: [
        {
          notificationId: "ntf_02",
          count: 2,
          target: { type: "chat", id: "ctx_1" },
        },
      ],
      nextCursor: "ntf_02",
    });
    await expect(store.countUnread("usr_1")).resolves.toBe(2);
    expect(runSql.mock.calls[0]?.[1]).toEqual(["usr_1", 2]);
    expect(runSql.mock.calls[1]?.[1]).toEqual(["usr_1"]);
  });

  it("marks only the actor-owned notification and reports affected rows", async () => {
    const runSql = vi.fn().mockResolvedValue({ data: { affectedRows: 1 } });
    const store = createMysqlNotificationStore(runSql);
    await expect(store.markRead("usr_1", "ntf_1")).resolves.toBe(1);
    expect(runSql).toHaveBeenCalledWith(expect.stringContaining("profile_id = ?"), [
      "ntf_1",
      "usr_1",
    ]);
  });
});
