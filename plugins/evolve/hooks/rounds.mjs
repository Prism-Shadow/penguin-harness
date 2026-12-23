// Getting from the first result to a better one: two reviewers score the baseline, an optimiser
// works on the best result so far, and one judge says after every round whether it helped. A gain
// counts once two fresh judges, who had no part in choosing it, find it too, on trials nobody was
// chosen by. A round without a gain is followed by another way of working, until there is a gain
// or the run's limit is reached.
import path from "node:path";
import { judgeBrief, METHODS, optimizeBrief, reviewBrief, settleBrief } from "./briefs.mjs";
import { measureOf, secretsOf, setOf, textOf } from "./cases.mjs";
import { hashTree, lengthOf, readText, visiblePath, writeJson } from "./files.mjs";
import { copyWork, holdAnswers, keyPages, liveData, pagesOf, roomFor } from "./jobs.mjs";
import { checkList, FULL, gained, LITTLE, mean, score } from "./score.mjs";
import {
  doneJob,
  frozenWork,
  LETTERS,
  need,
  neutral,
  pending,
  resultOf,
  shuffled,
  want,
} from "./steps.mjs";
import { leaked, tells } from "./trials.mjs";

/** A gain this large is worth confirming at once; a smaller one gets another round first. */
const CLEAR = 15;
/** Rounds that helped before the gain is confirmed whatever its size. */
const HELPED = 2;
/** The most rounds on one task before the user is asked whether to go on. */
const MAX_ROUNDS = 7;
/** The most rounds that are confirmed side by side, the latest ones. */
const SIDE_BY_SIDE = 6;

const answerOf = (run, step) => readText(path.join(frozenWork(run, step), "answer.md"));

const taskOf = (run, c) => ({
  workspace: visiblePath(run.workspace),
  task: c.task,
  lang: run.language,
});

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

/** What a result has not reached, as the optimiser may read it: neither a trial nor the key. */
function missing(run, c, criteria, sheets, whyOf, found) {
  const safe = (text) =>
    !tells(text, [secretsOf(c)], textOf(c)) && !leaked(text, setOf(run, c), textOf(c));
  const lost = checkList(criteria).filter(
    (k) => sheets.some((s) => s[k.id] !== true) && k.id in sheets[0],
  );
  return {
    missing: lost.map((k) => ({
      criterion: k.criterion,
      asked: k.hidden ?? k.text,
      // Why a key conclusion is wrong would say what the right one is.
      why: k.key ? [] : whyOf(k.id).filter((w) => w && safe(w)),
    })),
    improve: found
      .flatMap((f) => f.improve ?? [])
      .filter((i) => safe(`${i.what} ${i.evidence}`))
      .map(({ criterion, what, evidence }) => ({ criterion, what, evidence })),
    spare: found.flatMap((f) => f.spare ?? []).filter((s) => safe(s.part)),
  };
}

/** The criteria with a check that nobody could hold against anything, by name. */
const names = (criteria, ids) => {
  const unsure = checkList(criteria).filter((k) => k.open || ids.includes(k.id));
  return [...new Set(unsure.map((k) => criteria[k.criterion].name))];
};

// ---------------------------------------------------------------- blind sets

/**
 * Judges for one set of answers, `count` of them; every other one gets the order turned round.
 * Returns their scores by step once all are done, else null.
 */
export function judge(run, c, prefix, steps, { count, confirming, ranking, causes, lesson }) {
  const { criteria, trials } = measureOf(c, confirming);
  const order = ((run.orders ??= {})[prefix] ??= shuffled(steps));
  const jobs = Array.from({ length: count }, (_, i) => `${prefix}-${i + 1}`);
  const placed = (i) => (i % 2 === 0 ? order : [...order].reverse());
  const spec = { criteria, trials, ranking, causes, task_text: textOf(c) };
  jobs.forEach((step, i) => {
    const labels = placed(i).map((_, k) => LETTERS[k]);
    need(run, step, "judge", { ...spec, labels }, (dir, check, real) => {
      const copy = (from) => (to) => copyWork(frozenWork(run, from), to, neutral(run, lesson));
      holdAnswers(real, Object.fromEntries(labels.map((l, k) => [l, copy(placed(i)[k])])));
      const reviews = [1, 2].map((n) => doneJob(run, `${c.at}review-${n}`)).filter(Boolean);
      return judgeBrief({
        dir,
        check,
        criteria,
        labels,
        lengths: labels.map((_, k) => lengthOf(answerOf(run, placed(i)[k]))),
        pages: [...new Set([...keyPages(c.key), ...reviews.flatMap((j) => pagesOf(j.dir))])],
        data: reviews.flatMap((j) => liveData(j.dir)),
        ranking,
        causes,
        ...taskOf(run, c),
      });
    });
  });
  if (!jobs.every((s) => doneJob(run, s))) return null;
  const sheets = jobs.map((s, i) => {
    const result = resultOf(run, s);
    const at = (step) => LETTERS[placed(i).indexOf(step)];
    return { ...result, at, of: (step) => result.verdicts[at(step)] };
  });
  // The trials ran once for each judge. One counts only if it passed every time.
  const ids = criteria.flatMap((k) => k.trials ?? []);
  const passed = (step) =>
    Object.fromEntries(ids.map((id) => [id, sheets.every((s) => s.of(step)[id] === true)]));
  return sheets.map((s) => ({
    scores: Object.fromEntries(
      order.map((step) => [step, score(criteria, { ...s.of(step), ...passed(step) }, s.open)]),
    ),
    unsure: s.open,
    ...(ranking
      ? { ranking: s.ranking.map((l) => placed(sheets.indexOf(s))[LETTERS.indexOf(l)]) }
      : {}),
    ...(causes
      ? {
          of: (step) => ({
            causes: s.causes[s.at(step)],
            ...missing(
              run,
              c,
              criteria,
              [{ ...s.of(step), ...passed(step) }],
              (id) => [s.why[id]?.[s.at(step)]],
              [{ improve: s.improve?.[s.at(step)], spare: s.spare?.[s.at(step)] }],
            ),
          }),
        }
      : {}),
  }));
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
    const over =
      c.last || (c.rounds.length > 0 && atLimit(run)) || c.rounds.length >= (c.most ??= MAX_ROUNDS);
    if (over) c.last = true;
    if (worthConfirming(c)) {
      const state = confirm(run, c);
      if (state === null) return false;
      if (state) return true;
    }
    if (over) {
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
export function searchOn(c) {
  c.limit = false;
  c.last = false;
  c.most += MAX_ROUNDS;
}

function wantRound(run, c, round) {
  const method = METHODS.find((m) => m.id === round.method);
  const helped = c.rounds.filter((r) => r.helped);
  const first_length = lengthOf(answerOf(run, c.base));
  return want(run, round.step, "optimize", { first_length }, (dir, check, real) => {
    const best = frozenWork(run, round.from);
    copyWork(best, path.join(real, "best"));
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
  });
}

/** What the best result so far lost points for, the most costly criterion first. */
function faultsOf(c) {
  const { score: got, missing: lost, improve, spare = [], causes } = c.best;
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
      }))
      .filter((row) => row.to_win > 0)
      .sort((a, b) => b.to_win - a.to_win),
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
  const same = (step) => hashTree(frozenWork(run, step)) === hashTree(frozenWork(run, round.step));
  if (same(round.from)) {
    Object.assign(round, { scored: true, unchanged: true });
    return true;
  }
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
/**
 * Nothing scores above a result that has all the points. Where such a one was not confirmed, the
 * next that is as good, and ahead of the baseline, gets its own two judges.
 */
function asGoodAsRefuted(c, scores, step) {
  const best = scores[c.best.step].total;
  return (
    Boolean(c.refuted?.includes(c.best.step)) &&
    FULL - best <= LITTLE &&
    scores[step].total >= best &&
    gained(c.standard, scores[c.base], scores[step]).better
  );
}

/** Whether the best result is far enough ahead of the baseline to have that confirmed. */
function worthConfirming(c) {
  if (c.best.step === c.base || c.refuted?.includes(c.best.step)) return false;
  const gain = c.best.score.total - c.start_score.total;
  const helped = c.rounds.filter((r) => r.helped).length;
  return gain >= CLEAR || FULL - c.best.score.total <= LITTLE || helped >= HELPED || c.last;
}

/**
 * Two fresh judges on the baseline and every round. True when both put the best result above the
 * baseline and would rather hand it over; null while they are at it.
 */
function confirm(run, c) {
  const n = (c.refuted?.length ?? 0) + 1;
  const rounds = c.rounds.filter((r) => !r.unchanged && !r.lost).map((r) => r.step);
  const steps = [...new Set([c.base, c.best.step, ...rounds.slice(-SIDE_BY_SIDE)])];
  const sheets = judge(run, c, `${c.at}confirm-${n}`, steps, {
    count: 2,
    confirming: true,
    ranking: true,
  });
  if (!sheets) return null;
  const { criteria } = measureOf(c, true);
  const { step } = c.best;
  const ahead = (s) => s.ranking.indexOf(step) < s.ranking.indexOf(c.base);
  const better = sheets.every(
    (s) => gained(criteria, s.scores[c.base], s.scores[step]).better && ahead(s),
  );
  c.confirmed = {
    judges: sheets.map(({ scores, ranking }) => ({ scores, ranking })),
    scores: Object.fromEntries(steps.map((s) => [s, mean(sheets.map((x) => x.scores[s]))])),
  };
  c.open = names(
    criteria,
    sheets[0].unsure.filter((id) => sheets[1].unsure.includes(id)),
  );
  if (better) {
    c.gain = { step, from: c.confirmed.scores[c.base], to: c.confirmed.scores[step] };
    return true;
  }
  (c.refuted ??= []).push(step);
  const round = c.rounds.find((r) => r.step === step);
  Object.assign(round, { helped: false, refuted: true });
  return false;
}
