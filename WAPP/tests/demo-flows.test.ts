import { describe, expect, it } from "vitest";
import {
  DEMO_LISTINGS,
  buildListingDraft,
  buildWantedDraft,
  filterDemoListings,
  filterDemoWanted,
  findDemoListing,
  findDemoWanted,
  recommendDemoListings,
} from "../features/demo-flows";

describe("local demo flows", () => {
  it("organizes a listing description into editable fields", () => {
    expect(buildListingDraft("九成新的无线鼠标，北校区面交，想卖 45 元")).toEqual({
      title: "九成新的无线鼠标",
      category: "数码",
      price: "45",
      campus: "北校区",
      condition: "九成新",
    });
  });

  it("organizes a wanted intent while respecting explicit constraints", () => {
    expect(buildWantedDraft("想收一本高数教材，预算 20 元", "25", "南校区")).toEqual({
      title: "想收一本高数教材",
      category: "课本",
      budget: "25",
      campus: "南校区",
    });
  });

  it("ranks demo listings by campus vector, not exact keywords", () => {
    const results = filterDemoListings("充电", "全部", "南校区");
    expect(results[0]?.id).toBe("demo_5");
    expect(filterDemoListings("zzzzqxyzqqqq", "全部", "不限")).toEqual([]);
  });

  it("ranks the home feed by campus and scene, not cheapest first", () => {
    const feed = recommendDemoListings("南校区");
    const cheapest = [...DEMO_LISTINGS].sort((left, right) => left.price - right.price)[0];
    expect(cheapest.id).toBe("demo_4");
    expect(feed[0]?.campus).toBe("南校区");
    expect(feed[0]?.id).not.toBe(cheapest.id);
    expect(feed.map((item) => item.id)).not.toEqual(
      [...DEMO_LISTINGS].sort((left, right) => left.price - right.price).map((item) => item.id),
    );
    for (const item of feed) {
      expect(item.reasons.length).toBeGreaterThanOrEqual(2);
      expect(item.reasons.length).toBeLessThanOrEqual(3);
    }
  });

  it("ranks wanted posts by meaning without leaving the plaza", () => {
    expect(filterDemoWanted("cmp_xidian_south", "模电")[0]?.id).toBe("want_1");
    expect(filterDemoWanted("cmp_xidian_south", "热水壶")[0]?.id).toBe("want_3");
    expect(filterDemoWanted("cmp_xidian_south", "zzzzqxyzqqqq")).toEqual([]);
  });

  it("opens a demo card by id without going through search", () => {
    expect(findDemoListing("demo_5")?.title).toBeTruthy();
    expect(findDemoWanted("want_1")?.title).toBeTruthy();
    expect(findDemoListing("want_1")).toBeNull();
  });
});
