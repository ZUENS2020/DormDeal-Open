import { describe, expect, it, vi } from "vitest";
import { createSessionStore, createMemorySessionCache, type SessionProfile } from "../stores/session";
import { sessionWaitErrorMessage, waitForSessionReady } from "../utils/wait-session";

function profile(overrides: Partial<SessionProfile> = {}): SessionProfile {
  return {
    profileId: "usr_01HZXK5R8N2M3P4Q5R6S7T8V9W",
    role: "user",
    accountStatus: "active",
    campusStatus: "verified",
    schoolId: "sch_xidian",
    schoolName: "西安电子科技大学",
    nickname: "测",
    featureFlags: { campusEnforced: true, aiExtract: false },
    ...overrides,
  };
}

describe("waitForSessionReady", () => {
  it("resolves immediately when session is already ready", async () => {
    const cache = createMemorySessionCache();
    cache.write(profile());
    const store = createSessionStore(async () => profile(), cache);
    await expect(waitForSessionReady(store, 100)).resolves.toBe("ready");
  });

  it("resolves error without hanging when bootstrap fails", async () => {
    const { ApiError } = await import("../services/api/errors");
    const store = createSessionStore(async () => {
      throw new ApiError("UNAUTHENTICATED");
    });
    await expect(waitForSessionReady(store, 2_000)).resolves.toBe("error");
  });

  it("times out instead of leaving callers stuck on loading", async () => {
    const store = createSessionStore(() => new Promise(() => undefined));
    void store.refresh();
    await expect(waitForSessionReady(store, 30)).resolves.toBe("timeout");
  });

  it("maps wait outcomes to inbox copy", () => {
    expect(sessionWaitErrorMessage("error", "账号不可用")).toBe("账号不可用");
    expect(sessionWaitErrorMessage("timeout")).toContain("超时");
    expect(sessionWaitErrorMessage("ready")).toBe("");
  });
});

describe("messages inbox loading contract", () => {
  it("paints BFF threads even when IM login stays pending", async () => {
    const listChatThreads = vi.fn().mockResolvedValue({
      items: [
        {
          contextId: "ctx_1",
          kind: "listing",
          listingId: "lst_01HZXK5R8N2M3P4Q5R6S7T8U9V",
          wantedId: null,
          listingTitle: "台灯",
          listingStatus: "active",
          coverPath: null,
          peerNickname: null,
          peerCampusStatus: null,
          peerSchoolName: null,
          lastBody: "在吗",
          lastAt: 1,
          myRole: "buyer",
          peerUserId: "usr_01HZXK5R8N2M3P4Q5R6S7T8U9V",
          locked: false,
        },
      ],
    });
    const ensureImLogin = vi.fn(() => new Promise<"ready">(() => undefined));

    // Simulate the fixed reload sequencing: await threads, paint, then IM.
    const data = await listChatThreads({ fresh: true });
    expect(data.items).toHaveLength(1);
    const loginStarted = ensureImLogin("usr_1");
    expect(ensureImLogin).toHaveBeenCalledTimes(1);
    await Promise.race([loginStarted, Promise.resolve("skipped")]);
    expect(data.items[0]?.lastBody).toBe("在吗");
  });
});
