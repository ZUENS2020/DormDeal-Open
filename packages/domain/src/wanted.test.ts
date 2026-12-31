import { describe, expect, it } from "vitest";

import { MemoryStorageAdapter } from "./listing.js";
import { MemoryWantedStore, attachWantedMedia, createWanted, getWanted, listMineWanted } from "./wanted.js";

describe("wanted media attach", () => {
  it("copies owner drafts to listing-public and returns them on the view", async () => {
    const store = new MemoryWantedStore();
    const storage = new MemoryStorageAdapter();
    const created = await createWanted(store, {
      buyerId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      now: 10,
      title: "高数",
      description: "同济七版",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const mediaId = "med_01ARZ3NDEKTSV4RRFFQ69G5FAV";
    const draftPath = `listing-drafts/usr_01ARZ3NDEKTSV4RRFFQ69G5FAV/${created.data.wantedId}/${mediaId}.jpg`;
    await storage.put(draftPath);
    const attached = await attachWantedMedia(store, storage, {
      buyerId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      wantedId: created.data.wantedId,
      objectPaths: [draftPath],
    });
    expect(attached).toMatchObject({
      ok: true,
      data: {
        wantedId: created.data.wantedId,
        media: [
          {
            mediaId,
            objectPath: `listing-public/sch_xidian/${created.data.wantedId}/${mediaId}.jpg`,
            sortOrder: 0,
          },
        ],
      },
    });
  });

  it("lists the buyer's open wanted posts", async () => {
    const store = new MemoryWantedStore();
    const created = await createWanted(store, {
      buyerId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      now: 10,
      title: "线代",
    });
    expect(created.ok).toBe(true);
    const mine = await listMineWanted(store, "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV", "open");
    expect(mine.counts).toEqual({ open: 1, closed: 0 });
    expect(mine.items.map((item) => item.title)).toEqual(["线代"]);
    expect(mine.items[0]).toMatchObject({ price: null, location: "" });
    expect(mine.items[0]?.id).toMatch(/^wnt_/);
    const countsOnly = await listMineWanted(store, "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV", "open", 30, false);
    expect(countsOnly.items).toEqual([]);
    expect(countsOnly.counts).toEqual({ open: 1, closed: 0 });
  });

  it("marks the buyer as owner and hides reserved posts from other readers", async () => {
    const store = new MemoryWantedStore();
    const created = await createWanted(store, {
      buyerId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      now: 10,
      title: "线代",
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const owner = await getWanted(store, created.data.wantedId, "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV");
    expect(owner).toMatchObject({
      ok: true,
      data: {
        isOwner: true,
        status: "active",
        ownerProfileId: "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV",
      },
    });
    const other = await getWanted(store, created.data.wantedId, "usr_01ARZ3NDEKTSV4RRFFQ69G5FAW");
    expect(other).toMatchObject({ ok: true, data: { isOwner: false } });
    const snapshot = await store.get(created.data.wantedId);
    expect(snapshot).toBeTruthy();
    if (!snapshot) return;
    await store.save({ ...snapshot, status: "reserved", version: snapshot.version + 1, updatedAt: 20 });
    const hidden = await getWanted(store, created.data.wantedId, "usr_01ARZ3NDEKTSV4RRFFQ69G5FAW");
    expect(hidden).toMatchObject({ ok: false, code: "RESOURCE_NOT_FOUND" });
    const mine = await listMineWanted(store, "usr_01ARZ3NDEKTSV4RRFFQ69G5FAV", "open");
    expect(mine.counts).toEqual({ open: 1, closed: 0 });
    expect(mine.items[0]?.status).toBe("reserved");
  });
});
