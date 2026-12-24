/** Whether a page is laid out behind the one that still stands, for those who wait with it. */

/** On a panel that has what it shows and draws it in steps, until it is done (draw-in-steps.ts). */
export const UNDRAWN = "data-undrawn";

let waiting = false;
const listeners = new Set<() => void>();
/** Told by the change of page itself (page-workspace/page-switch.ts), and by nothing else. */
export function setWaiting(next: boolean): void {
  waiting = next;
  for (const notify of listeners) notify();
}

/**
 * Whether what is on screen stands while the next page gets there: a conversation until the one
 * arriving, laid out unseen, takes its place, and any page between a new address and its layout.
 */
export const pageWaits = () => waiting;
export function subscribePageWaits(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** Calls `run` once what is arriving has been seen for `ms`, not laid out for it. Answers its end. */
export function afterSeenFor(ms: number, run: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const count = () => {
    if (waiting || timer !== undefined) return;
    timer = setTimeout(run, ms);
  };
  const stop = subscribePageWaits(count);
  count();
  return () => {
    stop();
    clearTimeout(timer);
  };
}
