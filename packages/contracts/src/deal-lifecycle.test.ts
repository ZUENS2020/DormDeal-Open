import { describe, expect, it } from "vitest";
import {
  DealCommandInputSchema,
  DealDetailInputSchema,
  DealDetailViewSchema,
} from "./deal-lifecycle.js";
const base = {
  contextId: "imc_01ARZ3NDEKTSV4RRFFQ69G5FAV",
  dealId: "deal_01ARZ3NDEKTSV4RRFFQ69G5FAV",
  expectedVersion: 1,
};
describe("Deal lifecycle contract", () => {
  it("validates command requirements and rejects injected fields", () => {
    expect(DealDetailInputSchema.safeParse({ contextId: base.contextId }).success).toBe(true);
    expect(DealCommandInputSchema.safeParse({ ...base, command: "complete" }).success).toBe(true);
    expect(DealCommandInputSchema.safeParse({ ...base, command: "schedule" }).success).toBe(false);
    expect(
      DealCommandInputSchema.safeParse({
        ...base,
        command: "schedule",
        meetingTime: "2026-11-01T10:00:00+08:00",
        meetingPlace: "图书馆",
      }).success,
    ).toBe(true);
    for (const command of ["cancel", "dispute"]) {
      expect(DealCommandInputSchema.safeParse({ ...base, command }).success).toBe(false);
      expect(
        DealCommandInputSchema.safeParse({ ...base, command, reason: "双方协商后处理本次面交" })
          .success,
      ).toBe(true);
    }
    expect(
      DealCommandInputSchema.safeParse({ ...base, command: "complete", actorId: "someone" })
        .success,
    ).toBe(false);
    expect(DealDetailViewSchema.safeParse({}).success).toBe(false);
  });
});
