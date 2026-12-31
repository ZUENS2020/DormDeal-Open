import { describe, expect, it, vi } from "vitest";
import { handleMiniappRequest } from "./miniapp-router.js";
import type { DealLifecycleStore, LifecycleDeal } from "./deal-lifecycle.js";

const dealId = "deal_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const contextId = "imc_01ARZ3NDEKTSV4RRFFQ69G5FAV";
function deps(profileId = "buyer") {
  const actor = {
    profileId,
    created: false,
    accountStatus: "active" as const,
    campusStatus: "unverified" as const,
    role: "user" as const,
    nickname: null,
    schoolId: "sch_xidian",
    schoolName: "西电",
  };
  return {
    now: () => 1_800_000_000_000,
    hmacSecret: "test-secret-that-is-at-least-32-bytes",
    hmacKeyVersion: "v1",
    identity: { openid: "test-wechat-identity", appid: "wx_test" },
    profiles: { findByOpenidHmac: async () => actor, findOrCreateByOpenidHmac: async () => actor },
  };
}
function storage() {
  let current: LifecycleDeal = {
    dealId,
    listingId: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV",
    buyerId: "buyer",
    sellerId: "seller",
    status: "accepted",
    version: 1,
    agreedPrice: "12.50",
    meetingTime: null,
    meetingPlace: null,
    buyerCompleted: false,
    sellerCompleted: false,
    expiresAt: 1_900_000_000_000,
    lastCommandId: "",
  };
  const apply = vi.fn<DealLifecycleStore["apply"]>(async (before, after) => {
    if (before.version !== current.version) return false;
    current = after;
    return true;
  });
  const store: DealLifecycleStore = {
    get: vi.fn(async () => current),
    forContext: vi.fn(async (_id, actor) =>
      actor === current.buyerId || actor === current.sellerId ? current : null,
    ),
    timeline: async () => [],
    flush: vi.fn(async () => {}),
    apply,
  };
  return { store, apply };
}

describe("authenticated deal and subscription routes", () => {
  it("does not touch deal storage without WeChat identity", async () => {
    const { store } = storage();
    const r = await handleMiniappRequest(
      { action: "deal.detail", requestId: "r1", input: { dealId } },
      { ...deps(), identity: {}, deals: store },
    );
    expect(r).toMatchObject({ ok: false, error: { code: "UNAUTHENTICATED" } });
    expect(store.get).not.toHaveBeenCalled();
  });
  it("hides a direct deal link from a nonparticipant and scopes context lookup", async () => {
    const { store } = storage();
    const other = await handleMiniappRequest(
      { action: "deal.detail", requestId: "r2", input: { dealId } },
      { ...deps("other"), deals: store },
    );
    expect(other).toMatchObject({ ok: false, error: { code: "RESOURCE_NOT_FOUND" } });
    expect(JSON.stringify(other)).not.toContain("12.50");
    const own = await handleMiniappRequest(
      { action: "deal.detail", requestId: "r3", input: { contextId } },
      { ...deps(), deals: store },
    );
    expect(own).toMatchObject({ ok: true, data: { myRole: "buyer", dealId } });
    expect(store.forContext).toHaveBeenCalledWith(contextId, "buyer");
  });
  it("validates links and rejects forged actor fields", async () => {
    const { store, apply } = storage();
    for (const input of [{ dealId, contextId }, { dealId: "invalid" }]) {
      expect(
        await handleMiniappRequest(
          { action: "deal.detail", requestId: "bad", input },
          { ...deps(), deals: store },
        ),
      ).toMatchObject({ error: { code: "INVALID_INPUT" } });
    }
    expect(
      await handleMiniappRequest(
        {
          action: "deal.command",
          requestId: "forged",
          input: {
            dealId,
            expectedVersion: 1,
            command: "cancel",
            reason: "双方协商取消本次面交",
            actorId: "seller",
          },
        },
        { ...deps(), deals: store },
      ),
    ).toMatchObject({ error: { code: "INVALID_INPUT" } });
    expect(apply).not.toHaveBeenCalled();
  });
  it("rejects outsiders, replays the same command once and rejects stale versions", async () => {
    const { store, apply } = storage();
    const input = {
      dealId,
      expectedVersion: 1,
      command: "schedule",
      meetingTime: new Date(1_800_003_600_000).toISOString(),
      meetingPlace: "图书馆",
    };
    const call = (actor: string, id: string) =>
      handleMiniappRequest(
        { action: "deal.command", requestId: id, input },
        { ...deps(actor), deals: store },
      );
    expect(await call("other", "outsider")).toMatchObject({ error: { code: "FORBIDDEN" } });
    expect(await call("buyer", "schedule-once")).toMatchObject({
      ok: true,
      data: { status: "meeting", version: 2 },
    });
    expect(await call("buyer", "schedule-once")).toMatchObject({ ok: true, data: { version: 2 } });
    expect(apply).toHaveBeenCalledTimes(1);
    expect(await call("buyer", "stale")).toMatchObject({ error: { code: "CONFLICT" } });
  });
  it("binds subscription state to server identity and refuses forged ownership", async () => {
    const view = vi.fn(async () => ({ configured: false, items: [] }));
    const update = vi.fn(async () => ({ ok: true as const }));
    const subscriptions = { view, update };
    expect(
      await handleMiniappRequest(
        { action: "subscription.get", requestId: "get", input: {} },
        { ...deps(), subscriptions },
      ),
    ).toMatchObject({ ok: true, data: { configured: false } });
    expect(view).toHaveBeenCalledWith("buyer");
    const input = { kind: "message", templateId: "test-template", status: "reject" };
    expect(
      await handleMiniappRequest(
        { action: "subscription.update", requestId: "reject", input },
        { ...deps(), subscriptions },
      ),
    ).toMatchObject({ ok: true });
    expect(update).toHaveBeenCalledWith("buyer", "test-wechat-identity", input);
    expect(
      await handleMiniappRequest(
        {
          action: "subscription.update",
          requestId: "forge",
          input: { ...input, profileId: "seller" },
        },
        { ...deps(), subscriptions },
      ),
    ).toMatchObject({ error: { code: "INVALID_INPUT" } });
    expect(update).toHaveBeenCalledTimes(1);
  });
});
