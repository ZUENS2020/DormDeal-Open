import { afterEach, describe, expect, it, vi } from "vitest";
import { createAutoRefresh } from "../utils/auto-refresh";

afterEach(() => {
  vi.useRealTimers();
});

describe("auto refresh", () => {
  it("coalesces overlapping runs and skips a second auto refresh inside the interval", async () => {
    const load = vi.fn().mockResolvedValue(undefined);
    const refresh = createAutoRefresh(load, { minIntervalMs: 8_000, tickMs: 30_000 });
    await refresh.run(false);
    await refresh.run(false);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("does not stamp lastAt when the loader skipped, so a later auto run is not blocked", async () => {
    const load = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const refresh = createAutoRefresh(load, { minIntervalMs: 8_000 });
    await refresh.run(false);
    await refresh.run(false);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("runs immediately when forced even inside the interval", async () => {
    const load = vi.fn().mockResolvedValue(undefined);
    const refresh = createAutoRefresh(load, { minIntervalMs: 8_000 });
    await refresh.run(false);
    await refresh.run(true);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it("ticks while started and stops after stop()", async () => {
    vi.useFakeTimers();
    const load = vi.fn().mockResolvedValue(undefined);
    const refresh = createAutoRefresh(load, { minIntervalMs: 1_000, tickMs: 5_000 });
    refresh.start();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(load).toHaveBeenCalledTimes(1);
    refresh.stop();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it("uses the latest dynamic interval when scheduling the next tick", async () => {
    vi.useFakeTimers();
    let tickMs = 1_000;
    const load = vi.fn().mockImplementation(async () => {
      tickMs = 5_000;
    });
    const refresh = createAutoRefresh(load, { minIntervalMs: 1, tickMs: () => tickMs });
    refresh.start();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(load).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(load).toHaveBeenCalledTimes(2);
    refresh.stop();
  });
});
