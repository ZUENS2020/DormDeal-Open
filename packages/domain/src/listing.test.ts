import { describe, expect, it } from "vitest";

import { handleMiniappRequest } from "./miniapp-router.js";
import {
  MemoryListingStore,
  MemoryStorageAdapter,
  completeUpload,
  createListingDraft,
  createUploadSession,
  publishListing,
  updateListingDraft,
} from "./listing.js";
import { applyListingModeration, createHeuristicModerationAdapter } from "./moderation.js";
import { MemoryProfileDirectory } from "./profiles.js";
import { MemoryWantedStore } from "./wanted.js";

function actorDeps(listings: MemoryListingStore, storage: MemoryStorageAdapter) {
  const actor = {
    profileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
    created: false,
    accountStatus: "active" as const,
    campusStatus: "unverified" as const,
    role: "user" as const,
    nickname: "南校同学",
    schoolId: "sch_xidian",
    schoolName: "西安电子科技大学",
  };
  return {
    now: () => 1_000,
    hmacSecret: "test-secret-that-is-at-least-32-bytes",
    identity: { openid: "openid-1", appid: "wx_test" },
    enforceCampus: false,
    listings,
    storage,
    profileDirectory: new MemoryProfileDirectory(),
    profiles: {
      findByOpenidHmac: async () => actor,
      findOrCreateByOpenidHmac: async () => ({ ...actor, created: false }),
    },
  };
}

describe("listing draft and publish", () => {
  it("creates, versions, and rejects stale updates", async () => {
    const store = new MemoryListingStore();
    const created = await createListingDraft(store, {
      sellerId: "usr_1",
      now: 10,
      title: "无线鼠标",
      description: "九成新",
      categoryId: "cat_digital",
      price: "45.00",
      condition: "九成新",
      campusCode: "south",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(created.data.meetupNote).toBe("");
    const withPlace = await updateListingDraft(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      expectedVersion: created.data.version,
      now: 15,
      meetupNote: "海棠3号楼下",
    });
    expect(withPlace).toMatchObject({ ok: true, data: { meetupNote: "海棠3号楼下", price: "45" } });
    const stale = await updateListingDraft(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      expectedVersion: 99,
      now: 20,
      title: "无线鼠标 2",
    });
    expect(stale).toMatchObject({ ok: false, code: "CONFLICT" });
  });

  it("publishes through moderation and copies media to the public prefix", async () => {
    const store = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const created = await createListingDraft(store, {
      sellerId: "usr_1",
      now: 10,
      title: "台灯",
      categoryId: "cat_daily",
      price: "20",
      condition: "能用",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const session = await createUploadSession(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      mime: "image/jpeg",
      byteSize: 1200,
      now: 11,
    });
    expect(session.ok).toBe(true);
    if (!session.ok) return;
    await storage.put(session.data.cloudPath);
    const completed = await completeUpload(store, storage, {
      sellerId: "usr_1",
      sessionId: session.data.sessionId,
      now: 12,
    });
    expect(completed.ok).toBe(true);
    const published = await publishListing(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      expectedVersion: 1,
      now: 13,
      requestId: "req_pub",
    });
    expect(published.ok).toBe(true);
    if (!published.ok) return;
    expect(published.data.status).toBe("moderation_pending");
    expect(store.outbox[0]?.eventType).toBe("listing.moderation_requested");
    const moderated = await applyListingModeration(
      store,
      storage,
      createHeuristicModerationAdapter(),
      { listingId: created.data.listingId, now: 14, requestId: "req_mod" },
    );
    expect(moderated.ok).toBe(true);
    if (!moderated.ok) return;
    expect(moderated.data.status).toBe("active");
    expect(moderated.data.price).toBe("20");
    expect(moderated.data.media[0]?.objectPath.startsWith("listing-public/")).toBe(true);
    expect(store.moderation[0]).toMatchObject({
      result: "passed",
      provider: "heuristic-v1",
      severity: "none",
      confidence: 0.7,
    });
    expect(store.moderation[0]?.decisionJson).toMatchObject({ result: "passed" });
    const replay = await applyListingModeration(
      store,
      storage,
      createHeuristicModerationAdapter(),
      { listingId: created.data.listingId, now: 15, requestId: "req_mod2" },
    );
    expect(replay.ok).toBe(true);
    if (!replay.ok) return;
    expect(replay.data.status).toBe("active");
  });

  it("allows media upload while listing is ai_processing", async () => {
    const store = new MemoryListingStore();
    const created = await createListingDraft(store, {
      sellerId: "usr_1",
      now: 10,
      title: "台灯",
      categoryId: "cat_daily",
      price: "20",
      condition: "能用",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const current = await store.get(created.data.listingId);
    expect(current).toBeTruthy();
    if (!current) return;
    await store.save({
      ...current,
      status: "ai_processing",
      version: current.version + 1,
      updatedAt: 11,
    });
    const session = await createUploadSession(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      mime: "image/jpeg",
      byteSize: 1200,
      now: 12,
    });
    expect(session.ok).toBe(true);
  });

  it("blocks publish while listing is still ai_processing", async () => {
    const store = new MemoryListingStore();
    const created = await createListingDraft(store, {
      sellerId: "usr_1",
      now: 10,
      title: "台灯",
      categoryId: "cat_daily",
      price: "20",
      condition: "能用",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const current = await store.get(created.data.listingId);
    expect(current).toBeTruthy();
    if (!current) return;
    await store.save({
      ...current,
      status: "ai_processing",
      version: current.version + 1,
      updatedAt: 11,
    });
    const published = await publishListing(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      expectedVersion: current.version + 1,
      now: 12,
      requestId: "req_ai_pub",
    });
    expect(published).toMatchObject({ ok: false, code: "INVALID_STATE" });
  });

  it("keeps prohibited listings invisible", async () => {
    const store = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const created = await createListingDraft(store, {
      sellerId: "usr_1",
      now: 10,
      title: "代开发票",
      categoryId: "cat_other",
      price: "10",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const session = await createUploadSession(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      mime: "image/png",
      byteSize: 10,
      now: 11,
    });
    if (!session.ok) return;
    await storage.put(session.data.cloudPath);
    await completeUpload(store, storage, {
      sellerId: "usr_1",
      sessionId: session.data.sessionId,
      now: 12,
    });
    await publishListing(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      expectedVersion: 1,
      now: 13,
      requestId: "req_bad",
    });
    const moderated = await applyListingModeration(
      store,
      storage,
      createHeuristicModerationAdapter(),
      { listingId: created.data.listingId, now: 14, requestId: "req_mod" },
    );
    expect(moderated).toMatchObject({
      ok: true,
      data: { status: "blocked", feedback: "blocked" },
    });
    expect(store.outbox).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "listing.blocked",
          aggregateId: created.data.listingId,
          payload: expect.objectContaining({ profileId: "usr_1" }),
        }),
      ]),
    );
  });

  it("notifies the seller when moderation requires edits", async () => {
    const store = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const created = await createListingDraft(store, {
      sellerId: "usr_1",
      now: 10,
      title: "信息不完整的商品",
      categoryId: "cat_other",
      price: "10",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const session = await createUploadSession(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      mime: "image/png",
      byteSize: 10,
      now: 11,
    });
    expect(session.ok).toBe(true);
    if (!session.ok) return;
    await storage.put(session.data.cloudPath);
    await completeUpload(store, storage, {
      sellerId: "usr_1",
      sessionId: session.data.sessionId,
      now: 12,
    });
    await publishListing(store, {
      sellerId: "usr_1",
      listingId: created.data.listingId,
      expectedVersion: 1,
      now: 13,
      requestId: "req_incomplete",
    });

    const moderated = await applyListingModeration(
      store,
      storage,
      {
        review: async () => ({
          result: "needs_edit",
          labels: ["missing_details"],
          severity: "low",
          confidence: 0.9,
          provider: "test",
          providerRequestId: "provider_req_1",
          message: "请补充商品详情",
        }),
      },
      { listingId: created.data.listingId, now: 14, requestId: "req_mod_needs_edit" },
    );

    expect(moderated).toMatchObject({
      ok: true,
      data: { status: "needs_edit", feedback: "needs_edit" },
    });
    expect(store.outbox).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          eventType: "listing.needs_edit",
          aggregateId: created.data.listingId,
          payload: expect.objectContaining({ profileId: "usr_1" }),
        }),
      ]),
    );
  });

  it("lets unverified users draft when campus is not enforced", async () => {
    const listings = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const res = await handleMiniappRequest(
      { action: "listing.draft.create", requestId: "req_draft", input: { title: "鼠标" } },
      actorDeps(listings, storage),
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatchObject({ title: "鼠标", status: "draft" });
  });

  it("searches active listings with vector ranking", async () => {
    const listings = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const empty = await handleMiniappRequest(
      { action: "listing.search", requestId: "req_search", input: { query: "充电宝" } },
      actorDeps(listings, storage),
    );
    expect(empty).toMatchObject({ ok: true, data: { ranking: "semantic", items: [] } });
  });

  it("lists the seller's drafts separately from selling posts and lets them take one down", async () => {
    const listings = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const sellerId = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV";
    const drafted = await createListingDraft(listings, {
      sellerId,
      now: 10,
      title: "未发完的鼠标",
      price: "20",
      categoryId: "cat_digital",
    });
    expect(drafted.ok).toBe(true);
    await listings.create({
      listingId: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      sellerId,
      schoolId: "sch_xidian",
      campusId: "cmp_xidian_south",
      meetupSpotId: null,
      meetupNote: "",
      categoryId: "cat_books",
      title: "高数",
      description: "",
      price: "50",
      condition: "八成新",
      status: "active",
      version: 1,
      publishedAt: 20,
      deletedAt: null,
      createdAt: 20,
      updatedAt: 20,
      feedback: "none",
      feedbackMessage: null,
    });
    const deps = actorDeps(listings, storage);
    const drafts = await handleMiniappRequest(
      { action: "listing.mine", requestId: "req_mine_drafts", input: { bucket: "drafts" } },
      deps,
    );
    expect(drafts).toMatchObject({
      ok: true,
      data: { bucket: "drafts", counts: { selling: 1, drafts: 1, ended: 0 } },
    });
    if (!drafts.ok) return;
    const draftItems = (
      drafts.data as {
        items: Array<{ title: string; price: string | null; description?: unknown }>;
      }
    ).items;
    expect(draftItems.map((item) => item.title)).toEqual(["未发完的鼠标"]);
    expect(draftItems[0]?.price).toBe("20");
    expect(draftItems[0]).not.toHaveProperty("description");
    const countsOnly = await handleMiniappRequest(
      { action: "listing.mine", requestId: "req_mine_counts", input: { includeItems: false } },
      deps,
    );
    expect(countsOnly).toMatchObject({
      ok: true,
      data: { items: [], counts: { selling: 1, drafts: 1, ended: 0 } },
    });
    const selling = await handleMiniappRequest(
      { action: "listing.mine", requestId: "req_mine_selling", input: { bucket: "selling" } },
      deps,
    );
    if (!selling.ok) return;
    const sellingItems = (
      selling.data as { items: Array<{ title: string; price: string | null; location: string }> }
    ).items;
    expect(sellingItems.map((item) => item.title)).toEqual(["高数"]);
    expect(sellingItems[0]).toMatchObject({ price: "50", location: "南校区" });
    const removed = await handleMiniappRequest(
      {
        action: "listing.remove",
        requestId: "req_remove",
        input: { listingId: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV", expectedVersion: 1 },
      },
      deps,
    );
    expect(removed).toMatchObject({ ok: true, data: { status: "removed", isOwner: true } });
    const ended = await handleMiniappRequest(
      { action: "listing.mine", requestId: "req_mine_ended", input: { bucket: "ended" } },
      deps,
    );
    expect(ended).toMatchObject({
      ok: true,
      data: { bucket: "ended", counts: { selling: 0, drafts: 1, ended: 1 } },
    });
    const snapshot = await handleMiniappRequest(
      { action: "me.snapshot", requestId: "req_snap", input: {} },
      { ...deps, wanted: new MemoryWantedStore() },
    );
    expect(snapshot).toMatchObject({
      ok: true,
      data: {
        listings: { selling: 0, drafts: 1, ended: 1 },
        wanted: { open: 0, closed: 0 },
      },
    });
  });

  it("updates a nickname for the current user", async () => {
    const listings = new MemoryListingStore();
    const storage = new MemoryStorageAdapter();
    const deps = actorDeps(listings, storage);
    deps.profileDirectory.seed({
      profileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      nickname: "南校同学",
      accountStatus: "active",
      campusStatus: "unverified",
      role: "user",
      schoolId: "sch_xidian",
      schoolName: "西安电子科技大学",
    });
    const res = await handleMiniappRequest(
      { action: "profile.update", requestId: "req_nick", input: { nickname: "北校同学" } },
      deps,
    );
    expect(res).toMatchObject({
      ok: true,
      data: { nickname: "北校同学", avatarPath: null, isSelf: true },
    });
  });
});
