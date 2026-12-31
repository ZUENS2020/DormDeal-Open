export type Plaza = "sell" | "want";

export const PLAZA_KEY = "dd.plaza.v1";

export function createPlazaStore(storage: {
  getStorageSync: (key: string) => unknown;
  setStorageSync: (key: string, data: unknown) => void;
}) {
  function read(): Plaza {
    try {
      const value = storage.getStorageSync(PLAZA_KEY);
      if (value === "want" || value === "sell") return value;
    } catch {
      /* ignore */
    }
    return "sell";
  }
  return {
    read,
    write(plaza: Plaza) {
      storage.setStorageSync(PLAZA_KEY, plaza);
    },
  };
}
