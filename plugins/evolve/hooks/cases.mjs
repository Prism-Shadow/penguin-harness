// The tasks a run works on and what each is scored by. The first is the user's own. The others are
// of the same kind and each a step harder than the one before: one is where a lesson is tried out,
// and where nothing is left to gain on the user's task, they are what the Agent is improved on.
// Every task has its standard, its key conclusion or trials settled and frozen by hash before
// anybody attempts it (for the user's own: before anybody opens a result).
import path from "node:path";
import { agreeBrief, caseBrief, keyBrief, solveBrief, trialsBrief } from "./briefs.mjs";
import { readJson, visiblePath, writeJson } from "./files.mjs";
import { holdStandard, solveSpec } from "./jobs.mjs";
import { differ, hideKey, withKey } from "./key.mjs";
import { withTop } from "./score.mjs";
import { hashOf, pending, resultOf, runDir, want } from "./steps.mjs";
import { LEAST_SEALED } from "./tally.mjs";
import {
  agrees,
  AUTHORS,
  LEAST_AGREED,
  numbered,
  settled,
  trialsFile,
  valued,
  withTrials,
} from "./trials.mjs";
import { balanced, distinct } from "./variety.mjs";

/** The user's task as the first case of a run. */
export const ownCase = (run) => ({
  id: "own",
  at: "",
  task: { request: run.request, context: run.context },
  criteria: run.rubric.criteria,
});

const briefOf = (run, c) => ({
  workspace: visiblePath(run.workspace),
  task: c.task,
  lang: run.language,
});

/**
 * The case number `k` with its standard settled, or null: `want` says what is still being done.
 * `{ none: true }` when the task has no second of its kind.
 */
export function caseOf(run, k) {
  const c = run.cases[k] ?? author(run, k);
  if (!c) return null;
  run.cases[k] = c;
  return c.none || c.standard || settle(run, c) ? c : null;
}

/** Has the next task of the kind written, from the one before it. */
function author(run, k) {
  const last = run.cases[k - 1];
  if (!last?.task) return { none: true };
  const step = `case-${k}`;
  // Whoever writes it may know what the last standard asks, never what came out.
  const criteria = hideKey(last.standard ?? last.criteria);
  const spec = { runs: criteria.some((c) => c.run) };
  if (
    !want(run, step, "case", spec, (dir, check) =>
      caseBrief({ dir, check, task: last.task, criteria, lang: run.language }),
    )
  )
    return { none: true };
  if (pending(run, step)) return null;
  const written = resultOf(run, step);
  if (!written) return null;
  if (written.none) return { none: true };
  return {
    id: step,
    at: `${step}-`,
    title: written.title,
    task: { request: written.task },
    criteria: withTop(written.criteria, run.language),
  };
}

/** Whether a standard needs a key conclusion: for every fact that running the result does not show. */
export const needsKey = (criteria) =>
  criteria.some((c) => !c.trials && !c.run && !c.judged && !c.levels);

/** Settles and freezes the standard of a case; true once it is there. */
function settle(run, c) {
  // Whether there will be trials is known only later, so the key does not wait to find out.
  if (needsKey(c.criteria))
    keyed(
      run,
      c,
      c.criteria,
      c.criteria.some((k) => k.run),
    );
  if (!c.tested && !tested(run, c)) return false;
  if (needsKey(c.tested) || lostTrials(c)) {
    const done = keyed(run, c, c.tested);
    if (!done) return false;
    c.standard = done.criteria;
    c.key = done.key;
  } else c.standard = c.tested;
  return true;
}
/** Criteria that were to be measured, and have to be judged against facts now. */
const lostTrials = (c) => c.tested.some((k) => k.run && !k.trials);

/** Freezes a file of the run by its hash; `advance` looks at all of them before every step. */
function freeze(run, name, value) {
  const file = trialsFile(runDir(run), name);
  writeJson(file, value);
  (run.frozen ??= {})[name] = hashOf(file);
}

/** The trials a lesson was tried on, to keep for a later run; and those of an earlier one, frozen for this. */
export const frozenTrials = (run, c) => readJson(trialsFile(runDir(run), `${c.at}trials`));
export const thawTrials = (run, at, set) => set && freeze(run, `${at}trials`, set);

/** Whether everything that was frozen is as it was. */
export const untouched = (run) =>
  Object.entries(run.frozen ?? {}).every(
    ([name, hash]) => hashOf(trialsFile(runDir(run), name)) === hash,
  );

// ---------------------------------------------------------------- the key conclusion

/**
 * The standard held against its key: null while subagents work on that, else `{ criteria, key }`.
 * `early`, while it is not known yet what will be measured, only has the key worked out.
 */
function keyed(run, c, criteria, early = false) {
  const given = [c.task.request, c.task.context ?? ""].join("\n");
  const brief = briefOf(run, c);
  const steps = [1, 2].map((n) => `${c.at}key-${n}`);
  for (const step of steps)
    want(run, step, "key", { given }, (dir, check) => keyBrief({ dir, check, ...brief }));
  if (early || steps.some((s) => pending(run, s))) return null;
  const handed = steps.map((s) => resultOf(run, s));
  const proposals = handed.map((h) => h?.conclusions ?? []);
  const without = (state) => ({ criteria, key: { state } });
  if (proposals.every((p) => p.length === 0))
    return without(handed.some((h) => h?.none) ? "none" : "failed");
  // Trials that fell through leave no criterion of facts to put a key into only when all are levels.
  if (!criteria.some((k) => !k.trials && !k.levels)) return without("none");
  want(run, `${c.at}agree`, "agree", { given }, (dir, check, real) => {
    holdStandard(real, { A: proposals[0], B: proposals[1] }, criteria);
    return agreeBrief({ dir, check, ...brief });
  });
  if (pending(run, `${c.at}agree`)) return null;
  const agreed = resultOf(run, `${c.at}agree`);
  if (!agreed) return without("failed");
  if (agreed.conclusions.length === 0) return without("none");
  // What two found counts when one of them can show where it is from; else it takes the third's.
  const shown = (row, i) =>
    row.by === "third"
      ? !agreed.open.includes(i)
      : handed.some((h) =>
          h?.conclusions.some((x, k) => !h.open.includes(k) && !differ(x.value, row.value)),
        );
  const conclusions = agreed.conclusions.map((row, i) =>
    row.open || shown(row, i) ? row : { ...row, open: true },
  );
  freeze(run, `${c.at}key`, { conclusions });
  const next = withKey(criteria, agreed.checks, conclusions, agreed.marks, run.language);
  return {
    criteria: next.criteria,
    key: {
      state: conclusions.some((k) => !k.open) ? "agreed" : "open",
      conclusions: conclusions.map(({ what, value, by, open }) => ({ what, value, by, open })),
      changed: next.changed,
      ...(agreed.says ? { says: agreed.says } : {}),
    },
  };
}

// ---------------------------------------------------------------- the trials

function wantSolve(run, step, c, work) {
  const spec = solveSpec(work);
  return want(run, step, "solve", spec, (dir, check, real) => {
    writeJson(path.join(real, "solved.json"), spec.sheet);
    const { task, lang } = briefOf(run, c);
    const dispute = Boolean(work.disputes);
    return solveBrief({ dir, check, task, criteria: c.criteria, lang, dispute });
  });
}

/**
 * What some authors have written, or null while that goes on. Each writes alone, another works
 * every trial out again, and somebody else settles what is in dispute. For an author whose trials
 * stay too much alike a further one is asked, as long as the batch has room.
 */
function batch(run, c, nth, { count, asked }) {
  const { criteria } = c;
  const step = (name) => `${c.at}${name}`;
  const authors = authorsOf(nth, count);
  for (const n of authors) {
    want(run, step(`trials-${n}`), "trials", { criteria, asked }, (dir, check) =>
      trialsBrief({ dir, check, criteria, author: n, asked, ...briefOf(run, c) }),
    );
    if (resultOf(run, step(`trials-${n}`))?.alike && authors.length < IN_BATCH)
      authors.push(authors.at(-1) + 1);
  }
  // Each author's trials go on as soon as they are there.
  const written = authors.map((n) => resultOf(run, step(`trials-${n}`))?.trials ?? []);
  written.forEach((trials, i) => {
    if (trials.length > 0) wantSolve(run, step(`solve-${authors[i]}`), c, { trials });
  });
  if (authors.some((n) => ["trials", "solve"].some((name) => pending(run, step(`${name}-${n}`)))))
    return null;
  const pairs = written.flatMap((trials, i) => {
    const solved = resultOf(run, step(`solve-${authors[i]}`))?.solved;
    return solved ? trials.map((trial, k) => ({ trial, solved: solved[k] })) : [];
  });
  const disputes = pairs.filter((p) => !agrees(p.trial, p.solved));
  if (disputes.length > 0) wantSolve(run, step(`dispute-${nth}`), c, { disputes });
  if (pending(run, step(`dispute-${nth}`))) return null;
  const verdicts = resultOf(run, step(`dispute-${nth}`))?.solved;
  c.batches = nth;
  return {
    written: written.flat().length,
    trials: [
      ...pairs.filter((p) => agrees(p.trial, p.solved)).map((p) => p.trial),
      ...disputes.map((d, i) => verdicts && settled(d, verdicts[i])).filter(Boolean),
    ],
  };
}
/** The numbers of the authors of a batch; there is room for so many in each. */
const IN_BATCH = 4;
export const authorsOf = (nth, count = IN_BATCH) =>
  Array.from({ length: count }, (_, i) => (nth - 1) * IN_BATCH + i + 1);
/** Which batch the steps of an author belong to. */
export const batchOf = (author) => Math.ceil(author / IN_BATCH);
/** How many batches may be written for one set of sealed trials before it counts as too small. */
const BATCHES = 2;

/**
 * The trials of a case; true once `tested`, its standard with them, is there. They are open to
 * whoever improves the result; what a gain is confirmed on comes from other authors (`sealed`).
 */
function tested(run, c) {
  const { criteria } = c;
  const done = (value) => Boolean((c.tested = value));
  if (!criteria.some((k) => k.run)) return done(criteria);
  const made = batch(run, c, 1, AUTHORS[c === run.cases[0] ? "open" : "other"]);
  if (!made) return false;
  const trials = numbered(distinct(made.trials));
  const enough = trials.length >= LEAST_AGREED;
  c.trials = { written: made.written, kept: enough ? trials.length : 0 };
  if (!enough) return done(criteria);
  freeze(run, `${c.at}trials`, { trials });
  c.opened = ["trials"];
  c.held = { trials: [], until: c.batches + BATCHES };
  return done(withTrials(criteria, trials));
}

/**
 * Whether there are enough sealed trials to confirm a gain on; null while they are written, which
 * happens beside the work on the result. Their authors know nothing of the open ones, and a trial
 * that nearly repeats an open one is left out. A set that was used is open from then on.
 */
export function sealed(run, c) {
  while (c.held.trials.length < LEAST_SEALED) {
    const nth = c.batches + 1;
    if (nth > c.held.until) return false;
    const made = batch(run, c, nth, AUTHORS.sealed);
    if (!made) return null;
    const open = openTrials(run, c);
    const rest = c.held.set ? trialsNamed(run, `${c.at}${c.held.set}`) : [];
    const fresh = numbered(valued(made.trials), [...open, ...rest]);
    const trials = balanced(distinct([...rest, ...fresh], open));
    const set = `held-${nth}`;
    freeze(run, `${c.at}${set}`, { trials });
    c.held = { ...c.held, set, trials: trials.map(({ id, criterion }) => ({ id, criterion })) };
  }
  return true;
}

/** What was sealed has been used to look into a gain, so whoever goes on may read it. */
export function unseal(c) {
  c.opened.push(c.held.set);
  c.held = { trials: [], until: c.batches + BATCHES };
}

/** The sets whoever improves a result may read, by name, and the trials in them. */
export const openSets = (c) => c.opened.map((set) => `${c.at}${set}`);
export const openTrials = (run, c) => openSets(c).flatMap((name) => trialsNamed(run, name));

/** Whether a case is measured: whoever scores it runs the result. */
export const isMeasured = (c) => c.standard.some((k) => k.trials);

/**
 * What a set of judges scores by: `{ criteria, trials }`. The ones that confirm a gain get the
 * sealed trials. A task done again (`sets_at`) has the trials it had.
 */
export function measureOf(c, confirming = false) {
  if (!isMeasured(c)) return { criteria: c.standard };
  if (!confirming) return { criteria: c.standard, trials: `${c.sets_at ?? c.at}trials` };
  const plain = c.standard.map(({ trials, ...k }) => k);
  return { criteria: withTrials(plain, c.held.trials), trials: `${c.at}${c.held.set}` };
}

export const textOf = (c) => `${c.task.request}\n${c.task.context ?? ""}`;
/** The key conclusions nobody but the judges may read out. */
export const secretsOf = (c) => (c.key?.conclusions ?? []).map((k) => k.value ?? "").join("\n");
/** The trials the rounds of a case are chosen by. */
export const setOf = (run, c) => trialsNamed(run, `${c.sets_at ?? c.at}trials`);
export const trialsNamed = (run, name) => readJson(trialsFile(runDir(run), name))?.trials ?? [];
