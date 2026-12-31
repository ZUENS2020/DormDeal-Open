import { describe, expect, it } from "vitest";
import {
  planDealLifecycle,
  executeDealCommand,
  type LifecycleDeal,
  type DealLifecycleStore,
} from "./deal-lifecycle.js";

const now = Date.UTC(2026, 9, 31);
const base: LifecycleDeal = {
  dealId: "deal_01ARZ3NDEKTSV4RRFFQ69G5FAV",
  listingId: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV",
  buyerId: "buyer",
  sellerId: "seller",
  agreedPrice: "20.00",
  status: "accepted",
  version: 1,
  buyerCompleted: false,
  sellerCompleted: false,
  meetingTime: null,
  meetingPlace: null,
  expiresAt: now + 100000,
  lastCommandId: "",
};
const plan = (extra: Partial<Parameters<typeof planDealLifecycle>[0]> = {}) =>
  planDealLifecycle({
    deal: base,
    actorId: "buyer",
    command: "schedule",
    expectedVersion: 1,
    now,
    meetingTime: new Date(now + 3600000).toISOString(),
    meetingPlace: "图书馆门口",
    ...extra,
  });
function changed(result: ReturnType<typeof plan>) {
  if (!result.ok) throw new Error(result.code);
  return result.data.after;
}

describe("Deal lifecycle invariants", () => {
  it("requires participants and current versions", () => {
    expect(plan({ actorId: "stranger" })).toMatchObject({ code: "FORBIDDEN" });
    expect(plan({ expectedVersion: 9 })).toMatchObject({ code: "CONFLICT" });
  });
  it.each([
    "completed",
    "cancelled",
    "expired",
    "disputed",
    "refunded",
    "proposed",
    "payment_held",
  ] as const)("does not advance %s through participant commands", (status) => {
    for (const command of ["schedule", "complete", "cancel", "dispute"] as const)
      expect(plan({ deal: { ...base, status }, command })).toMatchObject({ code: "INVALID_STATE" });
  });
  it.each([
    undefined,
    "invalid",
    new Date(now - 1).toISOString(),
    new Date(now + 31 * 86400000).toISOString(),
  ])("rejects invalid meeting time %s", (meetingTime) => {
    expect(plan({ meetingTime })).toMatchObject({ code: "INVALID_INPUT" });
  });
  it("requires a place and reason and rejects expired live deals", () => {
    expect(plan({ meetingPlace: " " })).toMatchObject({ code: "INVALID_INPUT" });
    expect(plan({ command: "cancel", reason: "short" })).toMatchObject({ code: "INVALID_INPUT" });
    expect(plan({ command: "dispute", reason: "" })).toMatchObject({ code: "INVALID_INPUT" });
    expect(plan({ deal: { ...base, expiresAt: now } })).toMatchObject({ code: "INVALID_STATE" });
  });
  it("requires both confirmations, repeats safely, and resets confirmations on reschedule", () => {
    const meeting = changed(plan());
    const first = changed(plan({ deal: meeting, expectedVersion: 2, command: "complete" }));
    expect(first).toMatchObject({
      status: "meeting",
      buyerCompleted: true,
      sellerCompleted: false,
    });
    expect(changed(plan({ deal: first, expectedVersion: 3, command: "complete" }))).toBe(first);
    const completed = plan({
      deal: first,
      expectedVersion: 3,
      command: "complete",
      actorId: "seller",
    });
    expect(completed).toMatchObject({
      ok: true,
      data: { after: { status: "completed" }, listingStatus: "sold" },
    });
    expect(changed(plan({ deal: first, expectedVersion: 3 }))).toMatchObject({
      buyerCompleted: false,
      sellerCompleted: false,
    });
    expect(plan({ command: "complete" })).toMatchObject({ code: "INVALID_STATE" });
  });
  it("cancels or expires only live reservations and freezes disputes until admin resolution", () => {
    expect(plan({ command: "cancel", reason: "双方协商后取消本次面交" })).toMatchObject({
      data: { listingStatus: "active", after: { status: "cancelled" } },
    });
    expect(
      plan({ command: "expire", deal: { ...base, expiresAt: now - 1 }, actorId: "system" }),
    ).toMatchObject({ data: { listingStatus: "active", after: { status: "expired" } } });
    expect(plan({ command: "expire" })).toMatchObject({ code: "INVALID_STATE" });
    expect(plan({ command: "expire", deal: { ...base, expiresAt: null } })).toMatchObject({
      code: "INVALID_STATE",
    });
    const dispute = changed(plan({ command: "dispute", reason: "物品状况与描述差异较大" }));
    expect(plan({ deal: dispute, expectedVersion: 2, command: "expire" })).toMatchObject({
      code: "INVALID_STATE",
    });
    expect(plan({ deal: dispute, expectedVersion: 2, command: "resolve_cancel" })).toMatchObject({
      code: "FORBIDDEN",
    });
    for (const command of ["resolve_cancel", "resolve_complete"] as const)
      expect(
        plan({
          deal: dispute,
          expectedVersion: 2,
          command,
          admin: true,
          actorId: "admin",
          reason: "已核实双方协商及面交记录",
        }),
      ).toMatchObject({ ok: true });
    expect(
      plan({ command: "resolve_cancel", admin: true, reason: "管理员核查处理本次争议" }),
    ).toMatchObject({ code: "INVALID_STATE" });
  });
  it("journals once for duplicate command and reports CAS conflict", async () => {
    let current = { ...base };
    let events = 0;
    const store: DealLifecycleStore = {
      get: async () => current,
      forContext: async () => current,
      flush: async () => {},
      timeline: async () => [],
      apply: async (before, after) => {
        if (before.version !== current.version) return false;
        current = after;
        events++;
        return true;
      },
    };
    const invoke = (deal: LifecycleDeal, actorId = "buyer") =>
      executeDealCommand({
        store,
        deal,
        actorId,
        commandId: "stable",
        eventId: "event",
        now,
        request: {
          command: "schedule",
          expectedVersion: 1,
          meetingTime: new Date(now + 3600000).toISOString(),
          meetingPlace: "图书馆",
        },
      });
    expect((await invoke(current)).ok).toBe(true);
    expect((await invoke(current)).ok).toBe(true);
    expect(events).toBe(1);
    expect(await invoke({ ...base })).toMatchObject({ code: "CONFLICT" });
    expect(await invoke(current, "outsider")).toMatchObject({ code: "FORBIDDEN" });
  });
});
