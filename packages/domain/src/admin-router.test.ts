import { describe, expect, it } from "vitest";

import { handleAdminRequest } from "./admin-router.js";
import { MemoryAdminOps } from "./admin-ops.js";
import type { AccessTokenVerifier } from "./rbac.js";
import { MemorySchoolPlaceStore } from "./school-places.js";

const accounts = {
  findByAuthUid: async (authUid: string) => {
    if (authUid === "admin_ok") {
      return {
        authUid,
        profileId: null,
        role: "platform_admin" as const,
        schoolId: null,
        status: "active" as const,
      };
    }
    if (authUid === "admin_off") {
      return {
        authUid,
        profileId: null,
        role: "reviewer" as const,
        schoolId: "sch_xidian",
        status: "disabled" as const,
      };
    }
    return null;
  },
};

const tokens: AccessTokenVerifier = {
  verifyAccessToken: async (accessToken) => {
    if (accessToken === "tok_ok") return { kind: "ok", uid: "admin_ok" };
    if (accessToken === "tok_off") return { kind: "ok", uid: "admin_off" };
    if (accessToken === "tok_down") return { kind: "unavailable" };
    return { kind: "invalid" };
  },
};

describe("admin router", () => {
  it("serves health without auth", async () => {
    const { result } = await handleAdminRequest({ httpMethod: "GET", path: "/health" }, {});
    expect(result.statusCode).toBe(200);
  });

  it("rejects missing, unknown, and unverified bearer values", async () => {
    const missing = await handleAdminRequest(
      { httpMethod: "GET", path: "/v1/users", headers: { "x-request-id": "r1" } },
      { accounts, tokens },
    );
    expect(missing.result.statusCode).toBe(401);

    const unknown = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/users",
        headers: { authorization: "Bearer fake-token", "x-request-id": "r2" },
      },
      { accounts, tokens },
    );
    expect(unknown.result.statusCode).toBe(401);

    const bareUid = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/users",
        headers: { authorization: "Bearer admin_ok", "x-request-id": "r-uid" },
      },
      { accounts, tokens },
    );
    expect(bareUid.result.statusCode).toBe(401);

    const unsignedJwt = Buffer.from(JSON.stringify({ sub: "admin_ok" })).toString("base64url");
    const jwt = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/users",
        headers: { authorization: `Bearer aaa.${unsignedJwt}.sig`, "x-request-id": "r-jwt" },
      },
      { accounts, tokens },
    );
    expect(jwt.result.statusCode).toBe(401);
  });

  it("fails closed when the token verifier is missing or unavailable", async () => {
    const noVerifier = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/users",
        headers: { authorization: "Bearer tok_ok", "x-request-id": "r-miss" },
      },
      { accounts },
    );
    expect(noVerifier.result.statusCode).toBe(500);

    const down = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/users",
        headers: { authorization: "Bearer tok_down", "x-request-id": "r-down" },
      },
      { accounts, tokens },
    );
    expect(down.result.statusCode).toBe(500);
  });

  it("forbids disabled admins and stubs remaining routes after a verified token", async () => {
    const disabled = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/users",
        headers: { authorization: "Bearer tok_off", "x-request-id": "r3" },
      },
      { accounts, tokens },
    );
    expect(disabled.result.statusCode).toBe(403);
    const allowed = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/users",
        headers: { authorization: "Bearer tok_ok", "x-request-id": "r4" },
      },
      { accounts, tokens },
    );
    expect(allowed.result.statusCode).toBe(501);
  });

  it("lets platform admins read and replace school places", async () => {
    const catalog = new MemorySchoolPlaceStore();
    const read = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/schools/sch_xidian/catalog",
        headers: { authorization: "Bearer tok_ok", "x-request-id": "r-cat" },
      },
      { accounts, tokens, catalog },
    );
    expect(read.result.statusCode).toBe(200);
    const body = JSON.parse(read.result.body) as { catalog: { places: Array<{ id: string; name: string }> } };
    const places = body.catalog.places.map((item) =>
      item.id === "plc_ms_haitang" ? { ...item, name: "海棠食堂西门" } : item,
    );
    const saved = await handleAdminRequest(
      {
        httpMethod: "PUT",
        path: "/v1/schools/sch_xidian/places",
        headers: { authorization: "Bearer tok_ok", "x-request-id": "r-put" },
        body: { places },
      },
      { accounts, tokens, catalog },
    );
    expect(saved.result.statusCode).toBe(200);
    const next = JSON.parse(saved.result.body) as { catalog: { places: Array<{ id: string; name: string }> } };
    expect(next.catalog.places.find((item) => item.id === "plc_ms_haitang")?.name).toBe("海棠食堂西门");
  });

  it("forbids reviewers from writing school places", async () => {
    const reviewerAccounts = {
      findByAuthUid: async () => ({
        authUid: "admin_ok",
        profileId: null,
        role: "reviewer" as const,
        schoolId: "sch_xidian",
        status: "active" as const,
      }),
    };
    const denied = await handleAdminRequest(
      {
        httpMethod: "PUT",
        path: "/v1/schools/sch_xidian/places",
        headers: { authorization: "Bearer tok_ok", "x-request-id": "r-rev" },
        body: { places: [] },
      },
      { accounts: reviewerAccounts, tokens, catalog: new MemorySchoolPlaceStore() },
    );
    expect(denied.result.statusCode).toBe(403);
  });

  it("reveals campus legal name for moderators with an audit reason", async () => {
    const audits: string[] = [];
    const granted = await handleAdminRequest(
      {
        httpMethod: "POST",
        path: "/v1/users/usr_1/campus-name",
        headers: { authorization: "Bearer tok_ok", "x-request-id": "r-name" },
        body: { reason: "dispute-case-1" },
      },
      {
        accounts,
        tokens,
        campusNames: {
          load: async () => ({ ciphertext: "cipher", schoolId: "sch_xidian" }),
          decrypt: () => "张三",
          audit: async () => {
            audits.push("ok");
          },
        },
      },
    );
    expect(granted.result.statusCode).toBe(200);
    expect(JSON.parse(granted.result.body)).toMatchObject({ ok: true, legalName: "张三" });
    expect(audits).toEqual(["ok"]);
  });

  it("returns the verified admin session on GET /v1/me", async () => {
    const me = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/me",
        headers: { authorization: "Bearer tok_ok", "x-request-id": "r-me" },
      },
      { accounts, tokens },
    );
    expect(me.result.statusCode).toBe(200);
    expect(JSON.parse(me.result.body)).toMatchObject({
      ok: true,
      account: { authUid: "admin_ok", role: "platform_admin", schoolId: null },
    });
  });

  it("serves dashboard, queues, and write decisions when ops are wired", async () => {
    const ops = new MemoryAdminOps();
    ops.content.push({
      id: "lst_1",
      kind: "listing",
      title: "雪碧",
      status: "moderation_pending",
      feedback: "manual_review",
      price: "3",
      schoolId: "sch_xidian",
      ownerId: "usr_1",
      createdAt: "2026-09-17T00:00:00.000Z",
    });
    ops.jobs.push({
      id: "evt_dead",
      kind: "outbox",
      type: "listing.activated",
      status: "dead_letter",
      attempt: 8,
      aggregateId: "lst_1",
      createdAt: "2026-09-17T00:00:00.000Z",
    });
    const dash = await handleAdminRequest(
      { httpMethod: "GET", path: "/v1/dashboard", headers: { authorization: "Bearer tok_ok" } },
      { accounts, tokens, ops },
    );
    expect(dash.result.statusCode).toBe(200);
    expect(JSON.parse(dash.result.body)).toMatchObject({
      ok: true,
      stats: { listingsPending: 1, jobsDeadLetter: 1 },
    });

    const queued = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/moderation/content?status=pending",
        headers: { authorization: "Bearer tok_ok" },
      },
      { accounts, tokens, ops },
    );
    expect(JSON.parse(queued.result.body).items).toHaveLength(1);

    const passed = await handleAdminRequest(
      {
        httpMethod: "POST",
        path: "/v1/moderation/content/lst_1/decision",
        headers: { authorization: "Bearer tok_ok" },
        body: { decision: "pass", reason: "looks-ok-campus-item" },
      },
      { accounts, tokens, ops },
    );
    expect(passed.result.statusCode).toBe(200);
    expect(ops.content[0]?.status).toBe("active");

    const retried = await handleAdminRequest(
      {
        httpMethod: "POST",
        path: "/v1/jobs/evt_dead/retry",
        headers: { authorization: "Bearer tok_ok" },
        body: { reason: "retry-dead-letter-1" },
      },
      { accounts, tokens, ops },
    );
    expect(retried.result.statusCode).toBe(200);
    expect(ops.jobs[0]?.status).toBe("pending");
  });

  it("rejects short reasons and reviewer user-status writes", async () => {
    const ops = new MemoryAdminOps();
    ops.users.push({
      id: "usr_1",
      nickname: "阿源",
      status: "active",
      campusStatus: "verified",
      createdAt: "2026-09-17T00:00:00.000Z",
    });
    const short = await handleAdminRequest(
      {
        httpMethod: "POST",
        path: "/v1/users/usr_1/status",
        headers: { authorization: "Bearer tok_ok" },
        body: { status: "blocked", reason: "short" },
      },
      { accounts, tokens, ops },
    );
    expect(short.result.statusCode).toBe(400);

    const reviewerAccounts = {
      findByAuthUid: async () => ({
        authUid: "admin_ok",
        profileId: null,
        role: "reviewer" as const,
        schoolId: "sch_xidian",
        status: "active" as const,
      }),
    };
    const denied = await handleAdminRequest(
      {
        httpMethod: "POST",
        path: "/v1/users/usr_1/status",
        headers: { authorization: "Bearer tok_ok" },
        body: { status: "blocked", reason: "policy-violation-1" },
      },
      { accounts: reviewerAccounts, tokens, ops },
    );
    expect(denied.result.statusCode).toBe(403);
  });

  it("lists chats and messages for reviewers", async () => {
    const ops = new MemoryAdminOps();
    ops.chats.push({
      id: "imc_1",
      kind: "listing",
      listingId: "lst_1",
      wantedId: null,
      title: "显示器",
      subjectStatus: "sold",
      buyerId: "usr_buyer",
      sellerId: "usr_seller",
      schoolId: "sch_xidian",
      locked: false,
      createdAt: "2026-09-17T00:00:00.000Z",
    });
    ops.chatMessages.imc_1 = [
      {
        messageId: "im_1",
        senderId: "usr_buyer",
        body: "当面交易",
        createdAt: "2026-09-17T01:00:00.000Z",
        source: "im",
      },
    ];
    const listed = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/chats?listingId=lst_1",
        headers: { authorization: "Bearer tok_ok" },
      },
      { accounts, tokens, ops },
    );
    expect(listed.result.statusCode).toBe(200);
    expect(JSON.parse(listed.result.body).items).toHaveLength(1);

    const messages = await handleAdminRequest(
      {
        httpMethod: "GET",
        path: "/v1/chats/imc_1/messages",
        headers: { authorization: "Bearer tok_ok" },
      },
      { accounts, tokens, ops },
    );
    expect(messages.result.statusCode).toBe(200);
    expect(JSON.parse(messages.result.body).items[0].body).toBe("当面交易");
  });

  it("reads and writes app settings for platform admins", async () => {
    const ops = new MemoryAdminOps();
    const loaded = await handleAdminRequest(
      { httpMethod: "GET", path: "/v1/settings", headers: { authorization: "Bearer tok_ok" } },
      { accounts, tokens, ops },
    );
    expect(loaded.result.statusCode).toBe(200);
    expect(JSON.parse(loaded.result.body).settings.ai.moderationModel).toBe("glm-5.3-flashx");

    const saved = await handleAdminRequest(
      {
        httpMethod: "PUT",
        path: "/v1/settings",
        headers: { authorization: "Bearer tok_ok" },
        body: {
          reason: "tune-moderation-prompt",
          settings: {
            ...ops.settings,
            policy: { ...ops.settings.policy, enforceCampus: false },
            ai: { ...ops.settings.ai, moderationModel: "glm-5.3-flashx", moderationEnabled: false },
          },
          categories: ops.categories.map((item) =>
            item.id === "cat_digital" ? { ...item, name: "数码设备", status: "disabled" } : item,
          ),
        },
      },
      { accounts, tokens, ops },
    );
    expect(saved.result.statusCode).toBe(200);
    expect(ops.settings.policy.enforceCampus).toBe(false);
    expect(ops.settings.ai.moderationEnabled).toBe(false);
    expect(ops.categories.find((item) => item.id === "cat_digital")?.name).toBe("数码设备");

    const reviewerAccounts = {
      findByAuthUid: async () => ({
        authUid: "admin_ok",
        profileId: null,
        role: "reviewer" as const,
        schoolId: "sch_xidian",
        status: "active" as const,
      }),
    };
    const denied = await handleAdminRequest(
      {
        httpMethod: "PUT",
        path: "/v1/settings",
        headers: { authorization: "Bearer tok_ok" },
        body: { reason: "reviewer-cannot-write", settings: ops.settings },
      },
      { accounts: reviewerAccounts, tokens, ops },
    );
    expect(denied.result.statusCode).toBe(403);
  });
});
