import { describe, expect, it } from "vitest";

import {
  ProfileOverviewGetInputSchema,
  ProfileOverviewViewSchema,
  ProfileUpdateInputSchema,
  SessionViewSchema,
} from "./session.js";

describe("session and profile contracts", () => {
  it("accepts a SessionView without raw identity fields", () => {
    const parsed = SessionViewSchema.parse({
      profileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      created: true,
      role: "user",
      accountStatus: "active",
      campusStatus: "unverified",
      schoolId: "sch_xidian",
      schoolName: "西安电子科技大学",
      nickname: "南校老鼠",
      avatarPath: null,
      featureFlags: { campusEnforced: false, aiExtract: false },
    });
    expect(parsed.profileId.startsWith("usr_")).toBe(true);
    expect("openid" in parsed).toBe(false);
  });

  it("rejects a nickname that is too long", () => {
    expect(ProfileUpdateInputSchema.safeParse({ nickname: "a".repeat(33) }).success).toBe(false);
    expect(ProfileUpdateInputSchema.safeParse({ nickname: "西电同学" }).success).toBe(true);
    expect(ProfileUpdateInputSchema.safeParse({ setAvatar: true }).success).toBe(true);
  });

  it("validates a public profile overview without private identity fields", () => {
    const profileId = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV";
    expect(
      ProfileOverviewGetInputSchema.parse({
        profileId,
        limit: 10,
        listingsOffset: 30,
        wantedOffset: 60,
      }),
    ).toEqual({
      profileId,
      limit: 10,
      listingsOffset: 30,
      wantedOffset: 60,
    });
    const parsed = ProfileOverviewViewSchema.parse({
      profile: {
        profileId,
        nickname: "西电同学",
        avatarPath: null,
        campusStatus: "verified",
        schoolId: "sch_xidian",
        schoolName: "西安电子科技大学",
        isSelf: false,
      },
      listings: [],
      wanted: [],
      listingsNextOffset: 30,
      wantedNextOffset: null,
      openid: "must-be-stripped",
    });
    expect(parsed).not.toHaveProperty("openid");
    expect(parsed.listingsNextOffset).toBe(30);
  });
});
