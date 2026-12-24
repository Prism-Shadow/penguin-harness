// Judges on answers they know only by a letter: what they are given, how their sheets become
// scores, and what of it an optimiser may read.
import path from "node:path";
import { judgeBrief } from "./briefs.mjs";
import { measureOf, secretsOf, setOf, textOf, trialsNamed } from "./cases.mjs";
import { hashTree, lengthOf, readText, sha256, visiblePath } from "./files.mjs";
import { copyWork, holdAnswers, keyPages, liveData, pagesOf } from "./jobs.mjs";
import { lostBetween, valued } from "./losses.mjs";
import { checkList, score } from "./score.mjs";
import { doneJob, frozenWork, LETTERS, need, neutral, resultOf, shuffled } from "./steps.mjs";
import { leaked, tells } from "./trials.mjs";

export const answerOf = (run, step) => readText(path.join(frozenWork(run, step), "answer.md"));

/** Whether two steps handed in the same work, however its blanks are set. */
export function sameWork(run, a, b) {
  const print = (step) =>
    hashTree(frozenWork(run, step), (rel) => rel === "answer.md") +
    sha256(answerOf(run, step).replace(/\s+/g, ""));
  return print(a) === print(b);
}

export const taskOf = (run, c) => ({
  workspace: visiblePath(run.workspace),
  task: c.task,
  lang: run.language,
});

/** What a result has not reached, as the optimiser may read it: neither a trial nor the key. */
export function missing(run, c, criteria, sheets, whyOf, found) {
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
    unsupported: found
      .flatMap((f) => f.unsupported ?? [])
      .filter((s) => safe(`${s.part} ${s.why ?? ""}`)),
    // Checked when they were handed in; what the open half fails is no secret, which trial it is stays one.
    kinds: found.flatMap((f) => f.kinds ?? []),
    // One reviewer who finds the way to the main figure is enough.
    steps: !found.every((f) => f.steps === false),
  };
}

/** How many trials `step` fails that one of the `earlier` results passes, by the sheets of one set of judges. */
export function lossesOf(run, c, sheets, step, earlier, confirming) {
  const { trials } = measureOf(c, confirming);
  if (!trials) return 0;
  const ids = valued(trialsNamed(run, trials)).map((t) => t.id);
  const [{ passed }] = sheets;
  return new Set(earlier.flatMap((was) => lostBetween(ids, passed(was), passed(step)))).size;
}

/** The criteria with a check that nobody could hold against anything, by name. */
export const names = (criteria, ids) => {
  const unsure = checkList(criteria).filter((k) => k.open || ids.includes(k.id));
  return [...new Set(unsure.map((k) => criteria[k.criterion].name))];
};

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
    const never_opened = Object.fromEntries(
      labels.map((l, k) => [l, resultOf(run, placed(i)[k])?.never_opened ?? []]),
    );
    need(run, step, "judge", { ...spec, labels, never_opened }, (dir, check, real) => {
      const copy = (from) => (to) => copyWork(frozenWork(run, from), to, neutral(run, lesson));
      holdAnswers(real, Object.fromEntries(labels.map((l, k) => [l, copy(placed(i)[k])])));
      const reviews = [1, 2].map((n) => doneJob(run, `${c.at}review-${n}`)).filter(Boolean);
      return judgeBrief({
        dir,
        check,
        criteria,
        labels,
        lengths: labels.map((_, k) => lengthOf(answerOf(run, placed(i)[k]))),
        pages: [
          ...new Set([
            ...keyPages(c.key),
            ...reviews.flatMap((j) => pagesOf(j.dir)),
            ...order.flatMap((from) => resultOf(run, from)?.pages ?? []),
          ]),
        ],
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
      order.map((step) => [
        step,
        {
          ...score(criteria, { ...s.of(step), ...passed(step) }, s.open),
          ...(s.steps ? { steps: s.steps[s.at(step)] } : {}),
        },
      ]),
    ),
    passed,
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
              [
                {
                  improve: s.improve?.[s.at(step)],
                  spare: s.spare?.[s.at(step)],
                  unsupported: s.unsupported?.[s.at(step)],
                  steps: s.steps?.[s.at(step)],
                  kinds: s.kinds?.[s.at(step)],
                },
              ],
            ),
          }),
        }
      : {}),
  }));
}
