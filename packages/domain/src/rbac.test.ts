import { describe, expect, it } from "vitest";

import { canAccessSchool, extractBearerToken, isAdminRole, mapAuthUidToAdmin } from "./rbac.js";

const schoolAdmin = {
  authUid: "auth_school",
  profileId: "usr_1",
  role: "school_admin" as const,
  schoolId: "sch_xidian",
  status: "active" as const,
};

describe("admin rbac", () => {
  it("maps only active admin_accounts rows", () => {
    expect(mapAuthUidToAdmin([schoolAdmin], "auth_school")).toEqual(schoolAdmin);
    expect(
      mapAuthUidToAdmin([{ ...schoolAdmin, status: "disabled" }], "auth_school"),
    ).toBeUndefined();
  });

  it("scopes school_admin and lets platform_admin through", () => {
    expect(canAccessSchool(schoolAdmin, "sch_xidian")).toBe(true);
    expect(canAccessSchool(schoolAdmin, "sch_other")).toBe(false);
    expect(
      canAccessSchool(
        { ...schoolAdmin, role: "platform_admin", schoolId: null },
        "sch_other",
      ),
    ).toBe(true);
  });

  it("accepts Spec roles and rejects the old SQL aliases", () => {
    expect(isAdminRole("reviewer")).toBe(true);
    expect(isAdminRole("platform_admin")).toBe(true);
    expect(isAdminRole("superadmin")).toBe(false);
    expect(isAdminRole("admin")).toBe(false);
  });

  it("extracts the Bearer token without treating it as a uid", () => {
    expect(extractBearerToken("Bearer tok_ok")).toBe("tok_ok");
    expect(extractBearerToken("Bearer 2097710310593818626")).toBe("2097710310593818626");
    expect(extractBearerToken("")).toBeUndefined();
    expect(extractBearerToken("Basic abc")).toBeUndefined();
  });
});
