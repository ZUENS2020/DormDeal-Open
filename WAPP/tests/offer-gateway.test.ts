import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ apiRequest: vi.fn() }));
vi.mock("../services/runtime", () => ({ api: { request: mocks.apiRequest } }));

import { fetchOfferBoard } from "../services/offer-gateway";
import { paintOfferStrip } from "../services/offer-view";

const listingId = "lst_01J9Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8Z8";

describe("offer board loading", () => {
  beforeEach(() => mocks.apiRequest.mockReset());

  it("loads the listing and empty private offer list so a first-time buyer can offer", async () => {
    const listing = { listingId, status: "active", version: 1 };
    mocks.apiRequest.mockImplementation(async (action: string) => action === "offer.list" ? [] : listing);
    const board = await fetchOfferBoard(listingId);
    expect(board).toEqual({ offers: [], listing });
    expect(mocks.apiRequest.mock.calls.map(([action, input]) => [action, input])).toEqual([
      ["offer.list", { listingId }], ["listing.get", { listingId }],
    ]);
    expect(paintOfferStrip({
      offers: board.offers, myRole: "buyer", peerUserId: "usr_seller",
      listingActive: board.listing.status === "active", now: Date.now(),
    }).createRow).toBe(true);
  });

  it.each(["offer.list", "listing.get"])("does not turn %s authorization failures into an empty offer board", async (deniedAction) => {
    const denied = new Error("FORBIDDEN");
    mocks.apiRequest.mockImplementation(async (action: string) => {
      if (action === deniedAction) throw denied;
      return action === "offer.list" ? [] : { listingId, status: "active", version: 1 };
    });
    await expect(fetchOfferBoard(listingId)).rejects.toBe(denied);
  });
});
