// Getting from the first result to a better one: two reviewers score the baseline, an optimiser
// works on the best result so far, and one judge says after every round whether it helped. A gain
// counts once two fresh judges, who had no part in choosing it, find it too. A round without a gain
// is followed by another way of working, until there is a gain or the run's limit is reached. What
// can be run gets better in another way (programs.mjs).
import path from "node:path";
import { METHODS, optimizeBrief, reviewBrief, settleBrief } from "./briefs.mjs";
import { isMeasured, measureOf, textOf, wishesFor, wishRoom } from "./cases.mjs";
import {
  asGoodAsRefuted,
  brokenWishes,
  confirm,
  moreConfirmations,
  settleForLess,
  usedUp,
  worthConfirming,
} from "./confirm.mjs";
import { lengthOf, writeJson } from "./files.mjs";
import { copyWork, holdAnswers, roomFor } from "./jobs.mjs";
import { answerOf, judge, missing, names, sameWork, taskOf } from "./judges.mjs";
import { checkList, FULL, gained, LITTLE, mean, score } from "./score.mjs";
import { doneJob, frozenWork, need, pending, resultOf, shuffled, want } from "./steps.mjs";

/** The most rounds on one task before the user is asked whether to go on. */
const MAX_ROUNDS = 7;

// ---------------------------------------------------------------- the first score

/** Whether a reviewer's sheet lets a check or a trial stand. */
const holds = (r, id) => r.verdicts[id] === true && !r.open.includes(id);

/** The most causes the user is told. */
const TOLD = 4;
/**
 * Why a result lost points, as the user is told: `{ cause }`, and for one that was run only what
 * tests show, with their number. Two reviewers often name the same one, so of those whose tests
 * another already accounts for the shorter list is left out. `behind` has the tests of each.
 */
function told(sheets, failed) {
  if (!sheets.some((r) => r.tests))
    return { told: [...new Set(sheets.flatMap((r) => r.causes))].map((cause) => ({ cause })) };
  let rows = sheets.flatMap((r) =>
    r.causes.map((cause, i) => ({
      cause,
      trials: new Set((r.tests?.[i] ?? []).filter((id) => failed.has(id))),
    })),
  );
  const [list, behind] = [[], []];
  const seen = new Set();
  const fresh = (row) => [...row.trials].filter((id) => !seen.has(id)).length;
  while (list.length < TOLD) {
    rows = rows.filter((row) => fresh(row) * 2 > row.trials.size);
    if (rows.length === 0) break;
    const next = rows.reduce((a, b) => (fresh(b) > fresh(a) ? b : a));
    list.push({ cause: next.cause, tests: next.trials.size });
    behind.push([...next.trials]);
    next.trials.forEach((id) => seen.add(id));
  }
  return { told: list, behind };
}

/**
 * Scores the baseline of a case; true once `c.first` is there. Two reviewers work side by side. A
 * third settles what they do not agree on where it is a matter of fact; how far a level is reached
 * is a matter of judgement, and there the mean of the two counts.
 */
export function review(run, c) {
  if (c.first) return true;
  const { criteria, trials } = measureOf(c);
  const common = { criteria, trials, task_text: textOf(c) };
  const base = { work: (to) => copyWork(frozenWork(run, c.base), to) };
  const brief = { criteria, ...taskOf(run, c) };
  const steps = [1, 2].map((n) => `${c.at}review-${n}`);
  steps.forEach((step, i) =>
    need(run, step, "review", common, (dir, check, real) => {
      holdAnswers(real, base);
      return reviewBrief({ dir, check, ...brief, faults: i === 1 });
    }),
  );
  if (!steps.every((s) => doneJob(run, s))) return false;
  const [a, b] = steps.map((s) => resultOf(run, s));
  const ids = Object.keys(a.verdicts);
  const levels = new Set(checkList(criteria).flatMap((k) => (k.level ? [k.id] : [])));
  const read = new Set(Object.keys(a.why));
  const disputed = ids.filter(
    (id) => read.has(id) && !levels.has(id) && holds(a, id) !== holds(b, id),
  );
  // A value that came out right only once is no matter of opinion: it does not hold.
  const facts = Object.fromEntries(
    ids.filter((id) => !levels.has(id)).map((id) => [id, holds(a, id) && holds(b, id)]),
  );
  let unsure = a.open.filter((id) => b.open.includes(id));
  let named = [b, a];
  if (disputed.length > 0) {
    const step = `${c.at}settle`;
    const lost = ids.some((id) => facts[id] === false && !disputed.includes(id));
    need(run, step, "review", { ...common, only: disputed, lost }, (dir, check, real) => {
      holdAnswers(real, base);
      return settleBrief({
        dir,
        check,
        ...brief,
        causes: named.flatMap((r) => r.causes.map((cause, i) => ({ cause, trials: r.tests?.[i] }))),
        disputed: disputed.map((id) => ({
          id,
          text: a.asked[id],
          settled: /^[tk]/.test(id),
          reasons: shuffled([a, b]).map((r) => ({ holds: holds(r, id), why: r.why[id] })),
        })),
      });
    });
    if (!doneJob(run, step)) return false;
    const last = resultOf(run, step);
    for (const id of disputed) facts[id] = holds(last, id);
    unsure = [...unsure, ...last.open];
    named = [last, ...named];
  }
  const sheets = [a, b].map((r) => ({ ...r.verdicts, ...facts }));
  c.first = {
    score: mean(sheets.map((s) => score(criteria, s, unsure))),
    causes: [...new Set(named.flatMap((r) => r.causes))],
    ...told(named, new Set(ids.filter((id) => facts[id] === false))),
    ...missing(run, c, criteria, sheets, (id) => [a.why[id], b.why[id]], [a, b]),
  };
  c.open = names(criteria, unsure);
  return true;
}

// ---------------------------------------------------------------- round after round

/**
 * Works on a case until a gain is confirmed (`c.gain`), the limit is reached (`c.limit`) or the
 * first result turns out to have nothing left to win (`c.full`); true once it is over.
 */
export function improve(run, c, atLimit) {
  if (c.gain || c.limit || c.full) return true;
  c.rounds ??= [];
  c.best ??= { step: c.base, ...c.first };
  for (;;) {
    const last = c.rounds.at(-1);
    if (last && !last.scored && !scoreRound(run, c, last)) return false;
    if (c.gain) return true;
    // A judge has read the first result beside another and found next to nothing to improve in it.
    if (c.best.step === c.base && FULL - c.best.score.total <= LITTLE) return (c.full = true);
    // One round is worth its time however late it is.
    c.late ||= c.rounds.length > 0 && atLimit(run);
    const over = c.last || c.late || c.rounds.length >= (c.most ??= MAX_ROUNDS);
    if (over) c.last = true;
    if (worthConfirming(run, c)) {
      const state = confirm(run, c);
      if (state === null) return false;
      if (state) return true;
    }
    // Without a confirmation left no further round could count.
    if (over || usedUp(run)) {
      const less = settleForLess(run, c);
      if (less === null) return false;
      if (!less) c.limit = true;
      return true;
    }
    const n = c.rounds.length + 1;
    const failures = c.rounds.filter((r) => !r.helped).length;
    const method = METHODS[Math.min(failures, METHODS.length - 1)];
    c.rounds.push({ n, step: `${c.at}round-${n}`, method: method.id, from: c.best.step });
  }
}

/** Has the search on a case that ended without a gain go on, for as many rounds again. */
export function searchOn(run, c) {
  moreConfirmations(run);
  c.limit = false;
  c.short = false;
  c.last = false;
  c.late = false;
  c.most += MAX_ROUNDS;
}

function wantRound(run, c, round) {
  const method = METHODS.find((m) => m.id === round.method);
  const helped = c.rounds.filter((r) => r.helped);
  const first_length = lengthOf(answerOf(run, c.base));
  const room = wishRoom(run, c);
  return want(
    run,
    round.step,
    "optimize",
    { first_length, task_text: textOf(c), room },
    (dir, check, real) => {
      const best = frozenWork(run, round.from);
      copyWork(best, path.join(real, "best"));
      copyWork(best, real);
      writeJson(path.join(real, "faults.json"), faultsOf(c, c.best));
      for (const r of helped) {
        const file = path.join(real, "notes", `round-${r.n}.json`);
        writeJson(file, resultOf(run, r.step));
      }
      const tried = c.rounds
        .filter((r) => r.scored && !r.helped)
        .map((r) => METHODS.find((m) => m.id === r.method).name);
      return optimizeBrief({
        dir,
        check,
        method,
        tried: [...new Set(tried)],
        notes: helped.length > 0,
        length: { first: first_length, most: roomFor(first_length) },
        wishes: { asked: wishesFor(run, c), room },
        ...taskOf(run, c),
      });
    },
  );
}

/** What a result lost points for, the most costly first. Of a program only what running it does not show. */
export function faultsOf(c, best) {
  const { score: got, missing: lost, improve, spare = [], unsupported = [], causes } = best;
  return {
    criteria: c.standard
      .map((k, i) => ({
        criterion: k.name,
        points: `${got.points[i]} of ${k.points}`,
        to_win: Math.round((k.points - got.points[i]) * 10) / 10,
        not_reached: lost
          .filter((m) => m.criterion === i)
          .map(({ asked, why }) => ({ asked, why })),
        improve: improve
          .filter((m) => m.criterion === i)
          .map(({ what, evidence }) => ({ what, evidence })),
        in_the_way: spare
          .filter((m) => m.criterion === i)
          .map(({ part, clouds }) => ({ part, makes_the_conclusion_look_uncertain: clouds })),
        without_a_source: unsupported
          .filter((m) => m.criterion === i)
          .map(({ part, wrong, why }) => ({ part, wrong, why })),
      }))
      .filter((row, i) => row.to_win > 0 && !c.standard[i].trials)
      .sort((a, b) => b.to_win - a.to_win),
    ...(best.steps === false
      ? { steps: "The reader cannot follow line by line how the main figure comes about." }
      : {}),
    ...(brokenWishes(c).length > 0 ? { asked_for_and_kept_less_well: brokenWishes(c) } : {}),
    causes,
  };
}

/** Whether a case is at its first round, whose result has nothing to be chosen from. */
const first = (c) => (c.rounds?.length ?? 0) <= 1 && !isMeasured(c);

/**
 * The first round goes straight to the two judges who confirm a gain: one before them could only
 * say whether to ask them. False while they are at it.
 */
function askAtOnce(run, c, round) {
  c.asked = round.step;
  const state = confirm(run, c, { step: c.asked, early: true });
  if (state === null) return false;
  delete c.asked;
  const { scores } = c.confirmations.at(-1);
  const [from, to] = [scores[c.base], scores[round.step]];
  Object.assign(round, {
    scored: true,
    at_once: true,
    helped: Boolean(state || c.confirmations.at(-1).small),
    from_total: from.total,
    total: to.total,
    score: to,
  });
  c.start_score = from;
  // Without a gain that counts, but the better of the two on average, it is what the next round
  // goes on from.
  const step = state || gained(c.standard, from, to).better ? round.step : c.base;
  const faults = c.told ? c.told(step) : {};
  delete c.told;
  c.best = { ...c.best, ...faults, step, score: scores[step] };
  return true;
}

/** One judge scores a round beside the baseline and the best so far; false while that goes on. */
function scoreRound(run, c, round) {
  if (!wantRound(run, c, round)) {
    // Nothing came back twice: a round without a gain, and the next one goes about it differently.
    Object.assign(round, { scored: true, lost: true });
    return true;
  }
  if (pending(run, round.step) || !doneJob(run, round.step)) return false;
  // Work that was there before is not judged again, least of all work that was not confirmed.
  const known = [round.from, c.base, ...(c.refuted ?? [])];
  const same_as = known.find((step) => sameWork(run, step, round.step));
  if (same_as) {
    Object.assign(round, { scored: true, unchanged: true, same_as });
    return true;
  }
  if (first(c)) return askAtOnce(run, c, round);
  const steps = [...new Set([c.base, c.best.step, round.step])];
  const sheets = judge(run, c, `${c.at}score-${round.n}`, steps, { count: 1, causes: true });
  if (!sheets) return false;
  const [{ scores, of, unsure }] = sheets;
  const better =
    gained(c.standard, scores[c.best.step], scores[round.step]).better ||
    asGoodAsRefuted(c, scores, round.step);
  Object.assign(round, {
    scored: true,
    helped: better,
    from_total: scores[c.best.step].total,
    total: scores[round.step].total,
    score: scores[round.step],
  });
  c.open = names(c.standard, unsure);
  // The judge of the round has read both, so what he found missing in either is the newest word.
  const step = better ? round.step : c.best.step;
  c.best = { step, score: scores[step], ...of(step) };
  c.start_score = scores[c.base];
  return true;
}
