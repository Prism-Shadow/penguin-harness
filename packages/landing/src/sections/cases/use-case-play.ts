/** The clock of the chosen case: one timer at a time, held while the case is out of view. */
import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { finishedStep, stepMs } from "./play";
import type { CaseStep } from "./play";

/**
 * The step a case is on. `chosen` false or reduced motion gives the finished one; a chosen case
 * walks from the sentence to the end once, while `active`. Remount to play again.
 */
export function useCasePlay(steps: readonly CaseStep[], chosen: boolean, active: boolean): number {
  const reduced = usePrefersReducedMotion();
  const [step, setStep] = useState(0);
  const playing = chosen && active && !reduced;
  useEffect(() => {
    const ms = playing ? stepMs(steps, step) : null;
    if (ms === null) return;
    const timer = window.setTimeout(() => setStep(step + 1), ms);
    return () => window.clearTimeout(timer);
  }, [playing, steps, step]);
  return chosen && !reduced ? step : finishedStep(steps);
}
