export interface RaceBarrier {
  arrive(): Promise<void>;
}

export function createRaceBarrier(participants: number): RaceBarrier {
  if (!Number.isInteger(participants) || participants < 1) {
    throw new Error("Race barrier participants must be a positive integer");
  }

  let arrived = 0;
  let release!: () => void;
  const ready = new Promise<void>((resolve) => {
    release = resolve;
  });

  return {
    async arrive() {
      arrived += 1;
      if (arrived === participants) release();
      if (arrived > participants) throw new Error("Race barrier received too many participants");
      await ready;
    },
  };
}
