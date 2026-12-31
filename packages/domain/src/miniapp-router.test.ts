import { describe, expect, it, vi } from "vitest";

import { handleMiniappRequest } from "./miniapp-router.js";
import { MemoryIdempotencyStore } from "./idempotency.js";
import { MemoryAiJobRepository } from "./ai-extraction.js";
import { MemoryImDealStore } from "./im-deal.js";
import { MemoryListingStore } from "./listing.js";
import { MemoryStorageAdapter } from "./listing.js";
import { MemoryRecommendationStore } from "./recommendation.js";
import { MemoryWantedStore } from "./wanted.js";
import { MemoryNotificationStore } from "./notification.js";

function authenticatedDeps() {
  const actor = {
    profileId: "usr_1",
    created: false,
    accountStatus: "active" as const,
    campusStatus: "unverified" as const,
    role: "user" as const,
    nickname: null,
    schoolId: "sch_xidian",
    schoolName: "西安电子科技大学",
  };
  return {
    now: () => 1,
    hmacSecret: "test-secret-that-is-at-least-32-bytes",
    hmacKeyVersion: "v1",
    identity: { openid: "openid-1", appid: "wx_test" },
    profiles: {
      findByOpenidHmac: async () => actor,
      findOrCreateByOpenidHmac: async () => ({ ...actor, created: true }),
    },
  };
}

describe("miniapp router", () => {
  it("answers health.ping without openid", async () => {
    const res = await handleMiniappRequest(
      { action: "health.ping", requestId: "req_health" },
      { now: () => 1, identity: {} },
    );
    expect(res).toMatchObject({
      ok: true,
      data: { service: "miniapp-api", pong: true },
    });
  });

  it("returns UNAUTHENTICATED/no_openid for session.bootstrap", async () => {
    const res = await handleMiniappRequest(
      { action: "session.bootstrap", requestId: "req_boot" },
      { now: () => 1, identity: {} },
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe("UNAUTHENTICATED");
      expect(res.error.message).toBe("no_openid");
    }
  });

  it("returns CAMPUS_REQUIRED before NOT_IMPLEMENTED when campus is unverified", async () => {
    const res = await handleMiniappRequest(
      { action: "listing.publish", requestId: "req_pub" },
      authenticatedDeps(),
    );
    expect(res).toMatchObject({ ok: false, error: { code: "CAMPUS_REQUIRED" } });
  });

  it("routes notification list and idempotent bulk read through the actor-scoped store", async () => {
    const notifications = new MemoryNotificationStore();
    notifications.seed({
      notificationId: "ntf_01",
      kind: "system",
      title: "系统通知",
      body: "欢迎使用 DormDeal",
      count: 1,
      target: { type: "none", id: null },
      readAt: null,
      createdAt: "2026-09-27T00:00:00.000Z",
    });
    const res = await handleMiniappRequest(
      { action: "notification.list", requestId: "req_notification", input: {} },
      { ...authenticatedDeps(), notifications },
    );
    expect(res).toMatchObject({
      ok: true,
      data: { items: [{ notificationId: "ntf_01" }], unreadCount: 1 },
    });
    const read = await handleMiniappRequest(
      { action: "notification.read", requestId: "req_read", input: { all: true } },
      { ...authenticatedDeps(), notifications },
    );
    expect(read).toMatchObject({ ok: true, data: { updated: 1, unreadCount: 0 } });
  });

  it("routes favorite writes through the actor-scoped recommendation store", async () => {
    const listings = new MemoryListingStore();
    const recommendations = new MemoryRecommendationStore();
    const listingId = "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV";
    await listings.create({
      listingId,
      sellerId: "usr_seller",
      schoolId: "sch_xidian",
      campusId: "cmp_xidian_south",
      meetupSpotId: null,
      meetupNote: "",
      categoryId: "cat_digital",
      title: "充电宝",
      description: "功能正常",
      price: "50",
      condition: "八成新",
      status: "active",
      version: 1,
      publishedAt: 1,
      deletedAt: null,
      createdAt: 1,
      updatedAt: 1,
      feedback: "none",
      feedbackMessage: null,
    });
    const res = await handleMiniappRequest(
      {
        action: "favorite.set",
        requestId: "req_fav",
        input: { listingId, favorited: true },
      },
      {
        ...authenticatedDeps(),
        listings,
        storage: new MemoryStorageAdapter(),
        wanted: new MemoryWantedStore(),
        recommendations,
      },
    );
    expect(res).toMatchObject({ ok: true, data: { favorited: true } });
    expect(await recommendations.isFavorite("usr_1", listingId)).toBe(true);
  });

  it("routes recommendation preferences without requiring listing storage", async () => {
    const recommendations = new MemoryRecommendationStore();
    const deps = { ...authenticatedDeps(), recommendations };
    const before = await handleMiniappRequest(
      { action: "recommendation.preference.get", requestId: "req_pref_get", input: {} },
      deps,
    );
    expect(before).toMatchObject({ ok: true, data: { enabled: true } });

    const updated = await handleMiniappRequest(
      {
        action: "recommendation.preference.set",
        requestId: "req_pref_set",
        input: { enabled: false },
      },
      deps,
    );
    expect(updated).toMatchObject({ ok: true, data: { enabled: false } });
    expect(await recommendations.getPreference("usr_1")).toBe(false);
  });

  it("allows listing.remove without campus so owners can take down old posts", async () => {
    const res = await handleMiniappRequest(
      { action: "listing.remove", requestId: "req_remove" },
      authenticatedDeps(),
    );
    expect(res).toMatchObject({ ok: false, error: { code: "INTERNAL" } });
  });

  it("allows deal.transition and IM without campus after unbind", async () => {
    const deal = await handleMiniappRequest(
      { action: "deal.transition", requestId: "req_deal" },
      authenticatedDeps(),
    );
    expect(deal).toMatchObject({ ok: false, error: { code: "INTERNAL" } });
    const im = await handleMiniappRequest(
      { action: "im.userSig.issue", requestId: "req_im" },
      authenticatedDeps(),
    );
    expect(im).toMatchObject({ ok: true, data: { imEnabled: false, userId: "usr_1" } });
  });

  it("dispatches IM thread listing through the domain route", async () => {
    const response = await handleMiniappRequest(
      { action: "im.thread.list", requestId: "req_threads", input: {} },
      {
        ...authenticatedDeps(),
        listings: new MemoryListingStore(),
        im: new MemoryImDealStore(),
      },
    );
    expect(response).toMatchObject({ ok: true, data: { items: [] } });
  });

  it("starts campus ids bind for unverified users", async () => {
    const { MemoryCampusIdsStore } = await import("./campus-ids.js");
    const store = new MemoryCampusIdsStore();
    const res = await handleMiniappRequest(
      { action: "campus.ids.start", requestId: "req_ids", input: { intent: "bind" } },
      {
        ...authenticatedDeps(),
        campusIds: {
          h5PublicUrl: "https://example.test/campus-ids",
          stateSecret: "campus-test-secret-that-is-32b!!",
          store,
        },
      },
    );
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(
        String(res.data && typeof res.data === "object" && "url" in res.data ? res.data.url : ""),
      ).toContain("https://example.test/campus-ids?state=");
    }
  });

  it("replays idempotent session.bootstrap", async () => {
    const store = new MemoryIdempotencyStore();
    let created = 0;
    const deps = {
      now: () => 10,
      hmacSecret: "test-secret-that-is-at-least-32-bytes",
      identity: { openid: "openid-1", appid: "wx_test" },
      idempotency: store,
      profiles: {
        findOrCreateByOpenidHmac: async () => {
          created += 1;
          return {
            profileId: "usr_1",
            created: created === 1,
            accountStatus: "active" as const,
            campusStatus: "unverified" as const,
            role: "user" as const,
          };
        },
      },
    };
    const req = { action: "session.bootstrap", requestId: "req_a" };
    const first = await handleMiniappRequest(req, deps);
    const second = await handleMiniappRequest({ ...req, requestId: "req_b" }, deps);
    expect(first.ok).toBe(true);
    expect(first).not.toHaveProperty("data.identityHmacPrefix");
    expect(second).toEqual(first);
    expect(created).toBe(1);
  });

  it("blocks bootstrap for blocked profiles", async () => {
    const res = await handleMiniappRequest(
      { action: "session.bootstrap", requestId: "req_blocked" },
      {
        now: () => 1,
        hmacSecret: "test-secret-that-is-at-least-32-bytes",
        identity: { openid: "openid-blocked", appid: "wx_test" },
        profiles: {
          findOrCreateByOpenidHmac: async () => ({
            profileId: "usr_blocked",
            created: false,
            accountStatus: "blocked",
            campusStatus: "verified",
            role: "user",
          }),
        },
      },
    );
    expect(res).toMatchObject({ ok: false, error: { code: "ACCOUNT_BLOCKED" } });
  });

  it("keeps a blocked profile mapped while rotating the HMAC key", async () => {
    let receivedPreviousHmac = "";
    const res = await handleMiniappRequest(
      { action: "session.bootstrap", requestId: "req_rotated" },
      {
        now: () => 1,
        hmacSecret: "new-secret-that-is-at-least-32-bytes",
        hmacKeyVersion: "v2",
        previousHmacSecret: "old-secret-that-is-at-least-32-bytes",
        previousHmacKeyVersion: "v1",
        identity: { openid: "openid-blocked", appid: "wx_test" },
        profiles: {
          findOrCreateByOpenidHmac: async (input) => {
            receivedPreviousHmac = input.previousOpenidHmac ?? "";
            return {
              profileId: "usr_blocked",
              created: false,
              accountStatus: "blocked",
              campusStatus: "verified",
              role: "user",
            };
          },
        },
      },
    );

    expect(receivedPreviousHmac).toMatch(/^[a-f0-9]{64}$/);
    expect(res).toMatchObject({ ok: false, error: { code: "ACCOUNT_BLOCKED" } });
  });

  it("fails closed when rotation configuration is incomplete", async () => {
    const findOrCreate = vi.fn();
    const res = await handleMiniappRequest(
      { action: "session.bootstrap", requestId: "req_bad_rotation" },
      {
        now: () => 1,
        hmacSecret: "new-secret-that-is-at-least-32-bytes",
        hmacKeyVersion: "v2",
        previousHmacSecret: "old-secret-that-is-at-least-32-bytes",
        identity: { openid: "openid-1", appid: "wx_test" },
        profiles: { findOrCreateByOpenidHmac: findOrCreate },
      },
    );

    expect(findOrCreate).not.toHaveBeenCalled();
    expect(res).toMatchObject({ ok: false, error: { code: "INTERNAL" } });
  });

  it("fails closed when the trusted context has no AppID", async () => {
    const res = await handleMiniappRequest(
      { action: "session.bootstrap", requestId: "req_no_appid" },
      {
        ...authenticatedDeps(),
        identity: { openid: "openid-1" },
      },
    );
    expect(res).toMatchObject({ ok: false, error: { code: "INTERNAL" } });
  });

  it("queues and reads a seller-owned AI extraction job", async () => {
    const jobs = new MemoryAiJobRepository();
    const listings = new MemoryListingStore();
    const actor = {
      profileId: "usr_1",
      accountStatus: "active" as const,
      role: "user" as const,
      campusStatus: "verified" as const,
      schoolId: "school_1",
    };
    const deps = {
      now: () => 10,
      hmacSecret: "test-secret-that-is-at-least-32-bytes",
      identity: { openid: "openid-1", appid: "wx_test" },
      aiJobs: jobs,
      aiExtractEnabled: true,
      nextAiJobId: () => "aijob_1",
      listings,
      profiles: {
        findOrCreateByOpenidHmac: async () => ({ ...actor, created: false }),
        findByOpenidHmac: async () => actor,
      },
    };
    await listings.create({
      listingId: "lst_1",
      sellerId: actor.profileId,
      schoolId: "school_1",
      campusId: null,
      meetupSpotId: null,
      meetupNote: "",
      categoryId: null,
      title: "",
      description: "",
      price: null,
      condition: null,
      status: "draft",
      version: 1,
      publishedAt: null,
      deletedAt: null,
      createdAt: 1,
      updatedAt: 1,
      feedback: "none",
      feedbackMessage: null,
    });
    await listings.upsertMedia({
      mediaId: "media_1",
      listingId: "lst_1",
      bucketId: "bucket_1",
      objectPath: "private/listing_1/media_1.jpg",
      kind: "image",
      sortOrder: 0,
      moderationStatus: "passed",
      sha256: null,
    });
    const queued = await handleMiniappRequest(
      {
        action: "listing.aiExtract.request",
        requestId: "req_ai",
        input: { listingId: "lst_1", mediaIds: ["media_1"] },
      },
      deps,
    );
    expect(queued).toMatchObject({
      ok: true,
      data: { deduplicated: false, job: { jobId: "aijob_1", status: "queued" } },
    });

    const fetched = await handleMiniappRequest(
      { action: "aiJob.get", requestId: "req_job", input: { jobId: "aijob_1" } },
      deps,
    );
    expect(fetched).toMatchObject({ ok: true, data: { jobId: "aijob_1", listingId: "lst_1" } });
  });

  it("allows AI extraction on pending draft images before publish moderation", async () => {
    const jobs = new MemoryAiJobRepository();
    const listings = new MemoryListingStore();
    const base = authenticatedDeps();
    await listings.create({
      listingId: "lst_1",
      sellerId: "usr_1",
      schoolId: "sch_xidian",
      campusId: null,
      meetupSpotId: null,
      meetupNote: "",
      categoryId: null,
      title: "",
      description: "",
      price: null,
      condition: null,
      status: "draft",
      version: 1,
      publishedAt: null,
      deletedAt: null,
      createdAt: 1,
      updatedAt: 1,
      feedback: "none",
      feedbackMessage: null,
    });
    await listings.upsertMedia({
      mediaId: "media_1",
      listingId: "lst_1",
      bucketId: "bucket_1",
      objectPath: "private/listing_1/media_1.jpg",
      kind: "image",
      sortOrder: 0,
      moderationStatus: "pending",
      sha256: null,
    });

    const response = await handleMiniappRequest(
      {
        action: "listing.aiExtract.request",
        requestId: "req_ai_pending",
        input: { listingId: "lst_1", mediaIds: ["media_1"] },
      },
      {
        ...base,
        enforceCampus: false,
        aiExtractEnabled: true,
        aiJobs: jobs,
        nextAiJobId: () => "aijob_1",
        listings,
      },
    );

    expect(response).toMatchObject({
      ok: true,
      data: { job: { jobId: "aijob_1", status: "queued" }, deduplicated: false },
    });
    expect(await jobs.getForProfile("aijob_1", "usr_1")).toMatchObject({ status: "queued" });
  });

  it("rejects AI extract when media was rejected", async () => {
    const jobs = new MemoryAiJobRepository();
    const listings = new MemoryListingStore();
    const base = authenticatedDeps();
    await listings.create({
      listingId: "lst_1",
      sellerId: "usr_1",
      schoolId: "sch_xidian",
      campusId: null,
      meetupSpotId: null,
      meetupNote: "",
      categoryId: null,
      title: "",
      description: "",
      price: null,
      condition: null,
      status: "draft",
      version: 1,
      publishedAt: null,
      deletedAt: null,
      createdAt: 1,
      updatedAt: 1,
      feedback: "none",
      feedbackMessage: null,
    });
    await listings.upsertMedia({
      mediaId: "media_1",
      listingId: "lst_1",
      bucketId: "bucket_1",
      objectPath: "private/listing_1/media_1.jpg",
      kind: "image",
      sortOrder: 0,
      moderationStatus: "rejected",
      sha256: null,
    });

    const response = await handleMiniappRequest(
      {
        action: "listing.aiExtract.request",
        requestId: "req_ai_rejected",
        input: { listingId: "lst_1", mediaIds: ["media_1"] },
      },
      {
        ...base,
        enforceCampus: false,
        aiExtractEnabled: true,
        aiJobs: jobs,
        nextAiJobId: () => "aijob_1",
        listings,
      },
    );

    expect(response).toMatchObject({ ok: false, error: { code: "INVALID_STATE" } });
    expect(await jobs.getForProfile("aijob_1", "usr_1")).toBeUndefined();
  });

  it("exposes the configured AI extraction feature flag during bootstrap", async () => {
    const response = await handleMiniappRequest(
      { action: "session.bootstrap", requestId: "req_ai_flag" },
      { ...authenticatedDeps(), aiExtractEnabled: true },
    );

    expect(response).toMatchObject({ ok: true, data: { featureFlags: { aiExtract: true } } });
  });
});
