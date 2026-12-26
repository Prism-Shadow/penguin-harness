// The tasks a run works on and what each is scored by. The first is the user's own. The others are
// of the same kind and each a step harder than the one before: one is where a lesson is tried out,
// and where nothing is left to gain on the user's task, they are what the Agent is improved on.
// Every task has its standard, its key conclusion or trials settled and frozen by hash before
// anybody opens a result of it.
import path from "node:path";
import { agreeBrief, caseBrief, keyBrief, solveBrief, trialsBrief } from "./briefs.mjs";
import { readJson, writeJson } from "./files.mjs";
import { holdStandard, solveSpec } from "./jobs.mjs";
import { differ, hideKey, withKey } from "./key.mjs";
import { FOUND } from "./open.mjs";
import { withTop } from "./score.mjs";
import { frozenWork, hashOf, pending, resultOf, runDir, want } from "./steps.mjs";
import { LEAST_SEALED } from "./tally.mjs";
import {
  agrees,
  asRuled,
  AUTHORS,
  LEAST_AGREED,
  numbered,
  settled,
  trialsFile,
  valued,
  withTrials,
} from "./trials.mjs";
import { balanced, distinct } from "./variety.mjs";
import { roomOf } from "./wishes.mjs";
import { workspaceFor } from "./workspace.mjs";

/** The user's task as the first case of a run. */
export const ownCase = (run) => ({
  id: "own",
  at: "",
  task: { request: run.request, context: run.context },
  criteria: run.rubric.criteria,
  // What cannot be run is measured by moments of its use (moments.mjs).
  ...(run.rubric.criteria.some((c) => c.run) ? {} : { moments: true }),
});

/** Whether a case is measured by moments of its use, not by trials and not by judges. */
export const byMoments = (c) => c?.moments === true;

export const briefOf = (run, c) => ({
  workspace: workspaceFor(run),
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
export function freeze(run, name, value) {
  const file = trialsFile(runDir(run), name);
  writeJson(file, value);
  (run.frozen ??= {})[name] = hashOf(file);
}

/** The trials a lesson was tried on in an earlier run, frozen for this one. */
export const thawTrials = (run, at, set) => set && freeze(run, `${at}trials`, set);

/** Whether everything that was frozen is as it was. */
export const untouched = (run) =>
  Object.entries(run.frozen ?? {}).every(
    ([name, hash]) => hashOf(trialsFile(runDir(run), name)) === hash,
  );

// ---------------------------------------------------------------- what the user asked of the form

/** Takes the wishes down with the standard, before anybody has seen an answer. */
export const freezeWishes = (run, wishes) => wishes.length > 0 && freeze(run, "wishes", { wishes });
/** They are about the user's own task; another one of the kind has words of its own. */
export const wishesFor = (run, c) =>
  c === run.cases[0] ? (readJson(trialsFile(runDir(run), "wishes"))?.wishes ?? []) : [];
/** What of them a script can count, measured on the first result of the case. */
export const wishRoom = (run, c) => roomOf(wishesFor(run, c), frozenWork(run, c.base));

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

export function wantSolve(run, step, c, work) {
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
function batch(run, c, nth, { count, asked }, at = c.at) {
  const { criteria } = c;
  const step = (name) => `${at}${name}`;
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
  return {
    written: written.flat().length,
    trials: agreed(pairs, disputes, resultOf(run, step(`dispute-${nth}`))?.solved),
  };
}
/** The trials two arrived at, and the disputed ones as a third settled them. */
const agreed = (pairs, disputes, verdicts) => [
  ...pairs.filter((p) => agrees(p.trial, p.solved)).map((p) => p.trial),
  ...disputes.map((d, i) => verdicts && settled(d, verdicts[i])).filter(Boolean),
];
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
  c.batches = 1;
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
    c.batches = nth;
    const open = [...everOpen(run, c), ...guards(run, c)];
    const rest = c.held.set ? trialsNamed(run, `${c.at}${c.held.set}`) : [];
    const fresh = numbered(valued(made.trials), [...open, ...rest]);
    const trials = balanced(distinct([...rest, ...fresh], open));
    const set = `held-${nth}`;
    freeze(run, `${c.at}${set}`, { trials });
    c.held = { ...c.held, set, trials: trials.map(({ id, criterion }) => ({ id, criterion })) };
  }
  return true;
}

/** The steps of the guard set stand under this name. */
export const GUARD = "guard-";
const guards = (run, c) => (c.guard?.set ? trialsNamed(run, c.guard.set) : []);

/**
 * Whether the guard set is there: more trials, by authors of their own, that whoever improves a
 * program is not shown. His check runs them and tells him how many come out right. Work that gets
 * fewer than what it began with goes back, for he can break what the open ones do not show. Only
 * those he loses that the first result gets right are his to read (open.mjs).
 */
export function guarded(run, c) {
  if (c.guard) return true;
  const made = batch(run, c, 1, AUTHORS.guard, `${c.at}${GUARD}`);
  if (!made) return false;
  const known = everSeen(run, c);
  const trials = distinct(numbered(valued(made.trials), known), known);
  if (trials.length < LEAST_AGREED) return Boolean((c.guard = { kept: 0 }));
  const set = `${c.at}guard`;
  freeze(run, set, { trials });
  c.guard = { set, kept: trials.length };
  return true;
}

/** What was sealed has been used to look into a gain, so whoever goes on may read it. */
export function unseal(c) {
  c.opened.push(c.held.set);
  c.held = { trials: [], until: c.batches + BATCHES };
}

/** The sets whoever improves a result may read, by name, and the trials in them, as they were ruled on. */
export const openSets = (c) => c.opened.map((set) => `${c.at}${set}`);
const everOpen = (run, c) => openSets(c).flatMap((name) => trialsNamed(run, name));
export const openTrials = (run, c) => asRuled(everOpen(run, c), c.ruled);

/** What stands in any set there is so far, sealed ones included: nothing new may repeat it. */
export const everSeen = (run, c) => [
  ...everOpen(run, c),
  ...(c.held.set ? trialsNamed(run, `${c.at}${c.held.set}`) : []),
  ...guards(run, c),
];
/** Adds to the open trials what was found where the versions part. */
export function addOpen(run, c, trials) {
  freeze(run, `${c.at}${FOUND}1`, { trials });
  c.opened.push(`${FOUND}1`);
}

/**
 * What became of the trials a round holds to be wrong; null while somebody else looks into them. He
 * has both values and no name to either. A trial that he upholds stays, and nobody objects again.
 */
export function ruled(run, c, round) {
  const objections = (resultOf(run, round.step)?.objections ?? []).filter(
    ({ id }) => !c.ruled?.[id],
  );
  if (objections.length === 0) return true;
  // He may have been shown some of the guard set, too.
  const trials = asRuled([...everOpen(run, c), ...guards(run, c)], c.ruled);
  const disputes = objections.map(({ id, right }) => ({
    trial: trials.find((t) => t.id === id),
    solved: right ? { expect: right.map((value) => ({ value })) } : { undecided: true },
  }));
  const step = `${c.at}rule-${round.n}`;
  wantSolve(run, step, c, { disputes });
  if (pending(run, step)) return null;
  const verdicts = resultOf(run, step)?.solved;
  // Nobody has decided, so they stay.
  if (!verdicts) return true;
  c.ruled ??= {};
  disputes.forEach((d, i) => {
    const trial = settled(d, verdicts[i]);
    c.ruled[d.trial.id] =
      trial === d.trial ? { stands: true } : trial ? { expect: trial.expect } : { out: true };
  });
  round.ruled = {
    of: disputes.length,
    stand: disputes.filter((d) => c.ruled[d.trial.id].stands).length,
  };
  return true;
}

/** Whether a case is measured: whoever scores it runs the result. */
export const isMeasured = (c) => c.standard.some((k) => k.trials);

/**
 * What a set of judges scores by: `{ criteria, trials }`. The ones that confirm a gain get the
 * sealed trials. A task done again (`sets_at`) has the trials it had.
 */
export function measureOf(c, confirming = false) {
  if (!isMeasured(c)) return { criteria: c.standard };
  if (!confirming) return { criteria: c.standard, trials: trialSet(c) };
  const set = `${c.at}${c.held.set}`;
  return { criteria: asTried(c, set, c.held.trials).standard, trials: set };
}
/** The name of the set a case is scored by; one that is done again has the set it had. */
export const trialSet = (c) => c.set ?? `${c.sets_at ?? c.at}trials`;
/** A case scored by another set of trials. */
export const asTried = (c, set, trials) => ({
  ...c,
  set,
  standard: withTrials(
    c.standard.map(({ trials: _, ...k }) => k),
    trials,
  ),
});

export const textOf = (c) => `${c.task.request}\n${c.task.context ?? ""}`;
/** The key conclusions nobody but the judges may read out. */
export const secretsOf = (c) => (c.key?.conclusions ?? []).map((k) => k.value ?? "").join("\n");
/** The trials the rounds of a case are chosen by. */
export const setOf = (run, c) => trialsNamed(run, trialSet(c));
export const trialsNamed = (run, name) => readJson(trialsFile(runDir(run), name))?.trials ?? [];
