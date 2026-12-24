// When a gain counts. The judge of a round has picked its winner himself, so two fresh ones look at
// it again. Whoever asks often enough hears yes by chance: a run
// may ask only a few times, never twice about the same result, and keeps every answer it got.
import { measureOf, trialsNamed } from "./cases.mjs";
import { judge, names } from "./judges.mjs";
import { FULL, gained, LITTLE, mean } from "./score.mjs";
import { byKind, proven, tally } from "./tally.mjs";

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

const enough = (from, to) => to.total - from.total >= CLEAR || FULL - to.total <= LITTLE;
/** What the two judges said about a result, if they were ever asked. */
const answerOn = (c, step) => c.confirmations?.find((x) => x.step === step);
/** How often a gain on this task was looked into and did not count. */
export const inVain = (c) => (c.confirmations ?? []).filter((x) => !x.passed).length;

/** Whether the best result is far enough ahead of the baseline to have that confirmed. */
export function worthConfirming(run, c) {
  if (usedUp(run)) return false;
  if (c.best.step === c.base || answerOn(c, c.best.step)) return false;
  const helped = c.rounds.filter((r) => r.helped).length;
  return enough(c.start_score, c.best.score) || helped >= HELPED || c.last;
}

/**
 * When the search is over with a gain that both had found and that was too small to stop at, it is
 * the one after all. They are not asked again: they have answered.
 */
export function settleForLess(c) {
  const answer = answerOn(c, c.best.step);
  if (!answer?.small) return false;
  delete answer.small;
  answer.passed = true;
  // The figures the user is shown are those of the two who found it.
  c.confirmed = { criteria: c.standard, judges: answer.judges, scores: answer.scores };
  c.gain = gainOf(c, answer);
  return true;
}
const gainOf = (c, { step, scores }) => ({ step, from: scores[c.base], to: scores[step] });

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
export function confirm(run, c, { step = c.best.step, early = false } = {}) {
  const n = (c.confirmations?.length ?? 0) + 1;
  const rounds = c.rounds.filter((r) => !r.unchanged && !r.lost).map((r) => r.step);
  const steps = [...new Set([c.base, step, ...rounds.slice(-SIDE_BY_SIDE)])];
  const sheets = judge(run, c, `${c.at}confirm-${n}`, steps, {
    count: 2,
    confirming: true,
    ranking: true,
    causes: early,
  });
  c.asking = !sheets;
  if (!sheets) return null;
  const { criteria, trials } = measureOf(c, true);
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
  // The first round is asked about whatever it brought, and a little more is no reason to stop.
  const { scores } = c.confirmed;
  const small = early && better && !enough(scores[c.base], scores[step]);
  (c.confirmations ??= []).push({
    step,
    passed: better && !small,
    ...(small ? { small } : {}),
    ...(counted
      ? { tally: counted, kinds: byKind(trialsNamed(run, trials), passed(c.base), passed(step)) }
      : {}),
    doubted: Object.fromEntries(steps.map((s) => [s, sheets.flatMap((x) => x.doubted(s))])),
    judges: c.confirmed.judges,
    scores: c.confirmed.scores,
  });
  // What the one who saw less in it would still change, for whoever goes on from there.
  if (early)
    c.told = sheets.reduce((a, b) => (b.scores[step].total < a.scores[step].total ? b : a)).of;
  if (small) return false;
  if (better) {
    c.gain = gainOf(c, c.confirmations.at(-1));
    return true;
  }
  (c.refuted ??= []).push(step);
  const round = c.rounds.find((r) => r.step === step);
  Object.assign(round, { helped: false, refuted: true });
  return false;
}
