/**
 * How a case plays, without React: the sentence stands alone for a moment, then the steps run one
 * after the other, each inside one beat of the work, and the finished picture stays.
 *
 * A step number is 0 while the sentence stands alone, `k` while the k-th step runs, and one past
 * the last step once everything is done.
 */
export interface CaseStep {
  /** Which of the case's beats this step belongs to, from 0. */
  beat: number;
  /** How long it runs before the next one, in ms. */
  ms: number;
}

export type BeatState = "waiting" | "working" | "done";

/** The sentence alone, before the work starts. */
const LEAD_MS = 900;

export function finishedStep(steps: readonly CaseStep[]): number {
  return steps.length + 1;
}

/** How long to stay on a step; null on the finished picture, which stays. */
export function stepMs(steps: readonly CaseStep[], step: number): number | null {
  if (step === 0) return LEAD_MS;
  return steps[step - 1]?.ms ?? null;
}

export function beatState(steps: readonly CaseStep[], step: number, beat: number): BeatState {
  const first = steps.findIndex((entry) => entry.beat === beat) + 1;
  const last = steps.findLastIndex((entry) => entry.beat === beat) + 1;
  if (step > last) return "done";
  return step >= first ? "working" : "waiting";
}

/** The tab a key moves to, the ends joined; null for a key that is not the tabs'. */
export function tabForKey(key: string, index: number, count: number): number | null {
  if (key === "ArrowRight") return (index + 1) % count;
  if (key === "ArrowLeft") return (index - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
