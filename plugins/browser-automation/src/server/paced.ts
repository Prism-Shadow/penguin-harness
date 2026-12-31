/**
 * Sending input at a planned pace over a link whose round trip varies: each step goes out
 * `delayMs` after the previous one was sent, the time that send took counted in, so a fast link
 * keeps the plan's rhythm and a slow one (the extension's socket, a machine's relay) stretches it
 * rather than bunching the steps that follow.
 */

import type { Clock } from "@prismshadow/penguin-server/plugin";

export interface PaceClock extends Clock {
  sleep: (ms: number) => Promise<void>;
}

/**
 * Sends `steps` in order without waiting for each reply: each goes out `delayMs` after the
 * previous one was sent, and the replies are awaited together at the end (the first failure
 * rethrown). For input whose steps need no answer before the next — pointer moves, wheel steps —
 * over a link that keeps order: its round trip then costs once, not once per step.
 */
export async function sendPipelined<T extends { delayMs: number }>(
  steps: readonly T[],
  send: (step: T) => Promise<unknown>,
  clock: PaceClock,
): Promise<void> {
  let failure: { error: unknown } | null = null;
  const replies: Promise<unknown>[] = [];
  let due = clock.now().getTime();
  for (const step of steps) {
    due = Math.max(due + step.delayMs, clock.now().getTime());
    const wait = due - clock.now().getTime();
    if (wait > 0) await clock.sleep(wait);
    if (failure !== null) break;
    replies.push(
      send(step).catch((error: unknown) => {
        failure ??= { error };
      }),
    );
  }
  await Promise.all(replies);
  if (failure !== null) throw (failure as { error: unknown }).error;
}

/** Sends `steps` in order, each `delayMs` after the previous send began, or at once when late. */
export async function sendPaced<T extends { delayMs: number }>(
  steps: readonly T[],
  send: (step: T) => Promise<unknown>,
  clock: PaceClock,
): Promise<void> {
  let due = clock.now().getTime();
  for (const step of steps) {
    due = Math.max(due + step.delayMs, clock.now().getTime());
    const wait = due - clock.now().getTime();
    if (wait > 0) await clock.sleep(wait);
    await send(step);
  }
}
