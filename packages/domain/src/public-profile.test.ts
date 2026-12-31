import { describe, expect, it } from "vitest";

import { MemoryListingStore, type ListingRecord } from "./listing.js";
import { handleMiniappRequest } from "./miniapp-router.js";
import { MemoryProfileDirectory } from "./profiles.js";
import { MemoryWantedStore, type WantedRecord } from "./wanted.js";

const ACTOR = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const TARGET = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAW";

function listing(listingId: string, status: ListingRecord["status"]): ListingRecord {
  return {
    listingId,
    sellerId: TARGET,
    schoolId: "sch_xidian",
    campusId: null,
    meetupSpotId: null,
    meetupNote: "",
    categoryId: null,
    title: status === "active" ? "公开闲置" : "已下架闲置",
    description: "",
    price: "20",
    condition: "九成新",
    status,
    version: 1,
    publishedAt: 10,
    deletedAt: null,
    createdAt: 10,
    updatedAt: 10,
    feedback: "none",
    feedbackMessage: null,
  };
}

function wanted(wantedId: string, status: WantedRecord["status"]): WantedRecord {
  return {
    wantedId,
    buyerId: TARGET,
    schoolId: "sch_xidian",
    campusId: null,
    meetupSpotId: null,
    meetupNote: "",
    categoryId: null,
    title: status === "active" ? "公开求购" : "已关闭求购",
    rawText: "",
    maxPrice: "30",
    status,
    version: 1,
    createdAt: 10,
    updatedAt: 10,
    deletedAt: null,
  };
}

describe("public profile overview", () => {
  it("returns only active public activity and hides school for unverified profiles", async () => {
    const listings = new MemoryListingStore();
    const wantedStore = new MemoryWantedStore();
    const profiles = new MemoryProfileDirectory();
    profiles.seed({
      profileId: TARGET,
      nickname: "北校同学",
      avatarPath: "avatars/user/avatar.jpg",
      accountStatus: "active",
      campusStatus: "unverified",
      role: "user",
      schoolId: "sch_xidian",
      schoolName: "西安电子科技大学",
    });
    await listings.create(listing("lst_01ARZ3NDEKTSV4RRFFQ69G5FAV", "active"));
    await listings.create(listing("lst_01ARZ3NDEKTSV4RRFFQ69G5FAW", "removed"));
    await wantedStore.create(wanted("wnt_01ARZ3NDEKTSV4RRFFQ69G5FAV", "active"));
    await wantedStore.create(wanted("wnt_01ARZ3NDEKTSV4RRFFQ69G5FAW", "cancelled"));

    const deps = {
      now: () => 100,
      hmacSecret: "test-secret-that-is-at-least-32-bytes",
      identity: { openid: "openid-1", appid: "wx_test" },
      enforceCampus: false,
      profiles: {
        findByOpenidHmac: async () => ({
          profileId: ACTOR,
          accountStatus: "active",
          campusStatus: "unverified",
          role: "user",
        }),
        findOrCreateByOpenidHmac: async () => ({
          profileId: ACTOR,
          accountStatus: "active",
          campusStatus: "unverified",
          role: "user",
          created: false,
        }),
      },
      profileDirectory: profiles,
      listings,
      wanted: wantedStore,
    };
    const response = await handleMiniappRequest(
      {
        action: "profile.overview.get",
        requestId: "req_profile",
        input: { profileId: TARGET },
      },
      deps,
    );

    expect(response).toMatchObject({
      ok: true,
      data: {
        profile: {
          profileId: TARGET,
          nickname: "北校同学",
          schoolId: null,
          schoolName: null,
          isSelf: false,
        },
        listings: [{ id: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV", title: "公开闲置" }],
        wanted: [{ id: "wnt_01ARZ3NDEKTSV4RRFFQ69G5FAV", title: "公开求购" }],
      },
    });

    await listings.create({
      ...listing("lst_01ARZ3NDEKTSV4RRFFQ69G5FAX", "active"),
      title: "更新的公开闲置",
      updatedAt: 20,
    });
    const nextPage = await handleMiniappRequest(
      {
        action: "profile.overview.get",
        requestId: "req_profile_page_2",
        input: { profileId: TARGET, limit: 1, listingsOffset: 1, wantedOffset: 0 },
      },
      deps,
    );
    expect(nextPage).toMatchObject({
      ok: true,
      data: {
        listings: [{ id: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV" }],
        listingsNextOffset: null,
      },
    });
  });
});

function profileFixture() {
  const profiles = new MemoryProfileDirectory();
  const listings = new MemoryListingStore();
  const wantedStore = new MemoryWantedStore();
  const actor = {
    profileId: ACTOR,
    accountStatus: "active" as const,
    campusStatus: "unverified" as const,
    role: "user" as const,
  };
  const deps = {
    now: () => 100,
    hmacSecret: "test-secret-that-is-at-least-32-bytes",
    identity: { openid: "openid-1", appid: "wx_test" },
    enforceCampus: false,
    profiles: {
      findByOpenidHmac: async () => actor,
      findOrCreateByOpenidHmac: async () => ({ ...actor, created: false }),
    },
    profileDirectory: profiles,
    listings,
    wanted: wantedStore,
  };
  const record = {
    profileId: TARGET,
    nickname: "同学",
    avatarPath: null,
    accountStatus: "active" as const,
    campusStatus: "unverified" as const,
    role: "user" as const,
    schoolId: "sch_xidian",
    schoolName: "西安电子科技大学",
  };
  return { profiles, listings, wantedStore, deps, record };
}

describe("profile privacy and update boundaries", () => {
  it.each(["blocked", "deleted"] as const)(
    "does not expose %s users through either public action",
    async (accountStatus) => {
      const { profiles, deps, record } = profileFixture();
      profiles.seed({ ...record, accountStatus });
      for (const action of ["profile.get", "profile.overview.get"] as const) {
        const response = await handleMiniappRequest(
          { action, requestId: "req_profile_boundary", input: { profileId: TARGET } },
          deps,
        );
        expect(response).toMatchObject({ ok: false, error: { code: "RESOURCE_NOT_FOUND" } });
        expect(JSON.stringify(response)).not.toContain(record.nickname);
      }
    },
  );

  it("returns not found for missing users and rejects malformed IDs", async () => {
    const { deps } = profileFixture();
    for (const action of ["profile.get", "profile.overview.get"] as const) {
      expect(
        await handleMiniappRequest(
          { action, requestId: "req_profile_boundary", input: { profileId: TARGET } },
          deps,
        ),
      ).toMatchObject({ ok: false, error: { code: "RESOURCE_NOT_FOUND" } });
      expect(
        await handleMiniappRequest(
          { action, requestId: "req_profile_boundary", input: { profileId: "openid-1" } },
          deps,
        ),
      ).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    }
  });

  it("shows school for self and verified peers, but never raw identity or internal fields", async () => {
    const { profiles, deps, record } = profileFixture();
    for (const target of [
      { ...record, profileId: ACTOR },
      { ...record, campusStatus: "verified" as const },
    ]) {
      profiles.seed(target);
      const response = await handleMiniappRequest(
        {
          action: "profile.overview.get",
          requestId: "req_profile_boundary",
          input: { profileId: target.profileId },
        },
        deps,
      );
      expect(response).toMatchObject({
        ok: true,
        data: {
          profile: {
            schoolId: "sch_xidian",
            schoolName: "西安电子科技大学",
            isSelf: target.profileId === ACTOR,
          },
        },
      });
      if (!response.ok) throw new Error("expected success");
      const profile = (response.data as { profile: Record<string, unknown> }).profile;
      expect(Object.keys(profile).sort()).toEqual([
        "avatarPath",
        "campusStatus",
        "isSelf",
        "nickname",
        "profileId",
        "schoolId",
        "schoolName",
      ]);
    }
  });

  it.each(["pending", "expired", "rejected", "unverified"] as const)(
    "hides school for %s peers",
    async (campusStatus) => {
      const { profiles, deps, record } = profileFixture();
      profiles.seed({ ...record, campusStatus });
      for (const action of ["profile.get", "profile.overview.get"] as const) {
        const response = await handleMiniappRequest(
          { action, requestId: "req_profile_boundary", input: { profileId: TARGET } },
          deps,
        );
        expect(response.ok).toBe(true);
        if (!response.ok) throw new Error("expected success");
        const profile =
          action === "profile.get"
            ? response.data
            : (response.data as { profile: unknown }).profile;
        expect(profile).toMatchObject({ schoolId: null, schoolName: null, isSelf: false });
      }
    },
  );

  it("excludes soft-deleted and another author's active content and exposes independent page cursors", async () => {
    const { profiles, listings, wantedStore, deps, record } = profileFixture();
    profiles.seed(record);
    await listings.create(listing("lst_01ARZ3NDEKTSV4RRFFQ69G5FAV", "active"));
    await listings.create({
      ...listing("lst_01ARZ3NDEKTSV4RRFFQ69G5FAW", "active"),
      deletedAt: 20,
    });
    await listings.create({
      ...listing("lst_01ARZ3NDEKTSV4RRFFQ69G5FAX", "active"),
      sellerId: ACTOR,
    });
    await wantedStore.create(wanted("wnt_01ARZ3NDEKTSV4RRFFQ69G5FAV", "active"));
    await wantedStore.create({
      ...wanted("wnt_01ARZ3NDEKTSV4RRFFQ69G5FAW", "active"),
      updatedAt: 20,
    });
    await wantedStore.create({
      ...wanted("wnt_01ARZ3NDEKTSV4RRFFQ69G5FAX", "active"),
      deletedAt: 30,
    });
    const response = await handleMiniappRequest(
      {
        action: "profile.overview.get",
        requestId: "req_profile_boundary",
        input: { profileId: TARGET, limit: 1 },
      },
      deps,
    );
    expect(response).toMatchObject({
      ok: true,
      data: {
        listings: [{ id: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV" }],
        listingsNextOffset: null,
        wanted: [{ id: "wnt_01ARZ3NDEKTSV4RRFFQ69G5FAW" }],
        wantedNextOffset: 1,
      },
    });
  });

  it("never returns a cursor outside the public request bound", async () => {
    const { profiles, listings, wantedStore, deps, record } = profileFixture();
    profiles.seed(record);
    listings.listBySeller = async () =>
      Array.from({ length: 1021 }, () => ({
        ...listing("lst_01ARZ3NDEKTSV4RRFFQ69G5FAV", "active"),
        media: [],
        attrs: [],
      }));
    wantedStore.listByBuyer = async () =>
      Array.from({ length: 1021 }, () => ({
        ...wanted("wnt_01ARZ3NDEKTSV4RRFFQ69G5FAV", "active"),
        media: [],
      }));
    const response = await handleMiniappRequest(
      {
        action: "profile.overview.get",
        requestId: "req_profile_bound",
        input: { profileId: TARGET, listingsOffset: 990, wantedOffset: 990, limit: 30 },
      },
      deps,
    );
    expect(response).toMatchObject({
      ok: true,
      data: { listingsNextOffset: null, wantedNextOffset: null },
    });
  });

  it("validates nickname before mutating avatar in a combined update", async () => {
    const { profiles, deps, record } = profileFixture();
    profiles.seed({ ...record, profileId: ACTOR });
    const response = await handleMiniappRequest(
      {
        action: "profile.update",
        requestId: "req_profile_update",
        input: { setAvatar: true, nickname: "bad\u0000name" },
      },
      deps,
    );
    expect(response).toMatchObject({ ok: false, error: { code: "INVALID_INPUT" } });
    expect(await profiles.get(ACTOR)).toMatchObject({
      avatarPath: null,
      nickname: record.nickname,
    });
  });
});
