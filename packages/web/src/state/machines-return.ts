/**
 * When the machines account (state/machines.tsx) reads the list again on its own, beyond the
 * server's word that it changed (`machines_changed`).
 *
 * That word is pushed, and a push can be missed or late in ways the page cannot see: a window in
 * the background, a laptop that slept, a socket that came back past what the server's replay
 * buffer holds. A machine's retry row then counts down to a moment that passed and goes on saying
 * "Reconnecting (attempt 3/5)" over an answer nobody read again — an attempt that seems never to
 * end, and never to be followed by the next. So the account also reads the list:
 *
 * - when the reader comes back — the page shown again, the window focused, the network back —
 *   once for a burst of them;
 * - a little after the moment a machine's next attempt was due, unless an answer since then
 *   already moved on from it. The row's "Reconnecting" is then the server's word: an attempt that
 *   runs, or the wait after it. Once per moment: the read that finds the server itself behind
 *   (its timer late after a sleep) is what starts that attempt (the machines list route), and a
 *   server that stays behind is not asked again and again.
 */
import { useEffect, useRef } from "react";
import type { MachinesResponse } from "@prismshadow/penguin-server/api";

/** A burst of returns (a focus right after the page shows) is one read, this long after the first. */
export const RETURN_SETTLE_MS = 250;
/** How long past a due attempt the list is read again if nothing said otherwise by then. */
export const DUE_GRACE_MS = 3_000;

/** Reads again when the reader comes back to the page; nothing while `active` is false. */
export function useReadAgainOnReturn(read: () => void, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const back = () => {
      if (document.visibilityState === "hidden" || timer !== null) return;
      timer = setTimeout(() => {
        timer = null;
        read();
      }, RETURN_SETTLE_MS);
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    window.addEventListener("online", back);
    return () => {
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
      window.removeEventListener("online", back);
      if (timer !== null) clearTimeout(timer);
    };
  }, [read, active]);
}

/** Each machine's next attempt as the list says it is scheduled: the machine and its moment. */
function dueAttempts(state: MachinesResponse): Array<{ key: string; at: number }> {
  return state.machines.flatMap((machine) => {
    const streak = machine.reconnect;
    if (streak === undefined || streak.gaveUp !== undefined || streak.nextAt === null) return [];
    const at = Date.parse(streak.nextAt);
    return Number.isFinite(at) ? [{ key: `${machine.id} ${streak.nextAt}`, at }] : [];
  });
}

/**
 * Reads again {@link DUE_GRACE_MS} after each attempt `state` says is due, the earliest first and
 * once for each moment. Whether that read brings another list or not, the next moment is waited
 * for: an answer that says the same is the same object, and starts nothing here. Measured on the
 * wall clock at each arming, so a timer the browser held back while the page was hidden fires at
 * once when it is let go.
 */
export function useReadAgainWhenDue(state: MachinesResponse | null, read: () => void): void {
  /** The moments already read again for, by machine and moment. */
  const asked = useRef(new Set<string>());
  useEffect(() => {
    if (state === null) return;
    const due = dueAttempts(state);
    // A moment the list no longer names is behind us for good.
    const named = new Set(due.map((attempt) => attempt.key));
    for (const key of asked.current) if (!named.has(key)) asked.current.delete(key);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const waitForNext = () => {
      const pending = due.filter((attempt) => !asked.current.has(attempt.key));
      if (pending.length === 0) return;
      const first = Math.min(...pending.map((attempt) => attempt.at));
      timer = setTimeout(
        () => {
          for (const attempt of pending) if (attempt.at <= first) asked.current.add(attempt.key);
          read();
          waitForNext();
        },
        Math.max(0, first + DUE_GRACE_MS - Date.now()),
      );
    };
    waitForNext();
    return () => clearTimeout(timer);
  }, [state, read]);
}
