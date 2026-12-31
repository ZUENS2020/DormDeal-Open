export function createReadCache<T>(ttlMs: number) {
  const store = new Map<string, { at: number; data: T }>();
  return {
    get(key: string): T | undefined {
      const hit = store.get(key);
      if (!hit || Date.now() - hit.at >= ttlMs) return undefined;
      return hit.data;
    },
    set(key: string, data: T) {
      store.set(key, { at: Date.now(), data });
    },
    clear() {
      store.clear();
    },
  };
}
