import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ apiRequest: vi.fn() }));

vi.mock("../services/runtime", () => ({
  api: { request: mocks.apiRequest },
}));

import {
  listNotifications,
  readAllNotifications,
  readNotification,
} from "../services/notification-gateway";

describe("notification gateway", () => {
  beforeEach(() => mocks.apiRequest.mockReset());

  it("uses stable actions for list, single read and bulk read", async () => {
    mocks.apiRequest.mockResolvedValue({});
    await listNotifications({ limit: 20 });
    await readNotification("ntf_01");
    await readAllNotifications();
    expect(mocks.apiRequest.mock.calls.map(([action, input]) => [action, input])).toEqual([
      ["notification.list", { limit: 20 }],
      ["notification.read", { notificationId: "ntf_01" }],
      ["notification.read", { all: true }],
    ]);
  });
});
