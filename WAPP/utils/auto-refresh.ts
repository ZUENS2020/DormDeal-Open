export type AutoRefresh = {
  run: (force?: boolean) => Promise<void>;
  start: () => void;
  stop: () => void;
};

type IntervalMs = number | (() => number);

function intervalMs(value: IntervalMs | undefined, fallback: number): number {
  const resolved = typeof value === "function" ? value() : value;
  return typeof resolved === "number" && Number.isFinite(resolved) && resolved > 0
    ? resolved
    : fallback;
}

export function createAutoRefresh(
  load: () => Promise<boolean | void>,
  options?: { minIntervalMs?: IntervalMs; tickMs?: IntervalMs },
): AutoRefresh {
  let inflight: Promise<void> | null = null;
  let lastAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;

  function run(force = false): Promise<void> {
    if (inflight) return force ? inflight : Promise.resolve();
    if (!force && lastAt && Date.now() - lastAt < intervalMs(options?.minIntervalMs, 8_000)) {
      return Promise.resolve();
    }
    inflight = Promise.resolve()
      .then(load)
      .then((didRun) => {
        if (didRun !== false) lastAt = Date.now();
      })
      .catch(() => undefined)
      .finally(() => {
        inflight = null;
      });
    return inflight;
  }

  return {
    run,
    start() {
      if (running) return;
      running = true;
      const tick = async () => {
        await run(false);
        if (!running) return;
        timer = setTimeout(tick, intervalMs(options?.tickMs, 30_000));
      };
      timer = setTimeout(tick, intervalMs(options?.tickMs, 30_000));
    },
    stop() {
      running = false;
      if (!timer) return;
      clearTimeout(timer);
      timer = undefined;
    },
  };
}

export async function finishPullDownRefresh(work: Promise<unknown>): Promise<void> {
  try {
    await work;
  } finally {
    wx.stopPullDownRefresh();
  }
}
