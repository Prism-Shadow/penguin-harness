// When a gain counts. The judge of a round has picked its winner himself, so two fresh ones look at
// it again. Whoever asks often enough hears yes by chance: a run
// may ask only a few times, never twice about the same result, and keeps every answer it got.
import { measureOf } from "./cases.mjs";
import { judge, names } from "./judges.mjs";
import { FULL, gained, LITTLE, mean } from "./score.mjs";
import { proven, tally } from "./tally.mjs";

/** A gain this large is worth confirming at once; a smaller one gets another round first. */
const CLEAR = 15;
/** Rounds that helped before the gain is confirmed whatever its size. */
const HELPED = 2;
/** The most rounds that are confirmed side by side, the latest ones. */
const SIDE_BY_SIDE = 6;
/** How often one run may have a gain confirmed, all its tasks together. */
export const CONFIRMATIONS = 3;

const asked = (run) => run.cases.reduce((n, c) => n + (c.confirmations?.length ?? 0), 0);
/** Whether no gain can count any more in this run. */
export const usedUp = (run) => asked(run) >= (run.confirmations ?? CONFIRMATIONS);
/** The user has a run without a gain go on, which gives it as many again. */
export const moreConfirmations = (run) =>
  (run.confirmations = (run.confirmations ?? CONFIRMATIONS) + CONFIRMATIONS);

/**
 * Nothing scores above a result that has all the points. Where such a one was not confirmed, the
 * next that is as good, and ahead of the baseline, gets its own two judges.
 */
export function asGoodAsRefuted(c, scores, step) {
  const best = scores[c.best.step].total;
  return (
    Boolean(c.refuted?.includes(c.best.step)) &&
    FULL - best <= LITTLE &&
    scores[step].total >= best &&
    gained(c.standard, scores[c.base], scores[step]).better
  );
}

/** Whether the best result is far enough ahead of the baseline to have that confirmed. */
export function worthConfirming(run, c) {
  if (usedUp(run)) return false;
  if (c.best.step === c.base || c.refuted?.includes(c.best.step)) return false;
  const gain = c.best.score.total - c.start_score.total;
  const helped = c.rounds.filter((r) => r.helped).length;
  return gain >= CLEAR || FULL - c.best.score.total <= LITTLE || helped >= HELPED || c.last;
}

/**
 * Whether one judge would rather hand over `fresh` than `old`. Between two programs he has to put
 * one first even where he sees no difference, and there the trials have spoken: so his order is
 * held against the new one only when he also gave the old one more for what a trial does not show.
 */
function preferred(criteria, { scores, ranking }, old, fresh, measured) {
  if (ranking.indexOf(fresh) < ranking.indexOf(old)) return true;
  const judged = (step) =>
    scores[step].points.reduce((n, p, i) => n + (criteria[i].trials ? 0 : p), 0);
  return measured && judged(fresh) >= judged(old);
}

/**
 * Two fresh judges on the baseline and every round. True when both put the best result above the
 * baseline and would rather hand it over, and the sealed trials prove it where there are some; null
 * while they are at it, with `c.asking` set.
 */
export function confirm(run, c) {
  const n = (c.refuted?.length ?? 0) + 1;
  const rounds = c.rounds.filter((r) => !r.unchanged && !r.lost).map((r) => r.step);
  const steps = [...new Set([c.base, c.best.step, ...rounds.slice(-SIDE_BY_SIDE)])];
  const sheets = judge(run, c, `${c.at}confirm-${n}`, steps, {
    count: 2,
    confirming: true,
    ranking: true,
  });
  c.asking = !sheets;
  if (!sheets) return null;
  const { criteria, trials } = measureOf(c, true);
  const { step } = c.best;
  const [{ passed }] = sheets;
  const ids = criteria.flatMap((k) => k.trials ?? []);
  const counted = trials && tally(ids, passed(c.base), passed(step));
  // Whether a criterion that is measured has lost something is the tally's to say.
  const rest = criteria.map((k) => (k.trials ? { ...k, mandatory: false } : k));
  const better =
    (!counted || proven(counted)) &&
    sheets.every(
      (s) =>
        gained(rest, s.scores[c.base], s.scores[step]).better &&
        preferred(criteria, s, c.base, step, Boolean(counted)),
    );
  c.confirmed = {
    criteria,
    judges: sheets.map(({ scores, ranking }) => ({ scores, ranking })),
    scores: Object.fromEntries(steps.map((s) => [s, mean(sheets.map((x) => x.scores[s]))])),
  };
  c.open = names(
    criteria,
    sheets[0].unsure.filter((id) => sheets[1].unsure.includes(id)),
  );
  (c.confirmations ??= []).push({
    step,
    passed: better,
    ...(counted ? { tally: counted } : {}),
    judges: c.confirmed.judges,
    scores: c.confirmed.scores,
  });
  if (better) {
    c.gain = { step, from: c.confirmed.scores[c.base], to: c.confirmed.scores[step] };
    return true;
  }
  (c.refuted ??= []).push(step);
  const round = c.rounds.find((r) => r.step === step);
  Object.assign(round, { helped: false, refuted: true });
  return false;
}
