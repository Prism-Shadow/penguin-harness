/**
 * Sending input at a planned pace over a link whose round trip varies: each step goes out
 * `delayMs` after the previous one was sent, the time that send took counted in, so a fast link
 * keeps the plan's rhythm and a slow one (the extension's socket, a machine's relay) stretches it
 * rather than bunching the steps that follow.
 */

export interface Clock {
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

/** Sends `steps` in order, each `delayMs` after the previous send began, or at once when late. */
export async function sendPaced<T extends { delayMs: number }>(
  steps: readonly T[],
  send: (step: T) => Promise<unknown>,
  clock: Clock,
): Promise<void> {
  let due = clock.now();
  for (const step of steps) {
    due = Math.max(due + step.delayMs, clock.now());
    const wait = due - clock.now();
    if (wait > 0) await clock.sleep(wait);
    await send(step);
  }
}
