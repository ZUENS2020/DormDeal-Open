import { describe, expect, it } from "vitest";

import { canPublish, evaluatePolicy } from "./policy.js";

describe("policy engine", () => {
  it("blocks unpublished listing when campus is not verified", () => {
    const decision = canPublish({
      accountStatus: "active",
      campusStatus: "unverified",
      role: "user",
    });
    expect(decision).toEqual({ allow: false, code: "CAMPUS_REQUIRED" });
  });

  it("blocks blocked accounts before campus checks", () => {
    const decision = evaluatePolicy({
      accountStatus: "blocked",
      campusStatus: "verified",
      role: "user",
      action: "listing.publish",
    });
    expect(decision).toEqual({ allow: false, code: "ACCOUNT_BLOCKED" });
  });

  it("skips campus gate when enforceCampus is false", () => {
    expect(
      canPublish({
        accountStatus: "active",
        campusStatus: "unverified",
        role: "user",
        enforceCampus: false,
      }),
    ).toEqual({ allow: true });
  });

  it("allows verified users to publish", () => {
    expect(
      canPublish({
        accountStatus: "active",
        campusStatus: "verified",
        role: "user",
      }),
    ).toEqual({ allow: true });
  });

  it("forbids ordinary users from admin.moderate", () => {
    expect(
      evaluatePolicy({
        accountStatus: "active",
        campusStatus: "verified",
        role: "user",
        action: "admin.moderate",
      }),
    ).toEqual({ allow: false, code: "FORBIDDEN" });
  });

  it("allows reviewer and platform_admin to moderate", () => {
    for (const role of ["reviewer", "moderator", "school_admin", "platform_admin"] as const) {
      expect(
        evaluatePolicy({
          accountStatus: "active",
          campusStatus: "unverified",
          role,
          action: "admin.moderate",
        }),
      ).toEqual({ allow: true });
    }
  });

  it("forbids cross-school writes for ordinary users", () => {
    expect(
      evaluatePolicy({
        accountStatus: "active",
        campusStatus: "verified",
        role: "user",
        action: "listing.publish",
        sameSchool: false,
      }),
    ).toEqual({ allow: false, code: "FORBIDDEN" });
  });

  it("allows deal.transition without campus verification", () => {
    expect(
      evaluatePolicy({
        accountStatus: "active",
        campusStatus: "unverified",
        role: "user",
        action: "deal.transition",
      }),
    ).toEqual({ allow: true });
  });

  it("still requires campus for publish and offers", () => {
    expect(
      evaluatePolicy({
        accountStatus: "active",
        campusStatus: "unverified",
        role: "user",
        action: "offer.create",
      }),
    ).toEqual({ allow: false, code: "CAMPUS_REQUIRED" });
  });
});
