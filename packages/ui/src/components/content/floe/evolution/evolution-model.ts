/**
 * What an evolution report says, worked out from its scores: which version to compare with which,
 * and why the Agent stayed as it was. Pure, so every state is tested without a DOM.
 *
 * It claims only what the scores show. A total that did not rise and a check that got worse are
 * reasons in themselves; anything else that kept a version out (two judges who did not agree,
 * say) is only "not confirmed". A value the report does not give stays unknown, never zero.
 */
import type { FloeEvolutionCheck, FloeEvolutionProps, FloeEvolutionScore } from "@prismshadow/floe";

export type EvolutionState = "running" | "improved" | "kept" | "rolled_back";
export type EvolutionReason = "not_higher" | "check" | "not_confirmed";
export type EvolutionStage = "baseline" | "review" | "optimize" | "verify";

export const EVOLUTION_STAGES: readonly EvolutionStage[] = [
  "baseline",
  "review",
  "optimize",
  "verify",
];

export interface EvolutionScoreline {
  from?: number;
  to?: number;
  max: number;
}

export interface EvolutionView {
  state: EvolutionState;
  /** The step under way; undefined once the run is over. */
  stage?: EvolutionStage;
  /** Why nothing was adopted; only when rolled back. */
  reason?: EvolutionReason;
  /** The total before and after: after is the adopted version, or the best attempt that was not. */
  total?: EvolutionScoreline;
  /** The index in `versions` that `total.to` belongs to. */
  shownIndex: number;
  /** By index in `versions`. */
  rejected: ReadonlySet<number>;
}

const known = (v: number | null | undefined): v is number =>
  typeof v === "number" && Number.isFinite(v);

/** The total of each version: the score marked as one, a lone score, or the sum when all is known. */
export function totalScore(scores: readonly FloeEvolutionScore[]): FloeEvolutionScore | undefined {
  const marked = scores.find((score) => score.total);
  if (marked !== undefined || scores.length === 0) return marked;
  if (scores.length === 1) return scores[0];
  const length = Math.max(...scores.map((score) => score.values.length));
  return {
    name: "",
    total: true,
    judged: false,
    max: scores.reduce((sum, score) => sum + score.max, 0),
    values: Array.from({ length }, (_, i) =>
      scores.reduce<number | null>((sum, score) => {
        const value = score.values[i];
        return sum === null || !known(value) ? null : sum + value;
      }, 0),
    ),
  };
}

/** Whether a check held: another task may not score lower, a second retest must score higher. */
export function checkHeld(check: FloeEvolutionCheck | undefined): boolean | undefined {
  if (check === undefined || !known(check.from) || !known(check.to)) return undefined;
  return check.kind === "retest" ? check.to > check.from : check.to >= check.from;
}

export function evolutionView(props: FloeEvolutionProps): EvolutionView {
  const state: EvolutionState = props.phase === "done" ? (props.outcome ?? "running") : "running";
  const total = totalScore(props.scores);
  const last = Math.max(0, props.versions.length - 1);
  // A run that was rolled back adopted nothing, whether or not the report lists the attempts.
  const rejected = new Set(
    state === "rolled_back"
      ? props.versions.map((_, i) => i).filter((i) => i > 0)
      : props.rejected.filter((i) => i > 0),
  );
  let shownIndex = last;
  if (state === "rolled_back") {
    for (let i = 1, best = -Infinity; i <= last; i += 1) {
      const value = total?.values[i];
      if (known(value) && value > best) {
        best = value;
        shownIndex = i;
      }
    }
  } else {
    while (shownIndex > 0 && rejected.has(shownIndex)) shownIndex -= 1;
  }
  const from = total?.values[0];
  const to = shownIndex > 0 ? total?.values[shownIndex] : undefined;
  const line: EvolutionScoreline | undefined =
    total === undefined || (!known(from) && !known(to))
      ? undefined
      : {
          max: total.max,
          ...(known(from) ? { from } : {}),
          ...(known(to) ? { to } : {}),
        };
  const view: EvolutionView = { state, shownIndex, rejected, ...(line ? { total: line } : {}) };
  if (props.phase !== "done") view.stage = props.phase;
  if (state === "rolled_back") {
    view.reason =
      known(from) && known(to) && to <= from
        ? "not_higher"
        : checkHeld(props.check) === false
          ? "check"
          : "not_confirmed";
  }
  return view;
}

/** A score as a share of its own maximum, 0 to 100; null when it is unknown. */
export function shareOf(value: number | null | undefined, max: number): number | null {
  return known(value) && max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : null;
}

/**
 * Pushes marks that would land on each other apart by `gap`, in the order given, and keeps them
 * between `lo` and `hi`: scores that tie are drawn side by side instead of hiding one another.
 */
export function spread(
  ys: readonly (number | null)[],
  gap: number,
  lo: number,
  hi: number,
): (number | null)[] {
  const order = ys
    .map((y, i) => ({ y, i }))
    .filter((mark): mark is { y: number; i: number } => mark.y !== null)
    .sort((a, b) => a.y - b.y || a.i - b.i);
  const placed = order.map((mark) => Math.max(lo, mark.y));
  for (let k = 1; k < placed.length; k += 1) {
    placed[k] = Math.max(placed[k]!, placed[k - 1]! + gap);
  }
  for (let k = placed.length - 1, limit = hi; k >= 0; k -= 1, limit -= gap) {
    placed[k] = Math.min(placed[k]!, limit);
  }
  const out: (number | null)[] = ys.map(() => null);
  order.forEach((mark, k) => {
    out[mark.i] = placed[k]!;
  });
  return out;
}
