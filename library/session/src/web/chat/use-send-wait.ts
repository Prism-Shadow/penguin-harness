/**
 * A message sent before the draft knows all a new Session needs (its Agent, its model, the
 * Project's new-chat defaults) waits here until it does, then goes out as it would have; it is
 * never dropped without a word. The wait ends early when a read it needs has failed for good, when
 * it takes longer than anyone would sit out, or with the page.
 */
import { useCallback, useEffect, useRef } from "react";

/** How a wait ended: all known, a read that failed for good, too long, or the page was left. */
export type SendWaitEnd = "ready" | "failed" | "late" | "left";

/** How long a message waits. Past this it is kept in the box and the person told. */
const SEND_WAIT_MS = 15_000;

export function useSendWait({
  ready,
  failed,
}: {
  ready: boolean;
  /** Something the message needs could not be read, and is no longer being asked for. */
  failed: boolean;
}): () => Promise<SendWaitEnd> {
  const waiters = useRef(new Set<(end: SendWaitEnd) => void>());
  const endAll = useCallback((end: SendWaitEnd) => {
    for (const settle of [...waiters.current]) settle(end);
  }, []);
  // Settled after the render that knew: what the waiter then calls is that render's.
  useEffect(() => {
    if (ready) endAll("ready");
    else if (failed) endAll("failed");
  }, [ready, failed, endAll]);
  useEffect(() => () => endAll("left"), [endAll]);
  return useCallback(
    () =>
      new Promise<SendWaitEnd>((resolve) => {
        const settle = (end: SendWaitEnd) => {
          window.clearTimeout(timer);
          waiters.current.delete(settle);
          resolve(end);
        };
        const timer = window.setTimeout(() => settle("late"), SEND_WAIT_MS);
        waiters.current.add(settle);
      }),
    [],
  );
}
