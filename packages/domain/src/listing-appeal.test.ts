import { describe, expect, it } from "vitest";

import { MemoryListingStore } from "./listing.js";
import { MemoryListingAppealStore, createListingAppeal } from "./listing-appeal.js";

function baseListing(
  overrides: Partial<{
    listingId: string;
    sellerId: string;
    status: "needs_edit" | "blocked";
    feedback: "needs_edit" | "blocked";
    version: number;
  }> = {},
) {
  return {
    listingId: overrides.listingId ?? "lst_1",
    sellerId: overrides.sellerId ?? "usr_1",
    schoolId: "sch_xidian",
    campusId: "cmp_xidian_south",
    meetupSpotId: null,
    meetupNote: "",
    categoryId: "cat_digital",
    title: "MacBook",
    description: "国行",
    price: "3000",
    condition: "九成新" as const,
    status: overrides.status ?? ("needs_edit" as const),
    version: overrides.version ?? 3,
    publishedAt: 1,
    deletedAt: null,
    createdAt: 1,
    updatedAt: 1,
    feedback: overrides.feedback ?? ("needs_edit" as const),
    feedbackMessage: "图文不符",
  };
}

describe("createListingAppeal", () => {
  it("moves needs_edit listing into moderation_pending for human review", async () => {
    const listings = new MemoryListingStore();
    const appeals = new MemoryListingAppealStore();
    await listings.create(baseListing());

    const first = await createListingAppeal({
      actorId: "usr_1",
      request: {
        listingId: "lst_1",
        reason: "misjudged",
        detail: "这是正常二手数码，不是违禁品",
        expectedVersion: 3,
      },
      listings,
      appeals,
      now: 100,
      requestId: "req_1",
      nextId: () => "apl_1",
    });
    expect(first).toMatchObject({
      ok: true,
      data: { appealId: "apl_1", status: "pending", listingStatus: "moderation_pending", deduplicated: false },
    });
    expect(await listings.get("lst_1")).toMatchObject({
      status: "moderation_pending",
      feedback: "manual_review",
      version: 4,
    });
  });

  it("deduplicates an already pending appeal", async () => {
    const listings = new MemoryListingStore();
    const appeals = new MemoryListingAppealStore();
    await listings.create(baseListing({ version: 2 }));
    await appeals.insert({
      appealId: "apl_existing",
      listingId: "lst_1",
      profileId: "usr_1",
      reason: "misjudged",
      detail: "先申过",
    });
    const result = await createListingAppeal({
      actorId: "usr_1",
      request: {
        listingId: "lst_1",
        reason: "other",
        detail: "再点一次",
        expectedVersion: 2,
      },
      listings,
      appeals,
      now: 200,
      requestId: "req_2",
      nextId: () => "apl_2",
    });
    expect(result).toMatchObject({
      ok: true,
      data: { appealId: "apl_existing", deduplicated: true },
    });
  });

  it("rejects non-owners", async () => {
    const listings = new MemoryListingStore();
    const appeals = new MemoryListingAppealStore();
    await listings.create(baseListing({ status: "blocked", feedback: "blocked", version: 1 }));
    const result = await createListingAppeal({
      actorId: "usr_2",
      request: {
        listingId: "lst_1",
        reason: "misjudged",
        detail: "不是我的错",
        expectedVersion: 1,
      },
      listings,
      appeals,
      now: 1,
      requestId: "req_x",
    });
    expect(result).toEqual({ ok: false, code: "FORBIDDEN" });
  });
});
