/**
 * The reconnect ladder: how long the engine waits before sending a failed request again, and
 * the wait itself — one a user abort interrupts and a "retry now" ends early.
 */

/**
 * Delay before reconnect attempt N (1-based): exponential growth from `base` with a hard
 * ceiling `max` — `min(base × 2^(N−1), max)`. One schedule serves every retryable class. The
 * base is sized for the slow ones — a provider restart or a rate limit needs seconds, not
 * milliseconds, to recover — and keeps every planned wait at or above the hosts' countdown
 * floor, so no retry ever looks like a silent stall. A transport blip pays one visible wait at
 * most, an acceptable trade for retries the user can see.
 */
export function reconnectDelayMs(base: number, max: number, attempt: number): number {
  return Math.min(base * 2 ** (attempt - 1), max);
}

export class ReconnectLadder {
  /** Ends the wait in progress early; null when none is. */
  private wake: (() => void) | null = null;

  constructor(
    private readonly baseMs: number,
    private readonly maxMs: number,
  ) {}

  /**
   * The wait before retry `n` (1-based) of a budget of `cap` retries, or undefined past it —
   * no retry follows then. What a failed request's `request_end` announces as `retry_in_ms`;
   * it shares `reconnectDelayMs` with `wait`, so the announced wait and the actual one cannot
   * drift.
   */
  delayMs(n: number, cap: number): number | undefined {
    return n > cap ? undefined : reconnectDelayMs(this.baseMs, this.maxMs, n);
  }

  /**
   * Waits out retry `attempt`'s delay (1-based). Resolves false when `signal` interrupts it —
   * the abort listener fires mid-wait, so even a wait at the ceiling hands control back at
   * once — and true when the delay elapsed or `skip` ended it early.
   */
  wait(attempt: number, signal?: AbortSignal): Promise<boolean> {
    const ms = reconnectDelayMs(this.baseMs, this.maxMs, attempt);
    return new Promise<boolean>((resolve) => {
      if (signal?.aborted) {
        resolve(false);
        return;
      }
      // Settles exactly once: the timer, a user abort and a skip may race, and whichever lands
      // first wins.
      let settled = false;
      const settle = (proceed: boolean): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        this.wake = null;
        resolve(proceed);
      };
      const onAbort = (): void => settle(false);
      const timer = setTimeout(() => settle(true), ms);
      signal?.addEventListener("abort", onAbort, { once: true });
      this.wake = () => settle(true);
    });
  }

  /**
   * Ends the wait in progress as if its timer had elapsed (the user's "retry now"): the caller's
   * attempt counters are untouched, so a skipped wait never costs an attempt. Returns false, a
   * benign no-op, when no wait is in progress.
   */
  skip(): boolean {
    const wake = this.wake;
    if (!wake) return false;
    wake();
    return true;
  }
}
