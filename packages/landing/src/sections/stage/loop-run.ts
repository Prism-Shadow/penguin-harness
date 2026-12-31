/**
 * The RSI Loop as numbers alone: for every point of the scroll, where the run is on the ring and
 * which step it has reached. Five steps stand on the ring's right side, one under the other; from
 * the last one the run goes on round the back to the first, where the next version begins.
 *
 * Angles as in pose.ts: 0 right, growing clockwise.
 */
import type { LoopRun } from "./director";

export const LOOP_STEPS = ["try", "score", "improve", "retest", "better"] as const;

/** Where the steps stand on the ring. */
export const STEP_ANGLES = [-0.42, -0.17, 0.06, 0.28, 0.5] as const;

/** The scroll at which the run reaches each step, and at which it leaves it again. */
const REACH = [0.05, 0.23, 0.45, 0.62, 0.82] as const;
const LEAVE = [0.13, 0.36, 0.54, 0.74, 0.88] as const;

const TURN = Math.PI * 2;
/** It comes up from behind the window, and ends a whole turn later on its way to the next round. */
const START = -2.3;
const END = STEP_ANGLES[4] + TURN * 0.62;

const clamp = (t: number) => (t > 0 ? Math.min(t, 1) : 0);
const ease = (t: number) => t * t * (3 - 2 * t);
const part = (p: number, from: number, to: number) => clamp((p - from) / (to - from));

/** The step the run has reached last; -1 before the first. */
export const stepAt = (progress: number): number => REACH.filter((at) => at <= progress).length - 1;

export function runAt(progress: number): LoopRun {
  const p = clamp(progress);
  let angle: number = START + (STEP_ANGLES[0] - START) * ease(part(p, 0, REACH[0]));
  for (let i = 1; i < REACH.length; i++) {
    if (p >= LEAVE[i - 1]!) {
      const [from, to] = [STEP_ANGLES[i - 1]!, STEP_ANGLES[i]!];
      angle = from + (to - from) * ease(part(p, LEAVE[i - 1]!, REACH[i]!));
    }
  }
  if (p >= LEAVE[4]) angle = STEP_ANGLES[4] + (END - STEP_ANGLES[4]) * ease(part(p, LEAVE[4], 1));
  // Not passed: the ring loses its order, and has it back once the improvement is made.
  const disorder =
    0.5 * part(p, REACH[1] + 0.04, REACH[1] + 0.08) * (1 - part(p, REACH[2], LEAVE[2]));
  return { angle, light: 1, disorder };
}

/** Where a step begins on the scroll, for the keyboard and for a click on it. */
export const reachOf = (step: number): number => (REACH[step] ?? 0) + 0.01;
