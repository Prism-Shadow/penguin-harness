import { useEffect, useState } from "react";

/**
 * How long after an answer a run that goes on may ask again and never have stopped waiting: an
 * allowed command has to run first, and most are done within this.
 */
export const WAIT_LASTS_MS = 1000;

/**
 * Whether a run waits for the person, as a mark or a line says it. True as soon as it asks. A run
 * that asks again right after an answer waited all along: between the two its mark would only
 * flicker, so it still waits for a moment while the run goes on (`goingOn`). One that is over
 * waits for nobody, from the same render.
 */
export function useLastingWait(waiting: boolean, goingOn: boolean): boolean {
  const [waited, setWaited] = useState(waiting);
  const waits = waiting || (waited && goingOn);
  if (waits !== waited) setWaited(waits);
  const answered = waits && !waiting;
  useEffect(() => {
    if (!answered) return;
    const timer = setTimeout(() => setWaited(false), WAIT_LASTS_MS);
    return () => clearTimeout(timer);
  }, [answered]);
  return waits;
}
