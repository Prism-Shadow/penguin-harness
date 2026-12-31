/**
 * What a case adds to the playback of its picture (components/product-window/playback.ts): each of
 * its steps belongs to one beat of the work; and which tab a key moves to.
 */
import type { PlaybackStep } from "../../components/product-window/playback";

export interface CaseStep extends PlaybackStep {
  /** Which of the case's beats this step belongs to, from 0. */
  beat: number;
}

export type BeatState = "waiting" | "working" | "done";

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
