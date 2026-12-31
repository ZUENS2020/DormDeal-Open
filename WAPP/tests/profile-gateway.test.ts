import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ apiRequest: vi.fn() }));

vi.mock("../services/runtime", () => ({
  api: { request: mocks.apiRequest },
}));

import { loadProfileOverview, profileOverviewRoute } from "../services/profile-gateway";

describe("public profile routing", () => {
  it("builds a reusable route only for valid profile ids", () => {
    expect(profileOverviewRoute("usr_01ARZ3NDEKTSV4RRFFQ69G5FAV")).toBe(
      "/pages/user-profile/index?profileId=usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
    );
    expect(profileOverviewRoute("openid-secret")).toBe("");
    expect(profileOverviewRoute("")).toBe("");
  });

  it("requests independent pages for public listings and wanted activity", async () => {
    mocks.apiRequest.mockResolvedValue({
      profile: {
        profileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
        nickname: "西电同学",
        avatarPath: null,
        campusStatus: "verified",
        schoolId: "sch_xidian",
        schoolName: "西安电子科技大学",
        isSelf: false,
      },
      listings: [],
      wanted: [],
      listingsNextOffset: 60,
      wantedNextOffset: null,
    });

    await loadProfileOverview("usr_01ARZ3NDEKTSV4RRFFQ69G5FAV", {
      listingsOffset: 30,
      wantedOffset: 0,
      limit: 30,
    });

    expect(mocks.apiRequest).toHaveBeenCalledWith(
      "profile.overview.get",
      {
        profileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
        listingsOffset: 30,
        wantedOffset: 0,
        limit: 30,
      },
      expect.any(Object),
    );
  });
});
