import { describe, expect, it } from "vitest";

import { PILOT_SCHOOL_CATALOG, PILOT_SCHOOL_PLACES } from "@dormdeal/contracts";

import { handleMiniappRequest } from "./miniapp-router.js";
import { MemorySchoolPlaceStore, catalogValidationError } from "./school-places.js";

describe("school catalog", () => {
  it("serves catalog.get without openid from the seed store", async () => {
    const catalog = new MemorySchoolPlaceStore();
    const res = await handleMiniappRequest(
      { action: "catalog.get", requestId: "req_cat" },
      { now: () => 1, identity: {}, catalog },
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatchObject({
      schoolId: PILOT_SCHOOL_CATALOG.schoolId,
      schoolShortName: "西电",
    });
    expect((res.data as { places: unknown[] }).places).toHaveLength(PILOT_SCHOOL_PLACES.length);
  });

  it("rejects an unknown school", async () => {
    const res = await handleMiniappRequest(
      { action: "catalog.get", requestId: "req_miss", input: { schoolId: "sch_missing" } },
      { now: () => 1, identity: {}, catalog: new MemorySchoolPlaceStore() },
    );
    expect(res).toMatchObject({ ok: false, error: { code: "RESOURCE_NOT_FOUND" } });
  });

  it("rejects meetup spots without a campus", () => {
    const places = PILOT_SCHOOL_CATALOG.places.map((item) =>
      item.id === "plc_ms_haitang" ? { ...item, campusId: null } : item,
    );
    expect(catalogValidationError(places, PILOT_SCHOOL_CATALOG)).toBe("campus_required");
  });

  it("allows school-wide list kinds without a campus", () => {
    expect(catalogValidationError(PILOT_SCHOOL_CATALOG.places, PILOT_SCHOOL_CATALOG)).toBeNull();
    const feed = PILOT_SCHOOL_CATALOG.places.filter((item) => item.kind === "feed_tag");
    expect(feed.length).toBeGreaterThan(0);
    expect(feed.every((item) => item.campusId === null)).toBe(true);
  });
});
