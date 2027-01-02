/**
 * Time-zone switching and controllable clock edge helpers for deterministic tests.
 */
export function switchTimeZone(zone: string): () => void {
  const env = process.env.TZ;
  const current = Intl.DateTimeFormat().resolvedOptions().timeZone;
  process.env.TZ = zone;
  return () => {
    process.env.TZ = current;
    if (env === undefined) delete process.env.TZ;
    else process.env.TZ = env;
  };
}

/** Deterministic clock advanced explicitly by tests (no real timers or wall-clock drift). */
export interface ManualClock {
  now(): Date;
  ms(): number;
  advance(ms: number): void;
  set(at: Date | number): void;
}

export function manualClock(initial: Date | number = Date.UTC(2027, 0, 1, 0, 0, 0)): ManualClock {
  let t = typeof initial === "number" ? initial : initial.getTime();
  return {
    now: () => new Date(t),
    ms: () => t,
    advance: (delta) => {
      t += delta;
    },
    set: (at) => {
      t = typeof at === "number" ? at : at.getTime();
    },
  };
}
