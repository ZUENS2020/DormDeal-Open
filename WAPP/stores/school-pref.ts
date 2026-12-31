export type SchoolPref = {
  campusId: string;
  buildingGroupId: string | null;
};

export const SCHOOL_PREF_KEY = "dd.school.pref.v1";

export function createSchoolPrefStore(storage: {
  getStorageSync: (key: string) => unknown;
  setStorageSync: (key: string, data: unknown) => void;
}) {
  function read(): SchoolPref {
    try {
      const value = storage.getStorageSync(SCHOOL_PREF_KEY);
      if (value && typeof value === "object" && "campusId" in value) {
        const row = value as SchoolPref;
        return {
          campusId: String(row.campusId || "cmp_xidian_south"),
          buildingGroupId: typeof row.buildingGroupId === "string" ? row.buildingGroupId : null,
        };
      }
    } catch {
      /* ignore */
    }
    return { campusId: "cmp_xidian_south", buildingGroupId: null };
  }
  return {
    read,
    write(pref: SchoolPref) {
      storage.setStorageSync(SCHOOL_PREF_KEY, pref);
    },
  };
}
