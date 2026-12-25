/**
 * What an evolution report says, worked out from its scores: which version to compare with which,
 * and why the Agent stayed as it was. Pure, so every state is tested without a DOM.
 *
 * It claims only what the scores show. A total that did not rise and a check that got worse are
 * reasons in themselves; anything else that kept a version out (two judges who did not agree,
 * say) is only "not confirmed". A value the report does not give stays unknown, never zero.
 */
import { betterOnly, evolutionPart, evolutionVersions, whyNotSaved } from "@prismshadow/floe";
import type {
  FloeEvolutionCheck,
  FloeEvolutionProps,
  FloeEvolutionScore,
  FloeEvolutionVersion,
  FloeLang,
} from "@prismshadow/floe";

/** `result`: the better result is with the reader, and the version is still to be decided. */
export type EvolutionState = "running" | "result" | "improved" | "kept" | "rolled_back";
export type EvolutionReason = "not_higher" | "check" | "not_confirmed";
export type EvolutionStage = "baseline" | "review" | "optimize" | "verify";

/** The steps a run is drawn with: the last one is what its outcome decides, never one under way. */
export const EVOLUTION_STAGES: readonly (EvolutionStage | "upgrade")[] = [
  "baseline",
  "review",
  "optimize",
  "verify",
  "upgrade",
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
  /** Why nothing was adopted; only when rolled back, and then only as far as the scores say. */
  reason?: EvolutionReason;
  /** The reader has a better result although the Agent stayed as it was. */
  betterOnly: boolean;
  /** Why the lesson of that result was not kept, where the report shows it. */
  notSaved?: "worse" | "little" | "unfinished";
  /** An earlier report of the same run has the result; this one tells only of the version. */
  versionOnly: boolean;
  /** The entries are rounds the run named itself, not versions of the Agent. */
  rounds: boolean;
  /** The total before and after: after is the result in use, or an older run's last attempt. */
  total?: EvolutionScoreline;
  /** The index in `versions` that `total.to` belongs to; 0 when there is only the first. */
  shownIndex: number;
  /** The index of the result that is in use; differs where an older run shows what it refused. */
  inUse: number;
  /** The trials the shown version passed, and the first one's count beside it. */
  trials?: { passed: number; before?: number; total: number };
  /**
   * Set when nothing was measured, so every point is an opinion, marked as one or not. A report
   * that marks them all says that no test could be run; an older one only shows that none was.
   */
  opinion?: { testPossible: boolean };
  /** The scored versions, named as the reader knows them. */
  versions: readonly FloeEvolutionVersion[];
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
    measured: false,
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

export function evolutionView(props: FloeEvolutionProps, lang: FloeLang): EvolutionView {
  const part = evolutionPart(props);
  const state: EvolutionState =
    part === "result"
      ? "result"
      : props.phase === "done"
        ? (props.outcome ?? "running")
        : "running";
  const notSaved = whyNotSaved(props);
  const total = totalScore(props.scores);
  const versions = evolutionVersions(props, lang);
  // A report that does not name its best result: the last attempt decided a run that was rolled
  // back, and it is the one the check belongs to.
  const shownIndex =
    props.best ??
    Math.max(
      0,
      state === "rolled_back"
        ? versions.findLastIndex((_, i) => known(total?.values[i]))
        : versions.findLastIndex((version) => !version.rejected),
    );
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
  const view: EvolutionView = {
    state,
    shownIndex,
    inUse: props.best ?? (state === "rolled_back" ? 0 : shownIndex),
    betterOnly: betterOnly(props),
    versionOnly: part === "version",
    ...(notSaved !== undefined ? { notSaved } : {}),
    rounds: versions.some(({ round }) => round !== undefined),
    versions,
    ...(line ? { total: line } : {}),
  };
  const { trials } = props;
  const passed = trials?.passed[shownIndex];
  const before = shownIndex > 0 ? trials?.passed[0] : undefined;
  if (trials !== undefined && known(passed)) {
    view.trials = { passed, total: trials.total, ...(known(before) ? { before } : {}) };
  }
  if (trials === undefined && !props.scores.some((score) => score.measured)) {
    const criteria = props.scores.filter((score) => !score.total);
    view.opinion = {
      testPossible: criteria.length === 0 || criteria.some((score) => !score.judged),
    };
  }
  if (state === "running" && props.phase !== "done") view.stage = props.phase;
  if (state === "rolled_back") {
    // Where the first result stays in use, the rounds after it say whether any scored higher.
    const reached =
      props.best === 0 ? Math.max(...(total?.values.filter(known) ?? []), -Infinity) : to;
    const failed = checkHeld(props.check) === false;
    if (known(from) && known(reached) && reached <= from) view.reason = "not_higher";
    else if (failed) view.reason = "check";
    else if (!view.betterOnly) view.reason = "not_confirmed";
  }
  return view;
}

/** Which attempt the entry at `index` is, counted among the ones that were turned down. */
export const attemptNumber = (versions: readonly FloeEvolutionVersion[], index: number): number =>
  versions.slice(0, index + 1).filter(({ rejected }) => rejected).length;

/** A score as a share of its own maximum, 0 to 100; null when it is unknown. */
export function shareOf(value: number | null | undefined, max: number): number | null {
  return known(value) && max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : null;
}

/**
 * Whether the undo a report offers was carried out, read from what its command printed: the
 * evolution plugin's `evolve.mjs undo` starts with "Undone: ", and says "already taken back on"
 * when it was done before. The model's own words about it are not evidence.
 */
export function tookBack(printed: string | undefined): boolean {
  return (
    printed !== undefined &&
    /^(Undone: |Nothing was undone: .*\balready taken back on )/m.test(printed)
  );
}
