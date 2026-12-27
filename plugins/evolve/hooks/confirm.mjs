// When a gain counts. The judge of a round has picked its winner himself, so two fresh ones look at
// it again. Whoever asks often enough hears yes by chance: a run
// may ask only a few times, never twice about the same result, and keeps every answer it got.
import { isMeasured, measureOf, trialsNamed, wishesFor } from "./cases.mjs";
import { judge, names, safeFor } from "./judges.mjs";
import { clear } from "./mend.mjs";
import { FULL, gained, LITTLE, mean } from "./score.mjs";
import { byKind, proven, tally } from "./tally.mjs";
import { graded, keptWorse } from "./wishes.mjs";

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
 * next that is as good, and ahead of the baseline, gets its own two judges. So does one as good as
 * a result that lost its gain to a wish of the user's: it may be the one that keeps it.
 */
export function asGoodAsRefuted(c, scores, step) {
  const best = scores[c.best.step].total;
  return (
    Boolean(c.refuted?.includes(c.best.step)) &&
    (FULL - best <= LITTLE || breaksWish(c, c.best.step)) &&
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
 * the one after all. They are not asked again: they have answered. Null while something they call
 * wrong in it is settled.
 */
export function settleForLess(run, c) {
  const answer = answerOn(c, c.best.step);
  if (!answer?.small) return false;
  const found = isMeasured(c) ? {} : clear(run, c, c.confirmations.indexOf(answer) + 1, answer);
  c.asking = found === null && !c.mending;
  if (found === null) return null;
  delete answer.small;
  Object.assign(answer, found);
  if (found.left) return refute(c, answer.step);
  answer.passed = true;
  // The figures the user is shown are those of the two who found it.
  c.confirmed = { criteria: c.standard, judges: answer.judges, scores: answer.scores };
  c.gain = gainOf(c, answer);
  return true;
}
/** `mended` is the result with what was wrong in it corrected; the scores are those from before. */
const gainOf = (c, { step, scores, mended }) => ({
  step,
  ...(mended ? { mended } : {}),
  from: scores[c.base],
  to: scores[step],
});
function refute(c, step) {
  (c.refuted ??= []).push(step);
  const round = c.rounds.find((r) => r.step === step);
  Object.assign(round, { helped: false, refuted: true });
  return false;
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

/** By step, what the user asked of the form and both judges (`seen`, as `keptWorse` has them) find kept less well than in the first result. */
export function worseIn(run, c, seen, steps) {
  const wishes = graded(wishesFor(run, c));
  return Object.fromEntries(
    steps.flatMap((step) => {
      const worse = keptWorse(wishes, seen, c.base, step).map(({ words, whys }) => ({
        words,
        whys: whys.filter(safeFor(run, c)),
      }));
      return worse.length > 0 ? [[step, worse]] : [];
    }),
  );
}
/** Whether two judges found that a result keeps a wish of the user's less well than the first one. */
export const breaksWish = (c, step) => (c.confirmations ?? []).some((x) => x.worse?.[step]);
/** The same wishes with their reasons, for whoever works on the result next. */
export const brokenWishes = (c) =>
  (c.confirmations ?? []).flatMap((x) =>
    Object.values(x.worse ?? {}).flatMap((list) =>
      list.map(({ words, whys }) => ({ asked: words, why_it_was_kept_less_well: whys })),
    ),
  );

/**
 * Two fresh judges on the baseline and every round. True when both put the best result above the
 * baseline and would rather hand it over, the sealed trials prove it where there are some, and
 * nothing stands in it any more that was found wrong or that keeps a wish of the user's less well; null while that goes on, with `c.asking` set
 * as long as what is learned from the result can still be of use.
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
  const worse = worseIn(
    run,
    c,
    sheets.map((s) => s.wish),
    steps,
  );
  const better =
    (!counted || proven(counted)) &&
    !worse[step] &&
    sheets.every(
      (s) =>
        gained(rest, s.scores[c.base], s.scores[step]).better &&
        preferred(criteria, s, c.base, step, Boolean(counted)),
    );
  const scores = Object.fromEntries(steps.map((s) => [s, mean(sheets.map((x) => x.scores[s]))]));
  // The first round is asked about whatever it brought, and a little more is no reason to stop.
  const small = early && better && !enough(scores[c.base], scores[step]);
  const doubted = Object.fromEntries(
    steps.map((s) => [s, sheets.flatMap((x, i) => x.doubted(s).map((m) => ({ ...m, by: i + 1 })))]),
  );
  // Of a program the user gets no sentence a judge found wrong, and what it does the tests say.
  const found = better && !small && !counted ? clear(run, c, n, { step, doubted }) : {};
  c.asking = found === null && !c.mending;
  if (found === null) return null;
  c.confirmed = {
    criteria,
    judges: sheets.map(({ scores, ranking }) => ({ scores, ranking })),
    scores,
  };
  c.open = names(
    criteria,
    sheets[0].unsure.filter((id) => sheets[1].unsure.includes(id)),
  );
  (c.confirmations ??= []).push({
    step,
    passed: better && !small && !found.left,
    ...(small ? { small } : {}),
    ...found,
    ...(counted
      ? { tally: counted, kinds: byKind(trialsNamed(run, trials), passed(c.base), passed(step)) }
      : {}),
    doubted,
    ...(Object.keys(worse).length > 0 ? { worse } : {}),
    judges: c.confirmed.judges,
    scores: c.confirmed.scores,
  });
  // What the one who saw less in it would still change, for whoever goes on from there.
  if (early)
    c.told = sheets.reduce((a, b) => (b.scores[step].total < a.scores[step].total ? b : a)).of;
  if (small) return false;
  if (better && !found.left) {
    c.gain = gainOf(c, c.confirmations.at(-1));
    return true;
  }
  return refute(c, step);
}
