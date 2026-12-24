// When a gain counts. The judge of a round has picked its winner himself, so two fresh ones look at
// it again, on trials nobody was chosen by. Whoever asks often enough hears yes by chance: a run
// may ask only a few times, never twice about the same result, and keeps every answer it got.
import { measureOf } from "./cases.mjs";
import { judge, lossesOf, names } from "./judges.mjs";
import { FULL, gained, LITTLE, mean, measuredLoss, trialsPassed } from "./score.mjs";

/** A gain this large is worth confirming at once; a smaller one gets another round first. */
const CLEAR = 15;
/** With more than this share of the measured points still lost, a second round comes before the confirmation. */
const MUCH_LOST = 0.25;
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
  const early = c.rounds.length < 2 && measuredLoss(c.standard, c.best.score) > MUCH_LOST;
  return (
    (gain >= CLEAR && !early) || FULL - c.best.score.total <= LITTLE || helped >= HELPED || c.last
  );
}

/**
 * A result that was refused only for the trials it had lost, and one made from it that is as good:
 * that one has mended them, which the judge of a round cannot see, and gets its own two judges.
 */
export const mended = (c, scores, step) =>
  c.refuted?.includes(c.best.step) &&
  c.confirmations.at(-1).lost > 0 &&
  scores[step].total >= scores[c.best.step].total - LITTLE &&
  gained(c.standard, scores[c.base], scores[step]).better;

/** The points of a sheet that rest on trials, as their count, and the ones a judge gave. */
const split = (criteria, { points }) => ({
  passed: criteria.reduce((n, k, i) => n + (k.trials ? trialsPassed(k, points[i]) : 0), 0),
  judged: criteria.reduce((n, k, i) => n + (k.trials ? 0 : points[i]), 0),
});

/**
 * Whether one judge would rather hand over `fresh` than `old`. What was measured is no matter of
 * opinion: a result that passes fewer trials is not the better one, and of two that read alike the
 * one that passes more is. A judge can still refuse that one for everything else about it.
 */
function preferred(criteria, { scores, ranking }, old, fresh) {
  const ahead = ranking.indexOf(fresh) < ranking.indexOf(old);
  const [was, is] = [old, fresh].map((step) => split(criteria, scores[step]));
  if (is.passed === was.passed) return ahead;
  return is.passed > was.passed && (ahead || is.judged >= was.judged);
}

/**
 * Two fresh judges on the baseline and every round. True when both put the best result above the
 * baseline and would rather hand it over; null while they are at it, with `c.asking` set.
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
  const { criteria } = measureOf(c, true);
  const { step } = c.best;
  // What the first result could do, the one that is handed over has to do as well.
  const lost = lossesOf(run, c, sheets, step, [c.base], true);
  const better =
    lost === 0 &&
    sheets.every(
      (s) =>
        gained(criteria, s.scores[c.base], s.scores[step]).better &&
        preferred(criteria, s, c.base, step),
    );
  c.confirmed = {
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
    ...(lost > 0 ? { lost } : {}),
    ...c.confirmed,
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
