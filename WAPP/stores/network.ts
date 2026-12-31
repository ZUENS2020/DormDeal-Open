export type NetworkState = "unknown" | "online" | "offline";
type Listener = (state: NetworkState) => void;
export interface NetworkPlatform {
  getNetworkType(options: {
    success: (result: { networkType: string }) => void;
    fail: () => void;
  }): void;
  onNetworkStatusChange(callback: (result: unknown) => void): void;
  offNetworkStatusChange(callback: (result: unknown) => void): void;
}

export function createNetworkStore(platform: NetworkPlatform) {
  let state: NetworkState = "unknown";
  let started = false;
  let revision = 0;
  const listeners = new Set<Listener>();
  function update(next: NetworkState) {
    if (state === next) return;
    state = next;
    listeners.forEach((listener) => listener(state));
  }
  function onChange(result: unknown) {
    if (
      !result ||
      typeof result !== "object" ||
      !("isConnected" in result) ||
      typeof result.isConnected !== "boolean"
    )
      return;
    revision++;
    update(result.isConnected ? "online" : "offline");
  }
  function refresh(): Promise<NetworkState> {
    const current = ++revision;
    return new Promise((resolve) => {
      let settled = false;
      function finish(next: NetworkState) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (current === revision) update(next);
        resolve(state);
      }
      const timer = setTimeout(() => finish("unknown"), 3000);
      try {
        platform.getNetworkType({
          success(result) {
            finish(
              result.networkType === "none"
                ? "offline"
                : result.networkType === "unknown"
                  ? "unknown"
                  : "online",
            );
          },
          fail() {
            finish("unknown");
          },
        });
      } catch {
        finish("unknown");
      }
    });
  }
  return {
    getState: () => state,
    subscribe(listener: Listener) {
      listeners.add(listener);
      listener(state);
      return () => {
        listeners.delete(listener);
      };
    },
    start() {
      if (started) return;
      started = true;
      platform.onNetworkStatusChange(onChange);
      void refresh();
    },
    stop() {
      if (!started) return;
      started = false;
      revision++;
      platform.offNetworkStatusChange(onChange);
    },
    refresh,
  };
}
