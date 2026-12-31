import { PILOT_SCHOOL_CATALOG, SchoolCatalogViewSchema, type SchoolCatalogView } from "@dormdeal/contracts";

export const CATALOG_CACHE_KEY = "dd.school.catalog.v1";

export function createSchoolCatalogStore(storage: {
  getStorageSync: (key: string) => unknown;
  setStorageSync: (key: string, data: unknown) => void;
}) {
  function read(): SchoolCatalogView {
    try {
      const cached = SchoolCatalogViewSchema.safeParse(storage.getStorageSync(CATALOG_CACHE_KEY));
      if (cached.success) return cached.data;
    } catch {
      /* ignore */
    }
    return PILOT_SCHOOL_CATALOG;
  }
  return {
    read,
    write(catalog: SchoolCatalogView) {
      storage.setStorageSync(CATALOG_CACHE_KEY, catalog);
    },
  };
}
