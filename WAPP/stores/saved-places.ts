export type SavedPlace = {
  id: string;
  campusCode: "south" | "north";
  name: string;
};

export const SAVED_PLACES_KEY = "dd.saved.places.v1";
const MAX_PLACES = 16;

function asCampus(value: unknown): "south" | "north" | null {
  return value === "south" || value === "north" ? value : null;
}

export function createSavedPlaceStore(storage: {
  getStorageSync: (key: string) => unknown;
  setStorageSync: (key: string, data: unknown) => void;
}) {
  function read(): SavedPlace[] {
    try {
      const value = storage.getStorageSync(SAVED_PLACES_KEY);
      if (!Array.isArray(value)) return [];
      return value
        .map((row) => {
          if (!row || typeof row !== "object") return null;
          const item = row as Record<string, unknown>;
          const campusCode = asCampus(item.campusCode);
          const name = typeof item.name === "string" ? item.name.trim() : "";
          const id = typeof item.id === "string" ? item.id : "";
          if (!campusCode || !name || !id) return null;
          return { id, campusCode, name };
        })
        .filter((item): item is SavedPlace => Boolean(item));
    } catch {
      return [];
    }
  }

  function write(places: SavedPlace[]) {
    storage.setStorageSync(SAVED_PLACES_KEY, places.slice(0, MAX_PLACES));
  }

  return {
    read,
    list(campusCode: "south" | "north" | null): SavedPlace[] {
      if (!campusCode) return read();
      return read().filter((item) => item.campusCode === campusCode);
    },
    save(campusCode: "south" | "north", name: string): SavedPlace[] {
      const trimmed = name.trim().slice(0, 40);
      if (!trimmed) return read();
      const current = read().filter(
        (item) => !(item.campusCode === campusCode && item.name === trimmed),
      );
      current.unshift({
        id: `plc_saved_${Date.now().toString(36)}`,
        campusCode,
        name: trimmed,
      });
      write(current);
      return current.filter((item) => item.campusCode === campusCode);
    },
  };
}
