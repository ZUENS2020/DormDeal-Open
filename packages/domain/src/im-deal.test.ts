import { describe, expect, it } from "vitest";

import {
  MemoryImDealStore,
  cancelLock,
  confirmLock,
  issueUserSig,
  listThreads,
  openContext,
  sendMessage,
} from "./im-deal.js";
import { MemoryListingStore } from "./listing.js";
import { MemoryProfileDirectory } from "./profiles.js";
import { MemoryWantedStore, createWanted, listMineWanted } from "./wanted.js";

const SELLER = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const BUYER = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAW";
const OTHER = "usr_01ARZ3NDEKTSV4RRFFQ69G5FAX";
const LISTING_ID = "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV";

async function seedListing(status: "active" | "reserved" | "removed" = "active") {
  const listings = new MemoryListingStore();
  await listings.create({
    listingId: LISTING_ID,
    sellerId: SELLER,
    schoolId: "sch_xidian",
    campusId: "cmp_xidian_south",
    meetupSpotId: null,
    meetupNote: "",
    categoryId: "cat_books",
    title: "高数",
    description: "",
    price: "50",
    condition: "八成新",
    status,
    version: 1,
    publishedAt: 20,
    deletedAt: null,
    createdAt: 20,
    updatedAt: 20,
    feedback: "none",
    feedbackMessage: null,
  });
  return listings;
}

describe("issueUserSig", () => {
  it("stays disabled without IM credentials", () => {
    expect(issueUserSig(BUYER)).toMatchObject({
      imEnabled: false,
      userId: BUYER,
      userSig: null,
    });
  });

  it("issues a TIM UserSig when IM is enabled", () => {
    const issued = issueUserSig(BUYER, {
      enabled: true,
      sdkAppId: "1400000000",
      secretKey: "im-secret-key-for-tests",
    });
    expect(issued.imEnabled).toBe(true);
    expect(issued.sdkAppId).toBe(1400000000);
    expect(issued.userSig).toEqual(expect.any(String));
    expect(issued.userSig?.includes("=")).toBe(false);
    expect(issued.userSig?.includes("+")).toBe(false);
    expect(issued.userSig?.includes("/")).toBe(false);
  });
});

describe("openContext / dual confirm lock", () => {
  it("lists threads with last-message previews without serial N+1 stalls", async () => {
    const listings = await seedListing();
    const im = new MemoryImDealStore();
    const opened = await openContext(im, listings, {
      actorId: BUYER,
      listingId: LISTING_ID,
      now: 100,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    await sendMessage(im, listings, {
      actorId: BUYER,
      contextId: opened.data.contextId,
      clientMessageId: "cmsg_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      body: "还在吗",
      now: 110,
    });
    const threads = await listThreads(im, listings, { actorId: BUYER, limit: 10 });
    expect(threads).toEqual([
      expect.objectContaining({
        contextId: opened.data.contextId,
        lastBody: "还在吗",
        listingTitle: "高数",
      }),
    ]);
  });

  it("surfaces peer nickname, campus status, and school on context and threads", async () => {
    const listings = await seedListing();
    const im = new MemoryImDealStore();
    const directory = new MemoryProfileDirectory();
    directory.seed({
      profileId: SELLER,
      nickname: "南校卖家",
      avatarPath: "avatars/prf_seller/avatar.jpg",
      accountStatus: "active",
      campusStatus: "verified",
      role: "user",
      schoolId: "sch_xidian",
      schoolName: "西安电子科技大学",
    });
    const opened = await openContext(im, listings, {
      actorId: BUYER,
      listingId: LISTING_ID,
      now: 100,
      directory,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.data).toMatchObject({
      peerNickname: "南校卖家",
      peerAvatarPath: "avatars/prf_seller/avatar.jpg",
      peerCampusStatus: "verified",
      peerSchoolName: "西安电子科技大学",
      peerUserId: SELLER,
    });
    const threads = await listThreads(im, listings, {
      actorId: BUYER,
      limit: 10,
      directory,
    });
    expect(threads).toEqual([
      expect.objectContaining({
        contextId: opened.data.contextId,
        peerNickname: "南校卖家",
        peerAvatarPath: "avatars/prf_seller/avatar.jpg",
        peerCampusStatus: "verified",
        peerSchoolName: "西安电子科技大学",
      }),
    ]);
  });

  it("hides school name for unverified peers so inbox rows stay distinguishable", async () => {
    const listings = await seedListing();
    const im = new MemoryImDealStore();
    const directory = new MemoryProfileDirectory();
    directory.seed({
      profileId: SELLER,
      nickname: null,
      accountStatus: "active",
      campusStatus: "unverified",
      role: "user",
      schoolId: "sch_xidian",
      schoolName: "西安电子科技大学",
    });
    const opened = await openContext(im, listings, {
      actorId: BUYER,
      listingId: LISTING_ID,
      now: 100,
      directory,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.data.peerNickname).toBeNull();
    expect(opened.data.peerCampusStatus).toBe("unverified");
    expect(opened.data.peerSchoolName).toBeNull();
  });

  it("lets a buyer open a thread and send text", async () => {
    const listings = await seedListing();
    const im = new MemoryImDealStore();
    const opened = await openContext(im, listings, {
      actorId: BUYER,
      listingId: LISTING_ID,
      now: 100,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.data.myRole).toBe("buyer");
    expect(opened.data.peerUserId).toBe(SELLER);
    expect(opened.data.canConfirm).toBe(true);
    const sent = await sendMessage(im, listings, {
      actorId: BUYER,
      contextId: opened.data.contextId,
      clientMessageId: "cmsg_01ARZ3NDEKTSV4RRFFQ69G5FAW",
      body: "还在吗",
      now: 110,
    });
    expect(sent).toMatchObject({
      ok: true,
      data: { message: { body: "还在吗", senderId: BUYER }, deduplicated: false },
    });
    const again = await sendMessage(im, listings, {
      actorId: BUYER,
      contextId: opened.data.contextId,
      clientMessageId: "cmsg_01ARZ3NDEKTSV4RRFFQ69G5FAW",
      body: "还在吗",
      now: 120,
    });
    expect(again).toMatchObject({
      ok: true,
      data: {
        deduplicated: true,
        message: { messageId: sent.ok ? sent.data.message.messageId : "" },
      },
    });
  });

  it("forbids the seller from opening a buyer thread", async () => {
    const listings = await seedListing();
    const im = new MemoryImDealStore();
    const opened = await openContext(im, listings, {
      actorId: SELLER,
      listingId: LISTING_ID,
      now: 100,
    });
    expect(opened).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });

  it("locks the listing after both sides confirm and restores it on cancel", async () => {
    const listings = await seedListing();
    const im = new MemoryImDealStore();
    const directory = new MemoryProfileDirectory();
    directory.seed({
      profileId: SELLER,
      nickname: "卖家",
      accountStatus: "active",
      campusStatus: "verified",
      role: "user",
      schoolId: "sch_xidian",
      schoolName: "西安电子科技大学",
    });
    const opened = await openContext(im, listings, {
      actorId: BUYER,
      listingId: LISTING_ID,
      now: 100,
      directory,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const buyerConfirm = await confirmLock(im, listings, {
      actorId: BUYER,
      contextId: opened.data.contextId,
      now: 120,
      requestId: "req_b",
      directory,
    });
    expect(buyerConfirm).toMatchObject({
      ok: true,
      data: { iConfirmed: true, locked: false, listingStatus: "active" },
    });
    const outsider = await confirmLock(im, listings, {
      actorId: OTHER,
      contextId: opened.data.contextId,
      now: 125,
      requestId: "req_x",
    });
    expect(outsider).toMatchObject({ ok: false, code: "FORBIDDEN" });
    const sellerConfirm = await confirmLock(im, listings, {
      actorId: SELLER,
      contextId: opened.data.contextId,
      now: 130,
      requestId: "req_s",
      directory,
    });
    expect(sellerConfirm).toMatchObject({
      ok: true,
      data: { locked: true, listingStatus: "reserved", canCancel: true },
    });
    const listing = await listings.get(LISTING_ID);
    expect(listing?.status).toBe("reserved");
    expect(listing?.version).toBe(2);

    const otherOpen = await openContext(im, listings, {
      actorId: OTHER,
      listingId: LISTING_ID,
      now: 140,
    });
    expect(otherOpen).toMatchObject({ ok: false, code: "INVALID_STATE" });

    const cancelled = await cancelLock(im, listings, {
      actorId: BUYER,
      contextId: opened.data.contextId,
      now: 160,
      requestId: "req_c",
      directory,
    });
    expect(cancelled).toMatchObject({
      ok: true,
      data: { locked: false, iConfirmed: false, listingStatus: "active" },
    });
    expect((await listings.get(LISTING_ID))?.status).toBe("active");
  });

  it("keeps both confirm timestamps when buyer and seller confirm concurrently", async () => {
    const listings = await seedListing();
    const im = new MemoryImDealStore();
    const opened = await openContext(im, listings, {
      actorId: BUYER,
      listingId: LISTING_ID,
      now: 100,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    const [buyerConfirm, sellerConfirm] = await Promise.all([
      confirmLock(im, listings, {
        actorId: BUYER,
        contextId: opened.data.contextId,
        now: 120,
        requestId: "req_b_race",
      }),
      confirmLock(im, listings, {
        actorId: SELLER,
        contextId: opened.data.contextId,
        now: 121,
        requestId: "req_s_race",
      }),
    ]);
    expect(buyerConfirm.ok).toBe(true);
    expect(sellerConfirm.ok).toBe(true);
    const context = await im.get(opened.data.contextId);
    expect(context?.buyerConfirmedAt).toBeTruthy();
    expect(context?.sellerConfirmedAt).toBeTruthy();
    expect(context?.dealId).toBeTruthy();
    expect((await listings.get(LISTING_ID))?.status).toBe("reserved");
  });

  it("heals when both sides already confirmed but the lock never finished", async () => {
    const listings = await seedListing();
    const im = new MemoryImDealStore();
    const opened = await openContext(im, listings, {
      actorId: BUYER,
      listingId: LISTING_ID,
      now: 100,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    await im.saveConfirmSide({
      contextId: opened.data.contextId,
      role: "buyer",
      confirmedAt: 120,
      updatedAt: 120,
    });
    await im.saveConfirmSide({
      contextId: opened.data.contextId,
      role: "seller",
      confirmedAt: 121,
      updatedAt: 121,
    });
    expect((await listings.get(LISTING_ID))?.status).toBe("active");
    const healed = await confirmLock(im, listings, {
      actorId: BUYER,
      contextId: opened.data.contextId,
      now: 130,
      requestId: "req_heal",
    });
    expect(healed).toMatchObject({
      ok: true,
      data: { locked: true, listingStatus: "reserved", iConfirmed: true },
    });
    expect((await listings.get(LISTING_ID))?.status).toBe("reserved");
    expect((await im.get(opened.data.contextId))?.dealId).toBeTruthy();
  });

  it("heals reserved listings that lost their Deal mid-flight", async () => {
    const listings = await seedListing();
    const im = new MemoryImDealStore();
    const opened = await openContext(im, listings, {
      actorId: BUYER,
      listingId: LISTING_ID,
      now: 100,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    await im.saveConfirmSide({
      contextId: opened.data.contextId,
      role: "buyer",
      confirmedAt: 120,
      updatedAt: 120,
    });
    await im.saveConfirmSide({
      contextId: opened.data.contextId,
      role: "seller",
      confirmedAt: 121,
      updatedAt: 121,
    });
    const snapshot = await listings.get(LISTING_ID);
    expect(snapshot).toBeTruthy();
    if (!snapshot) return;
    await listings.save({
      ...snapshot,
      status: "reserved",
      version: snapshot.version + 1,
      updatedAt: 125,
    });
    expect((await listings.get(LISTING_ID))?.status).toBe("reserved");
    expect((await im.get(opened.data.contextId))?.dealId).toBeNull();

    const healed = await confirmLock(im, listings, {
      actorId: SELLER,
      contextId: opened.data.contextId,
      now: 130,
      requestId: "req_orphan",
    });
    expect(healed).toMatchObject({
      ok: true,
      data: { locked: true, listingStatus: "reserved" },
    });
    expect((await im.get(opened.data.contextId))?.dealId).toBeTruthy();
    expect((await listings.get(LISTING_ID))?.status).toBe("reserved");
  });
});

describe("wanted openContext / dual confirm lock", () => {
  it("lets a seller open a wanted thread, forbids the buyer, and locks after both confirm", async () => {
    const listings = await seedListing();
    const wanted = new MemoryWantedStore();
    const created = await createWanted(wanted, {
      buyerId: BUYER,
      now: 10,
      title: "求购高数",
      maxPrice: "80",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const wantedId = created.data.wantedId;
    const im = new MemoryImDealStore();
    const directory = new MemoryProfileDirectory();
    directory.seed({
      profileId: BUYER,
      nickname: "求购人",
      accountStatus: "active",
      campusStatus: "verified",
      role: "user",
      schoolId: "sch_xidian",
      schoolName: "西安电子科技大学",
    });

    const buyerOpen = await openContext(im, listings, {
      actorId: BUYER,
      wantedId,
      now: 100,
      wanted,
    });
    expect(buyerOpen).toMatchObject({ ok: false, code: "FORBIDDEN" });

    const opened = await openContext(im, listings, {
      actorId: SELLER,
      wantedId,
      now: 100,
      wanted,
      directory,
    });
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(opened.data).toMatchObject({
      kind: "wanted",
      wantedId,
      listingId: null,
      myRole: "seller",
      peerUserId: BUYER,
      canConfirm: true,
    });

    const sent = await sendMessage(im, listings, {
      actorId: SELLER,
      contextId: opened.data.contextId,
      clientMessageId: "cmsg_01ARZ3NDEKTSV4RRFFQ69G5FAX",
      body: "我有一本",
      now: 110,
      wanted,
    });
    expect(sent).toMatchObject({ ok: true, data: { message: { body: "我有一本", senderId: SELLER } } });

    const sellerConfirm = await confirmLock(im, listings, {
      actorId: SELLER,
      contextId: opened.data.contextId,
      now: 120,
      requestId: "req_ws",
      wanted,
      directory,
    });
    expect(sellerConfirm).toMatchObject({
      ok: true,
      data: { iConfirmed: true, locked: false, listingStatus: "active", kind: "wanted" },
    });

    const buyerConfirm = await confirmLock(im, listings, {
      actorId: BUYER,
      contextId: opened.data.contextId,
      now: 130,
      requestId: "req_wb",
      wanted,
      directory,
    });
    expect(buyerConfirm).toMatchObject({
      ok: true,
      data: { locked: true, listingStatus: "reserved", canCancel: true, kind: "wanted" },
    });
    expect((await wanted.get(wantedId))?.status).toBe("reserved");
    expect((await listings.get(LISTING_ID))?.status).toBe("active");

    const plaza = await wanted.listActiveForSearch({ schoolId: "sch_xidian", limit: 10 });
    expect(plaza.map((row) => row.wantedId)).not.toContain(wantedId);
    const mine = await listMineWanted(wanted, BUYER, "open");
    expect(mine.items.map((item) => item.id)).toContain(wantedId);

    const otherOpen = await openContext(im, listings, {
      actorId: OTHER,
      wantedId,
      now: 140,
      wanted,
    });
    expect(otherOpen).toMatchObject({ ok: false, code: "INVALID_STATE" });

    const cancelled = await cancelLock(im, listings, {
      actorId: BUYER,
      contextId: opened.data.contextId,
      now: 160,
      requestId: "req_wc",
      wanted,
      directory,
    });
    expect(cancelled).toMatchObject({
      ok: true,
      data: { locked: false, iConfirmed: false, listingStatus: "active", kind: "wanted" },
    });
    expect((await wanted.get(wantedId))?.status).toBe("active");
  });
});
