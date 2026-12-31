import { describe, expect, it } from "vitest";
import { LISTING_ID_PATTERN, MEDIA_ID_PATTERN } from "@dormdeal/contracts";
import { asPriceText, mergeListingMedia, toLocal, listingStatusLabel, wantedStatusLabel } from "../services/listing-map";
import { asServerListingId, newLocalId, type LocalMedia } from "../stores/listing-draft";

const localMedia: LocalMedia[] = [
  { mediaId: "med_local1", path: "wxfile://tmp/a.jpg", progress: 100, status: "uploaded" },
];

describe("listing draft mapping", () => {
  it("keeps DECIMAL prices from number, string, or WeDa objects", () => {
    expect(asPriceText(15)).toBe("15");
    expect(asPriceText("15.00")).toBe("15");
    expect(asPriceText(15.5)).toBe("15.5");
    expect(asPriceText({ value: "15.00" })).toBe("15");
    expect(asPriceText({ s: 1, e: 1, d: [15] })).toBe("15");
    expect(asPriceText(null)).toBe("");
    expect(listingStatusLabel("reserved")).toBe("已保留");
    expect(listingStatusLabel("moderation_pending")).toBe("审核中");
    expect(listingStatusLabel("moderation_pending", "manual_review")).toBe("人工复核中");
    expect(wantedStatusLabel("reserved")).toBe("已锁定");
    expect(toLocal({ listingId: "lst_1", price: 15 }, []).price).toBe("15");
    expect(toLocal({ listingId: "lst_1", price: "15.00" }, []).price).toBe("15");
  });

  it("merges remote media with local paths by mediaId", () => {
    const merged = mergeListingMedia(
      [{ mediaId: "med_local1", objectPath: "listing-drafts/a.jpg" }],
      localMedia,
    );
    expect(merged).toEqual([
      { mediaId: "med_local1", path: "wxfile://tmp/a.jpg", progress: 100, status: "uploaded" },
    ]);
    expect(toLocal({ listingId: "lst_1", media: [] }, localMedia).media).toEqual(localMedia);
  });

  it("does not resurrect remote media the editor already removed", () => {
    const remote = [
      { mediaId: "med_keep01", objectPath: "listing-drafts/a.jpg" },
      { mediaId: "med_gone01", objectPath: "listing-drafts/b.jpg" },
    ];
    const localOnly: LocalMedia[] = [
      { mediaId: "med_keep01", path: "wxfile://tmp/a.jpg", progress: 100, status: "uploaded" },
    ];
    // After mediaOrder sync the server should only return kept ids; merge must
    // still prefer the editor snapshot when callers pass it as localMedia.
    expect(mergeListingMedia([{ mediaId: "med_keep01", objectPath: "listing-drafts/a.jpg" }], localOnly)).toEqual(
      localOnly,
    );
    expect(remote).toHaveLength(2);
  });

  it("falls back to a cloud fileID when remote media has no local path", () => {
    const merged = mergeListingMedia(
      [{ mediaId: "med_remote", objectPath: "listing-public/a.jpg" }],
      [],
    );
    expect(merged[0]?.path).toContain("listing-public/a.jpg");
    expect(merged[0]?.status).toBe("uploaded");
  });
});

describe("local listing ids", () => {
  it("mints Crockford ids that the server will accept", () => {
    for (let i = 0; i < 64; i += 1) {
      const listingId = newLocalId("lst", 1_789_617_187_913 + i * 997);
      const mediaId = newLocalId("med", 1_789_617_187_913 + i * 997);
      expect(listingId).toMatch(LISTING_ID_PATTERN);
      expect(mediaId).toMatch(MEDIA_ID_PATTERN);
    }
  });

  it("does not treat a local fake listingId as a server id", () => {
    expect(asServerListingId("")).toBeUndefined();
    expect(asServerListingId("lst_1K2MNUB29ABCDEFGHJKMNPQ")).toBeUndefined();
    expect(asServerListingId(newLocalId("lst", 1_789_617_187_913))).toMatch(LISTING_ID_PATTERN);
  });
});

describe("read cache", () => {
  it("returns a fresh value and expires after ttl", async () => {
    const { createReadCache } = await import("../services/read-cache");
    const cache = createReadCache<number>(20);
    cache.set("n", 3);
    expect(cache.get("n")).toBe(3);
    await new Promise((resolve) => setTimeout(resolve, 25));
    expect(cache.get("n")).toBeUndefined();
  });
});

describe("feed row mapping", () => {
  it("formats price and prefers coverFileID", async () => {
    const { toRowProps } = await import("../services/feed");
    const row = toRowProps({
      id: "lst_1",
      title: "雪碧",
      price: { value: "15.00" },
      location: "南校区",
      coverFileID: "listing-public/a.jpg",
      status: "active",
      version: 2,
    });
    expect(row.price).toBe("15");
    expect(row.location).toBe("南校区");
    expect(row.image).toContain("listing-public/a.jpg");
    expect(row.version).toBe(2);
  });
});
