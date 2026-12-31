import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("../services/runtime", () => ({ api: { request } }));

import {
  getRecommendationPreference,
  hideRecommendation,
  loadRecommendedFeed,
  recordListingView,
  setFavorite,
  setRecommendationPreference,
} from "../services/recommendation";

describe("recommendation gateway", () => {
  beforeEach(() => {
    request.mockReset();
  });

  it("decodes feed metadata and preserves recommendation reasons", async () => {
    request.mockImplementation(async (action, _input, options) => {
      if (!options) throw new Error(`missing_options:${String(action)}`);
      return options.decode({
        items: [
          {
            id: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV",
            title: "充电宝",
            description: "功能正常",
            price: "50",
            categoryId: "cat_digital",
            categoryName: "数码",
            campusCode: "south",
            campusName: "南校区",
            meetupSpotId: null,
            meetupSpotName: null,
            meetupNote: null,
            coverPath: null,
            publishedAt: 1,
            score: 0.88,
            reasons: ["符合你的求购"],
          },
        ],
        nextCursor: null,
        ranking: "personalized",
        algorithmVersion: "rec-v1",
        model: "embedding-model",
        degradedReason: null,
      });
    });
    const result = await loadRecommendedFeed({ plaza: "sell", campusCode: "south" });
    expect(result.items[0]?.reasons).toEqual(["符合你的求购"]);
    expect(request).toHaveBeenCalledWith(
      "feed.recommend",
      { plaza: "sell", campusCode: "south" },
      expect.objectContaining({ decode: expect.any(Function) }),
    );
  });

  it("routes favorite, view, hide and preference actions", async () => {
    request.mockImplementation(async (action, _input, options) => {
      if (action === "favorite.set") return options.decode({ favorited: true });
      if (action === "recommendation.preference.get") return options.decode({ enabled: true });
      if (action === "recommendation.preference.set") return options.decode({ enabled: false });
      if (action === "interaction.view") return options.decode({ recorded: true });
      if (action === "recommendation.hide") return options.decode({ hidden: true });
      throw new Error(`unexpected_action:${String(action)}`);
    });
    const listingId = "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV";
    expect(await setFavorite(listingId, true)).toBe(true);
    await recordListingView({ listingId, source: "search", query: "充电" });
    await hideRecommendation("sell", listingId);
    expect(await getRecommendationPreference()).toEqual({ enabled: true });
    expect(await setRecommendationPreference(false)).toEqual({ enabled: false });
    expect(request.mock.calls.map((call) => call[0])).toEqual([
      "favorite.set",
      "interaction.view",
      "recommendation.hide",
      "recommendation.preference.get",
      "recommendation.preference.set",
    ]);
  });
});
