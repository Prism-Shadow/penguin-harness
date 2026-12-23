/**
 * The reconnect ladder's arithmetic, and one wait on it. Pure but for the timer.
 */

/**
 * Delay before reconnect attempt N (1-based): exponential growth from `base` with a hard
 * ceiling `max` — `min(base × 2^(N−1), max)`. With the defaults (2s base, 30s ceiling,
 * 5 reconnects) the ladder is 2s, 4s, 8s, 16s, 30s ≈ 60s of total patience: one shared
 * schedule serves every retryable class. The base is sized for the slow ones — transient
 * provider failures (restarts, rate limits) need seconds, not milliseconds, to
 * recover, and the old 250ms base burned the whole ladder in ~7.75s (issue #218); it also
 * keeps every planned wait at or above the hosts' 2s countdown floor (the Web App's
 * COUNTDOWN_MIN_MS), so no retry ever looks like a silent stall. Transport blips pay at
 * most one visible 2s wait — an acceptable trade for retries the user can see.
 */
export function reconnectDelayMs(base: number, max: number, attempt: number): number {
  return Math.min(base * 2 ** (attempt - 1), max);
}

/**
 * The longest wait a provider may ask for that a run sits out. One that asks for more (a quota
 * that is empty until tomorrow) ends the ladder: sent sooner, the request would only be refused.
 */
export const MAX_ASKED_WAIT_MS = 10 * 60_000;

/** A wait in progress: `done` answers whether to go on (false: the user interrupted it). */
export interface Wait {
  done: Promise<boolean>;
  /** Ends the wait now, as if its time had passed ("retry now"); false when it is already over. */
  skip(): boolean;
}

/**
 * Starts a wait of `ms` that an abort ends at once (answering false) and `skip` ends early
 * (answering true). It settles exactly once: the timer, an abort and a skip may race, the
 * first wins and the others become no-ops.
 */
export function startWait(ms: number, signal?: AbortSignal): Wait {
  let settle: (proceed: boolean) => boolean = () => false;
  const done = new Promise<boolean>((resolve) => {
    if (signal?.aborted) {
      resolve(false);
      return;
    }
    let settled = false;
    settle = (proceed) => {
      if (settled) return false;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      resolve(proceed);
      return true;
    };
    const onAbort = (): void => void settle(false);
    const timer = setTimeout(() => settle(true), ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
  return { done, skip: () => settle(true) };
}
