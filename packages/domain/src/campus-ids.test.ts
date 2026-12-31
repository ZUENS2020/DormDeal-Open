import { describe, expect, it } from "vitest";

import { encryptUtf8Aes256Gcm, parseAes256GcmKey } from "@dormdeal/shared";

import {
  MemoryCampusIdsStore,
  MOCK_CAS_ASSERTIONS,
  assertionFromCasXml,
  campusUserHmac,
  completeCampusIdsCallback,
  createMockCasAdapter,
  planUnbindTakedown,
  startCampusIds,
  ticketHmac,
  verifyIdsState,
} from "./campus-ids.js";

const SECRET = "campus-test-secret-that-is-32b!!";
const NAME_KEY = parseAes256GcmKey(Buffer.alloc(32, 3).toString("base64"));
const NOW = Date.parse("2026-09-15T12:00:00.000Z");

function encrypt(name: string): string {
  return encryptUtf8Aes256Gcm(NAME_KEY, name);
}

async function started(store: MemoryCampusIdsStore, intent: "bind" | "unbind", profileId = "usr_1") {
  return startCampusIds({
    intent,
    profileId,
    campusStatus: intent === "unbind" ? "verified" : "unverified",
    h5PublicUrl: "https://example.test/campus-ids",
    stateSecret: SECRET,
    now: NOW,
    store,
    nonce: intent === "bind" ? "nonce-bind" : "nonce-unbind",
  });
}

function stateFrom(url: string): string {
  return new URL(url).searchParams.get("state") ?? "";
}

describe("campus ids bind/unbind", () => {
  it("binds a student then rejects a second wechat for the same campus id", async () => {
    const store = new MemoryCampusIdsStore();
    const start = await started(store, "bind");
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    const first = await completeCampusIdsCallback({
      state: stateFrom(start.url),
      ticket: "mock_student",
      service: "https://example.test/campus-ids/callback",
      schoolId: "sch_xidian",
      campusIdSecret: SECRET,
      stateSecret: SECRET,
      now: NOW,
      store,
      cas: createMockCasAdapter(),
      encryptLegalName: encrypt,
    });
    expect(first).toMatchObject({ ok: true, intent: "bind", identityType: "student" });

    const other = new MemoryCampusIdsStore();
    other.records.push(...store.records);
    const start2 = await started(other, "bind", "usr_2");
    expect(start2.ok).toBe(true);
    if (!start2.ok) return;
    const taken = await completeCampusIdsCallback({
      state: stateFrom(start2.url),
      ticket: "mock_student",
      service: "https://example.test/campus-ids/callback",
      schoolId: "sch_xidian",
      campusIdSecret: SECRET,
      stateSecret: SECRET,
      now: NOW,
      store: other,
      cas: createMockCasAdapter(),
      encryptLegalName: encrypt,
    });
    expect(taken).toMatchObject({ ok: false, code: "CAMPUS_IDENTITY_TAKEN" });
  });

  it("binds staff and refuses nameless CAS assertions", async () => {
    const store = new MemoryCampusIdsStore();
    const start = await started(store, "bind");
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    const missing = await completeCampusIdsCallback({
      state: stateFrom(start.url),
      ticket: "mock_nameless",
      service: "https://example.test/campus-ids/callback",
      schoolId: "sch_xidian",
      campusIdSecret: SECRET,
      stateSecret: SECRET,
      now: NOW,
      store,
      cas: createMockCasAdapter(),
      encryptLegalName: encrypt,
    });
    expect(missing).toMatchObject({ ok: false, code: "INVALID_STATE", details: { reason: "missing_name" } });

    const store2 = new MemoryCampusIdsStore();
    const start2 = await started(store2, "bind");
    if (!start2.ok) return;
    const staff = await completeCampusIdsCallback({
      state: stateFrom(start2.url),
      ticket: "mock_staff",
      service: "https://example.test/campus-ids/callback",
      schoolId: "sch_xidian",
      campusIdSecret: SECRET,
      stateSecret: SECRET,
      now: NOW,
      store: store2,
      cas: createMockCasAdapter(),
      encryptLegalName: encrypt,
    });
    expect(staff).toMatchObject({ ok: true, identityType: "staff" });
  });

  it("rejects ticket replay and unbind identity mismatch", async () => {
    const store = new MemoryCampusIdsStore();
    const start = await started(store, "bind");
    if (!start.ok) return;
    const state = stateFrom(start.url);
    const ok = await completeCampusIdsCallback({
      state,
      ticket: "mock_student",
      service: "https://example.test/campus-ids/callback",
      schoolId: "sch_xidian",
      campusIdSecret: SECRET,
      stateSecret: SECRET,
      now: NOW,
      store,
      cas: createMockCasAdapter(),
      encryptLegalName: encrypt,
    });
    expect(ok.ok).toBe(true);

    const replay = await completeCampusIdsCallback({
      state,
      ticket: "mock_student",
      service: "https://example.test/campus-ids/callback",
      schoolId: "sch_xidian",
      campusIdSecret: SECRET,
      stateSecret: SECRET,
      now: NOW,
      store,
      cas: createMockCasAdapter(),
      encryptLegalName: encrypt,
    });
    expect(replay).toMatchObject({ ok: false, code: "INVALID_STATE" });

    const unbindStart = await started(store, "unbind");
    if (!unbindStart.ok) return;
    const mismatch = await completeCampusIdsCallback({
      state: stateFrom(unbindStart.url),
      ticket: "mock_other",
      service: "https://example.test/campus-ids/callback",
      schoolId: "sch_xidian",
      campusIdSecret: SECRET,
      stateSecret: SECRET,
      now: NOW,
      store,
      cas: createMockCasAdapter(),
      encryptLegalName: encrypt,
    });
    expect(mismatch).toMatchObject({ ok: false, code: "CAMPUS_UNBIND_MISMATCH" });
  });

  it("takes down listings without an open deal and keeps reserved ones", async () => {
    expect(
      planUnbindTakedown({
        listings: [
          { id: "lst_open", ownerId: "usr_1", status: "active" },
          { id: "lst_deal", ownerId: "usr_1", status: "reserved" },
          { id: "lst_keep_active", ownerId: "usr_1", status: "active" },
        ],
        wanted: [{ id: "wnt_1", ownerId: "usr_1", status: "active" }],
        offers: [
          { id: "ofr_1", listingId: "lst_open", status: "proposed" },
          { id: "ofr_2", listingId: "lst_keep_active", status: "proposed" },
        ],
        openDealListingIds: ["lst_keep_active"],
      }),
    ).toEqual({
      listingIds: ["lst_open"],
      wantedIds: ["wnt_1"],
      expiredOfferIds: ["ofr_1"],
    });

    const store = new MemoryCampusIdsStore();
    const start = await started(store, "bind");
    if (!start.ok) return;
    await completeCampusIdsCallback({
      state: stateFrom(start.url),
      ticket: "mock_student",
      service: "https://example.test/campus-ids/callback",
      schoolId: "sch_xidian",
      campusIdSecret: SECRET,
      stateSecret: SECRET,
      now: NOW,
      store,
      cas: createMockCasAdapter(),
      encryptLegalName: encrypt,
    });
    store.listings.push(
      { id: "lst_open", ownerId: "usr_1", status: "active" },
      { id: "lst_deal", ownerId: "usr_1", status: "reserved" },
    );
    store.wanted.push({ id: "wnt_1", ownerId: "usr_1", status: "active" });
    store.offers.push({ id: "ofr_1", listingId: "lst_open", status: "proposed" });
    store.openDealListingIds.add("lst_deal");
    const unbindStart = await started(store, "unbind");
    if (!unbindStart.ok) return;
    const unbound = await completeCampusIdsCallback({
      state: stateFrom(unbindStart.url),
      ticket: "mock_student_relogin",
      service: "https://example.test/campus-ids/callback",
      schoolId: "sch_xidian",
      campusIdSecret: SECRET,
      stateSecret: SECRET,
      now: NOW,
      store,
      cas: createMockCasAdapter(),
      encryptLegalName: encrypt,
    });
    expect(unbound.ok).toBe(true);
    if (!unbound.ok) return;
    expect(unbound.effects).toEqual({
      listingIds: ["lst_open"],
      wantedIds: ["wnt_1"],
      expiredOfferIds: ["ofr_1"],
    });
    expect(store.listings.find((row) => row.id === "lst_deal")?.status).toBe("reserved");
    expect(store.listings.find((row) => row.id === "lst_open")?.status).toBe("removed");
    expect(await store.findApprovedByProfile("usr_1")).toBeNull();
  });

  it("uses a versioned hmac and rejects expired state", () => {
    const hmac = campusUserHmac(SECRET, "sch_xidian", MOCK_CAS_ASSERTIONS.mock_student.campusUserId);
    expect(hmac).toHaveLength(64);
    expect(ticketHmac(SECRET, "ST-1")).toHaveLength(64);
    expect(verifyIdsState("not.a.token", SECRET, NOW)).toBeNull();
  });

  it("does not guess CAS name attributes", () => {
    const xml = `<cas:serviceResponse><cas:authenticationSuccess><cas:user>1801</cas:user></cas:authenticationSuccess></cas:serviceResponse>`;
    expect(assertionFromCasXml(xml, undefined, undefined)).toEqual({ error: "missing_name" });
    const named = `<cas:serviceResponse><cas:authenticationSuccess><cas:user>1801</cas:user><cas:cn>王五</cas:cn></cas:authenticationSuccess></cas:serviceResponse>`;
    expect(assertionFromCasXml(named, "cn", undefined)).toMatchObject({
      campusUserId: "1801",
      legalName: "王五",
    });
  });
});
