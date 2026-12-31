/**
 * A message sent before the draft knows all a new Session needs (its Agent, its model, the
 * Project's new-chat defaults) waits here until it does, then goes out as it would have; it is
 * never dropped without a word. The wait ends early when a read it needs has failed for good, when
 * it takes longer than anyone would sit out, when the person changes what goes, or with the page.
 */
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * How a wait ended: all known, a read that failed for good, too long, taken back by an edit or
 * another pick, or the page was left.
 */
export type SendWaitEnd = "ready" | "failed" | "late" | "taken-back" | "left";

/** How long a message waits. Past this it is kept in the box and the person told. */
const SEND_WAIT_MS = 15_000;

export function useSendWait({
  ready,
  failed,
}: {
  ready: boolean;
  /** Something the message needs could not be read, and is no longer being asked for. */
  failed: boolean;
}): {
  /** A message is waiting: the composer says so. */
  waiting: boolean;
  /** Starts a wait; resolves when it ends. */
  wait: () => Promise<SendWaitEnd>;
  /** Nothing goes out by itself any more: the person is changing it. */
  takeBack: () => void;
} {
  const [waiting, setWaiting] = useState(false);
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
  const wait = useCallback(
    () =>
      new Promise<SendWaitEnd>((resolve) => {
        const settle = (end: SendWaitEnd) => {
          window.clearTimeout(timer);
          waiters.current.delete(settle);
          setWaiting(waiters.current.size > 0);
          resolve(end);
        };
        const timer = window.setTimeout(() => settle("late"), SEND_WAIT_MS);
        waiters.current.add(settle);
        setWaiting(true);
      }),
    [],
  );
  const takeBack = useCallback(() => endAll("taken-back"), [endAll]);
  return { waiting, wait, takeBack };
}
