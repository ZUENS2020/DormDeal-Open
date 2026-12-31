export const SEARCH_HISTORY_KEY = "dd.search.history.v1";
const MAX_HISTORY = 8;

function asHistory(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, MAX_HISTORY);
}

export function createSearchHistoryStore(storage: {
  getStorageSync: (key: string) => unknown;
  setStorageSync: (key: string, data: unknown) => void;
}) {
  function read(): string[] {
    try {
      return asHistory(storage.getStorageSync(SEARCH_HISTORY_KEY));
    } catch {
      return [];
    }
  }

  function write(items: string[]) {
    storage.setStorageSync(SEARCH_HISTORY_KEY, items.slice(0, MAX_HISTORY));
  }

  return {
    read,
    push(query: string) {
      const next = query.trim();
      if (!next) return read();
      const items = [next, ...read().filter((item) => item !== next)].slice(0, MAX_HISTORY);
      write(items);
      return items;
    },
    remove(query: string) {
      const items = read().filter((item) => item !== query);
      write(items);
      return items;
    },
    clear() {
      write([]);
      return [];
    },
  };
}
