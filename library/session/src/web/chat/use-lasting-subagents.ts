import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { WAIT_LASTS_MS } from "@prismshadow/penguin-web/internal";

import type { WaitingSubagent } from "../lib/waiting-subagents";

const NONE: ReadonlySet<string> = new Set();

/**
 * The subagents that wait, as their marks say it: `useLastingWait` for each of them. One that was
 * answered and goes on (`goesOn`) still counts for a moment, after those that do wait: it may ask
 * again at once, and its marks would only flicker. One that is over is gone from the same render.
 */
export function useLastingSubagents(
  waiting: readonly WaitingSubagent[],
  goesOn: (sessionId: string) => boolean,
): readonly WaitingSubagent[] {
  const last = useRef(waiting);
  const [past, setPast] = useState(NONE);
  const answered = last.current.filter(
    ({ sessionId }) =>
      !waiting.some((subagent) => subagent.sessionId === sessionId) &&
      !past.has(sessionId) &&
      goesOn(sessionId),
  );
  const shown = [...waiting, ...answered];
  useLayoutEffect(() => {
    last.current = shown;
    if (past.size > 0) setPast(NONE);
  });

  // Each has its own moment, which another one's answer does not make longer.
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const ids = answered.map(({ sessionId }) => sessionId).join("\n");
  useEffect(() => {
    const running = timers.current;
    const wanted = new Set(ids === "" ? [] : ids.split("\n"));
    for (const [id, timer] of running) {
      if (wanted.has(id)) continue;
      clearTimeout(timer);
      running.delete(id);
    }
    for (const id of wanted) {
      if (running.has(id)) continue;
      const over = () => setPast((before) => new Set([...before, id]));
      running.set(id, setTimeout(over, WAIT_LASTS_MS));
    }
  }, [ids]);
  useEffect(() => {
    const running = timers.current;
    return () => {
      for (const timer of running.values()) clearTimeout(timer);
      running.clear();
    };
  }, []);
  return shown;
}
