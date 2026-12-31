import { describe, expect, it } from "vitest";

import { campusEnforced, campusIdsEnv, cloudBaseAuthBase, requireCloudBaseEnvId } from "./env.js";

describe("CloudBase environment resolution", () => {
  it("requires an explicit valid environment id", () => {
    expect(() => requireCloudBaseEnvId({})).toThrow("cloudbase_env_id_missing_or_invalid");
    expect(() => requireCloudBaseEnvId({ CLOUDBASE_ENV_ID: "bad env" })).toThrow(
      "cloudbase_env_id_missing_or_invalid",
    );
  });

  it("builds Auth URLs only from the configured environment", () => {
    expect(cloudBaseAuthBase({ CLOUDBASE_ENV_ID: "dormdeal-prod-123" })).toBe(
      "https://dormdeal-prod-123.api.tcloudbasegateway.com",
    );
  });

  it("treats ENFORCE_CAMPUS=0 as a weekend waiver", () => {
    expect(campusEnforced({})).toBe(true);
    expect(campusEnforced({ ENFORCE_CAMPUS: "0" })).toBe(false);
    expect(campusEnforced({ ENFORCE_CAMPUS: "false" })).toBe(false);
  });

  it("keeps unapproved IDS fields empty until the school replies", () => {
    expect(campusIdsEnv({}).loginUrl).toBe("");
    expect(campusIdsEnv({ IDS_CAS_ALLOW_MOCK: "1" }).allowMock).toBe(true);
  });
});
