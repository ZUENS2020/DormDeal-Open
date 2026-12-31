import { ERROR_MESSAGES, MiniappResponseSchema, type ErrorCode, type MiniappResponse } from "@dormdeal/contracts";
import type { Transport } from "../services/api/client";
import { ApiError } from "../services/api/errors";

export type MockScenario = "success" | "error" | "offline" | "timeout" | "malformed";
export const bootstrapFixture = {
  profileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
  created: false,
  role: "user",
  accountStatus: "active",
  campusStatus: "unverified",
  schoolId: "sch_xidian",
  schoolName: "西安电子科技大学",
  nickname: null,
  avatarPath: null,
  featureFlags: { campusEnforced: false, aiExtract: false },
};
export const pingFixture = { service: "miniapp-api", pong: true };

// Fixtures use only fields already emitted by the existing backend router.
// This module is exclusively imported from tests and pages/dev.
export function createMockTransport(scenario: MockScenario = "success", errorCode: ErrorCode = "INTERNAL"): Transport {
  return async request => {
    if (scenario === "offline") throw new ApiError("OFFLINE");
    if (scenario === "timeout") return new Promise<never>(() => { /* Deliberate test timeout; API client owns the deadline. */ });
    if (scenario === "malformed") return { ok: "invalid" };
    const code = scenario === "error" ? errorCode : "NOT_IMPLEMENTED";
    const supported =
      request.action === "health.ping" ||
      request.action === "session.bootstrap" ||
      request.action === "profile.get" ||
      request.action === "profile.overview.get" ||
      request.action === "profile.update";
    const data =
      request.action === "health.ping"
        ? { ...pingFixture }
        : request.action === "profile.overview.get"
          ? {
              profile: {
                profileId: bootstrapFixture.profileId,
                nickname: bootstrapFixture.nickname,
                avatarPath: bootstrapFixture.avatarPath,
                campusStatus: bootstrapFixture.campusStatus,
                schoolId: null,
                schoolName: null,
                isSelf: true,
              },
              listings: [],
              wanted: [],
              listingsNextOffset: null,
              wantedNextOffset: null,
            }
        : request.action === "profile.update" || request.action === "profile.get"
          ? {
              profileId: bootstrapFixture.profileId,
              nickname:
                request.action === "profile.update" &&
                request.input &&
                typeof request.input === "object" &&
                "nickname" in request.input
                  ? String((request.input as { nickname: unknown }).nickname)
                  : null,
              avatarPath:
                request.action === "profile.update" &&
                request.input &&
                typeof request.input === "object" &&
                (request.input as { setAvatar?: unknown }).setAvatar === true
                  ? `avatars/${bootstrapFixture.profileId}/avatar.jpg`
                  : bootstrapFixture.avatarPath,
              campusStatus: bootstrapFixture.campusStatus,
              schoolId: bootstrapFixture.schoolId,
              schoolName: bootstrapFixture.schoolName,
              isSelf: true,
            }
          : { ...bootstrapFixture };
    const response: MiniappResponse =
      scenario === "success" && supported
        ? { ok: true, data, meta: { requestId: request.requestId } }
        : { ok: false, error: { code, message: ERROR_MESSAGES[code] }, meta: { requestId: request.requestId } };
    return MiniappResponseSchema.parse(response);
  };
}
