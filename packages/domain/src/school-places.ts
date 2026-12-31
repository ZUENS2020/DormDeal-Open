import {
  AdminReplacePlacesInputSchema,
  PILOT_SCHOOL_CATALOG,
  PILOT_SCHOOL_ID,
  SchoolCatalogViewSchema,
  SchoolPlaceViewSchema,
  cloneSchoolCatalog,
  kindNeedsCampus,
  type SchoolCatalogView,
  type SchoolPlaceView,
} from "@dormdeal/contracts";

export type SchoolPlaceStore = {
  getCatalog: (schoolId: string) => Promise<SchoolCatalogView | null>;
  replacePlaces: (schoolId: string, places: SchoolPlaceView[]) => Promise<SchoolCatalogView>;
};

export function catalogValidationError(places: SchoolPlaceView[], catalog: SchoolCatalogView): string | null {
  const campusIds = new Set(catalog.campuses.map((item) => item.id));
  const seen = new Set<string>();
  const codes = new Set<string>();
  for (const place of places) {
    const parsed = SchoolPlaceViewSchema.safeParse(place);
    if (!parsed.success) return "invalid_place";
    if (place.schoolId !== catalog.schoolId) return "school_mismatch";
    if (kindNeedsCampus(place.kind) && !place.campusId) return "campus_required";
    if (place.campusId && !campusIds.has(place.campusId)) return "unknown_campus";
    if (seen.has(place.id)) return "duplicate_id";
    const codeKey = `${place.kind}:${place.code}`;
    if (codes.has(codeKey)) return "duplicate_code";
    seen.add(place.id);
    codes.add(codeKey);
  }
  return null;
}

export class MemorySchoolPlaceStore implements SchoolPlaceStore {
  private readonly catalogs = new Map<string, SchoolCatalogView>();

  constructor(seed: SchoolCatalogView = PILOT_SCHOOL_CATALOG) {
    this.catalogs.set(seed.schoolId, cloneSchoolCatalog(seed));
  }

  async getCatalog(schoolId: string): Promise<SchoolCatalogView | null> {
    const found = this.catalogs.get(schoolId);
    return found ? cloneSchoolCatalog(found) : null;
  }

  async replacePlaces(schoolId: string, places: SchoolPlaceView[]): Promise<SchoolCatalogView> {
    const current = this.catalogs.get(schoolId);
    if (!current) throw new Error("school_not_found");
    const next = cloneSchoolCatalog({ ...current, places });
    this.catalogs.set(schoolId, next);
    return cloneSchoolCatalog(next);
  }
}

export function parseReplacePlaces(body: unknown): SchoolPlaceView[] | null {
  const parsed = AdminReplacePlacesInputSchema.safeParse(body);
  return parsed.success ? parsed.data.places : null;
}

export function seedCatalog(schoolId = PILOT_SCHOOL_ID): SchoolCatalogView {
  if (schoolId !== PILOT_SCHOOL_ID) {
    return SchoolCatalogViewSchema.parse({
      ...cloneSchoolCatalog(PILOT_SCHOOL_CATALOG),
      schoolId,
      places: [],
    });
  }
  return cloneSchoolCatalog(PILOT_SCHOOL_CATALOG);
}
