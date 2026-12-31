/**
 * How a picture of the product plays: it opens on a scene that already makes sense, runs its steps
 * one after the other, and stays on the finished one.
 *
 * A step number is 0 on the opening scene, `k` while the k-th step runs, and one past the last
 * step once everything is done.
 */
import { useEffect, useState } from "react";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";

export interface PlaybackStep {
  /** How long it runs before the next one, in ms. */
  ms: number;
}

/** The opening scene alone, before the first step. */
const LEAD_MS = 900;

export function finishedStep(steps: readonly PlaybackStep[]): number {
  return steps.length + 1;
}

/** How long to stay on a step; null on the finished picture, which stays. */
export function stepMs(steps: readonly PlaybackStep[], step: number): number | null {
  if (step === 0) return LEAD_MS;
  return steps[step - 1]?.ms ?? null;
}

/**
 * The step a picture is on: once through while `active`, held while not. `still` and reduced
 * motion give the finished one. Remount to play again.
 */
export function usePlayback(
  steps: readonly PlaybackStep[],
  { active, still = false }: { active: boolean; still?: boolean },
): number {
  const finished = usePrefersReducedMotion() || still;
  const [step, setStep] = useState(0);
  const playing = active && !finished;
  useEffect(() => {
    const ms = playing ? stepMs(steps, step) : null;
    if (ms === null) return;
    const timer = window.setTimeout(() => setStep(step + 1), ms);
    return () => window.clearTimeout(timer);
  }, [playing, steps, step]);
  return finished ? finishedStep(steps) : step;
}
