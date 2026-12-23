import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { WAIT_LASTS_MS } from "./lasting-wait";

/**
 * The state a mark shows. One that asks for more of the person (`urgency`, a higher number) shows
 * from the same render, and so does one as urgent. A less urgent one has to last first: a run that
 * is answered and asks again, or ends and starts the message that waited, would only make its mark
 * flicker.
 */
export function useLastingMark<T>(now: T, urgency: (state: T) => number): T {
  const shown = useRef(now);
  const [lasted, setLasted] = useState(false);
  const calmer = urgency(now) < urgency(shown.current);
  const state = calmer && !lasted ? shown.current : now;
  useLayoutEffect(() => {
    shown.current = state;
    if (lasted) setLasted(false);
  });
  useEffect(() => {
    if (!calmer) return;
    const timer = setTimeout(() => setLasted(true), WAIT_LASTS_MS);
    return () => clearTimeout(timer);
  }, [calmer]);
  return state;
}
