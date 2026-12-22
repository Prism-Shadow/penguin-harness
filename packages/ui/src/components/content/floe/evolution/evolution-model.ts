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
    unverified: false,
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

/** Places marks along one side of a fixed one, `gap` apart, closer when the side has no room. */
function stack(from: number, ys: readonly number[], gap: number, limit: number): number[] {
  const way = Math.sign(limit - from) || 1;
  const step = Math.min(gap, Math.abs(limit - from) / Math.max(1, ys.length));
  const nearer = way > 0 ? Math.min : Math.max;
  const farther = way > 0 ? Math.max : Math.min;
  let last = from;
  const placed = ys.map((y) => (last = farther(y, last + way * step)));
  // The last one may not pass the limit, and pushes the ones before it back.
  return placed.map((y, k) => nearer(y, limit - way * step * (placed.length - 1 - k)));
}

/**
 * Moves the marks that would land on another one apart, so scores that tie are drawn side by side
 * instead of hiding one another. The first mark is the total and stays exactly where its score
 * puts it; the rest make room on their own side of it, inside `lo` to `hi`.
 */
export function spread(
  ys: readonly (number | null)[],
  gap: number,
  lo: number,
  hi: number,
): (number | null)[] {
  const out = [...ys];
  const anchor = ys[0] ?? null;
  const rest = ys.flatMap((y, i) => (i === 0 || y === null ? [] : [{ y, i }]));
  const base = anchor ?? lo - gap;
  // Marks level with the total go under it, or over it at the foot of the plot.
  const over = (y: number) => y < base || (y === base && hi - base < gap);
  const place = (marks: { y: number; i: number }[], limit: number) => {
    const placed = stack(
      base,
      marks.map((mark) => mark.y),
      gap,
      limit,
    );
    marks.forEach((mark, k) => {
      out[mark.i] = placed[k]!;
    });
  };
  place(
    rest.filter((mark) => over(mark.y)).sort((a, b) => b.y - a.y || a.i - b.i),
    lo,
  );
  place(
    rest.filter((mark) => !over(mark.y)).sort((a, b) => a.y - b.y || a.i - b.i),
    hi,
  );
  return out;
}

/**
 * Every version's marks, spread: `columns[version][series]`. A score that did not change stays
 * level: it keeps the larger of the shifts its versions needed, so making room for another line
 * never reads as a rise or a fall.
 */
export function spreadColumns(
  columns: readonly (readonly (number | null)[])[],
  gap: number,
  lo: number,
  hi: number,
): (number | null)[][] {
  const placed = columns.map((ys) => spread(ys, gap, lo, hi));
  const shift = (column: number, series: number) =>
    (placed[column]![series] ?? 0) - (columns[column]![series] ?? 0);
  return placed.map((ys, column) =>
    ys.map((y, series) => {
      const own = columns[column]![series];
      if (y === null || own === null || own === undefined) return null;
      const level = columns.flatMap((each, i) => (each[series] === own ? [shift(i, series)] : []));
      return own + level.reduce((far, each) => (Math.abs(each) > Math.abs(far) ? each : far), 0);
    }),
  );
}
