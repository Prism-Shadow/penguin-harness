// Getting from the first result to a better one: two reviewers score the baseline, an optimiser
// works on the best result so far, and one judge says after every round whether it helped. A gain
// counts once two fresh judges, who had no part in choosing it, find it too, on trials nobody was
// chosen by. A round without a gain is followed by another way of working, until there is a gain
// or the run's limit is reached.
import path from "node:path";
import { METHODS, optimizeBrief, reviewBrief, settleBrief } from "./briefs.mjs";
import { measureOf, textOf } from "./cases.mjs";
import {
  asGoodAsRefuted,
  confirm,
  mended,
  moreConfirmations,
  usedUp,
  worthConfirming,
} from "./confirm.mjs";
import { lengthOf, writeJson } from "./files.mjs";
import { copyWork, holdAnswers, roomFor } from "./jobs.mjs";
import { answerOf, judge, lossesOf, missing, names, sameWork, taskOf } from "./judges.mjs";
import { checkList, FULL, gained, LITTLE, mean, score, trialsPassed } from "./score.mjs";
import { doneJob, frozenWork, need, pending, resultOf, shuffled, want } from "./steps.mjs";

/** The most rounds on one task before the user is asked whether to go on. */
const MAX_ROUNDS = 7;

// ---------------------------------------------------------------- the first score

/** Whether a reviewer's sheet lets a check or a trial stand. */
const holds = (r, id) => r.verdicts[id] === true && !r.open.includes(id);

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
  let causes = [...new Set([...b.causes, ...a.causes])];
  if (disputed.length > 0) {
    const step = `${c.at}settle`;
    const lost = ids.some((id) => facts[id] === false && !disputed.includes(id));
    need(run, step, "review", { ...common, only: disputed, lost }, (dir, check, real) => {
      holdAnswers(real, base);
      return settleBrief({
        dir,
        check,
        ...brief,
        causes,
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
    causes = [...new Set([...last.causes, ...causes])];
  }
  const sheets = [a, b].map((r) => ({ ...r.verdicts, ...facts }));
  c.first = {
    score: mean(sheets.map((s) => score(criteria, s, unsure))),
    causes,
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
      c.limit = true;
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
  c.last = false;
  c.late = false;
  c.most += MAX_ROUNDS;
}

function wantRound(run, c, round) {
  const method = METHODS.find((m) => m.id === round.method);
  const helped = c.rounds.filter((r) => r.helped);
  const first_length = lengthOf(answerOf(run, c.base));
  return want(
    run,
    round.step,
    "optimize",
    { first_length, task_text: textOf(c), ...guards(c) },
    (dir, check, real) => {
      const best = frozenWork(run, round.from);
      copyWork(best, path.join(real, "best"));
      if (round.from !== c.base) copyWork(frozenWork(run, c.base), path.join(real, "first"));
      copyWork(best, real);
      writeJson(path.join(real, "faults.json"), faultsOf(c));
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
        ...taskOf(run, c),
      });
    },
  );
}

/**
 * What the check command holds the work of a round against: the open trials, and once a result was
 * refused for what it had lost of the kept ones, those too. The count says only what is worse than
 * before, never how the rest of them ends.
 */
function guards(c) {
  const { trials } = measureOf(c);
  if (!trials) return {};
  const lost = c.confirmations?.some((x) => x.lost > 0);
  return { guards: [trials, ...(lost ? [measureOf(c, true).trials] : [])] };
}

/** What was measured and came out wrong: how much, and what kinds of input it was. */
const measuredFaults = (c, points, kinds) =>
  c.standard.flatMap((k, i) => {
    if (!k.trials || points[i] >= k.points) return [];
    const passed = trialsPassed(k, points[i]);
    const of = k.trials.length;
    return [
      {
        criterion: k.name,
        points: `${points[i]} of ${k.points}`,
        to_win: Math.round((k.points - points[i]) * 10) / 10,
        failed: `${of - passed} of ${of} tests`,
        kinds_of_input: [...new Set(kinds.flatMap((x) => (x.criterion === i ? x.kinds : [])))],
      },
    ];
  });

/** What the best result so far lost points for: what was measured first, then the most costly. */
function faultsOf(c) {
  const lost_since_first = c.confirmations?.findLast((x) => x.step === c.best.step)?.lost;
  const { score: got, missing: lost, improve, spare = [], unsupported = [], causes } = c.best;
  const measured = measuredFaults(c, got.points, c.best.kinds ?? []).sort(
    (a, b) => b.to_win - a.to_win,
  );
  return {
    ...(lost_since_first > 0
      ? {
          lost: `This result fails ${lost_since_first} of the tests that were kept back and that the first result (first/) passes. That is why it was not taken.`,
        }
      : {}),
    ...(measured.length > 0 ? { measured } : {}),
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
    ...(c.best.steps === false
      ? { steps: "The reader cannot follow line by line how the main figure comes about." }
      : {}),
    causes,
  };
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
  const steps = [...new Set([c.base, c.best.step, round.step])];
  const sheets = judge(run, c, `${c.at}score-${round.n}`, steps, { count: 1, causes: true });
  if (!sheets) return false;
  const [{ scores, of, unsure }] = sheets;
  // The check has sent back what it knew of; files changed after it are caught here.
  const lost = lossesOf(run, c, sheets, round.step, [c.base, c.best.step]);
  const better =
    lost === 0 &&
    (gained(c.standard, scores[c.best.step], scores[round.step]).better ||
      asGoodAsRefuted(c, scores, round.step) ||
      mended(c, scores, round.step));
  Object.assign(round, {
    ...(lost > 0 ? { lost_trials: lost } : {}),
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
