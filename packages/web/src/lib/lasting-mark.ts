import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { WAIT_LASTS_MS } from "./lasting-wait";

/** How long a run has to be over before its mark says so: a message that waited starts at once. */
export const END_LASTS_MS = 300;

/** What a mark asks of the person: an answer, some patience while something goes on, or nothing. */
export const URGENCY = { answer: 2, patience: 1, nothing: 0 } as const;
export type Urgency = (typeof URGENCY)[keyof typeof URGENCY];

/**
 * The state a mark shows. One that asks for more of the person shows from the same render, and so
 * does one that asks for as much. A calmer one has to last first: a run that is answered and asks
 * again, or ends and starts the message that waited, would only make its mark flicker.
 */
export function useLastingMark<T>(now: T, urgencyOf: (state: T) => Urgency): T {
  const shown = useRef(now);
  const [lasted, setLasted] = useState(false);
  const urgency = urgencyOf(now);
  const calmer = urgency < urgencyOf(shown.current);
  const state = calmer && !lasted ? shown.current : now;
  useLayoutEffect(() => {
    shown.current = state;
    if (lasted) setLasted(false);
  });
  // Each calmer state has to last by itself: not a run for the moment before it was over.
  useEffect(() => {
    if (!calmer) return;
    const ms = urgency === URGENCY.nothing ? END_LASTS_MS : WAIT_LASTS_MS;
    const timer = setTimeout(() => setLasted(true), ms);
    return () => clearTimeout(timer);
  }, [calmer, urgency]);
  return state;
}
