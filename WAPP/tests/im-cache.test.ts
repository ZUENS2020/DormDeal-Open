import { describe, expect, it } from "vitest";
import type { ImThreadCard } from "@dormdeal/contracts";
import {
  getCachedContext,
  getCachedMessages,
  seedContextFromThread,
  setCachedContext,
  setCachedMessages,
  setCachedThreads,
  getCachedThreads,
  invalidateImThreadCache,
} from "../services/im-cache";

const CONTEXT = "imc_01ARZ3NDEKTSV4RRFFQ69G5FAV";

const card: ImThreadCard = {
  contextId: CONTEXT,
  kind: "listing",
  listingId: "lst_01ARZ3NDEKTSV4RRFFQ69G5FAV",
  wantedId: null,
  listingTitle: "台灯",
  listingStatus: "active",
  coverPath: null,
  peerNickname: "同学甲",
  peerCampusStatus: "verified",
  peerSchoolName: "西安电子科技大学",
  lastBody: "还在吗",
  lastAt: 1,
  myRole: "buyer",
  peerUserId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
  locked: false,
};

describe("im-cache", () => {
  it("seeds a header context from inbox cards without clobbering fresher deal.get data", () => {
    invalidateImThreadCache();
    seedContextFromThread(card);
    expect(getCachedContext(CONTEXT)?.listingTitle).toBe("台灯");
    expect(getCachedContext(CONTEXT)?.canConfirm).toBe(false);

    setCachedContext({
      ...getCachedContext(CONTEXT)!,
      canConfirm: true,
      confirmHint: "确认成交",
      listingPrice: "25",
    });
    seedContextFromThread(card);
    expect(getCachedContext(CONTEXT)?.canConfirm).toBe(true);
    expect(getCachedContext(CONTEXT)?.listingPrice).toBe("25");
  });

  it("keeps thread list and message bubbles for instant re-entry", () => {
    setCachedThreads({ items: [card] });
    expect(getCachedThreads()?.items).toHaveLength(1);
    setCachedMessages(CONTEXT, [
      { messageId: "144115-1", senderId: "usr_1", mine: true, body: "hi", createdAt: 1 },
    ]);
    expect(getCachedMessages(CONTEXT)?.[0]?.body).toBe("hi");
  });
});
