import { describe, expect, it, vi } from "vitest";
vi.mock("./mysql.js", () => ({ execSql: vi.fn() }));
import { listDealCases } from "./deal-cases.js";
it("normalizes WeDa decimal wrappers in the scoped dispute list", async () => {
  const run = vi.fn(async () => ({
    data: {
      executeResultList: [
        {
          id: "deal_test",
          listing_id: "listing",
          buyer_id: "buyer",
          seller_id: "seller",
          title: "测试",
          agreed_price: { value: "25.50" },
          version: 2,
          updated_at: "2026-10-31T02:00:00.000Z",
        },
      ],
    },
  }));
  expect((await listDealCases("school", run)).items[0]).toMatchObject({
    agreedPrice: "25.5",
    version: 2,
  });
  expect(run).toHaveBeenCalledWith(expect.any(String), ["school", "school"]);
});
describe("case empty state", () => {
  it("allows no disputed rows", async () => {
    expect(await listDealCases(null, async () => [])).toEqual({ items: [], nextCursor: null });
  });
});
