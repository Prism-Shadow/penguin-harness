// The tasks a run works on and what each is scored by. The first is the user's own. The others are
// of the same kind and each a step harder than the one before: one is where a lesson is tried out,
// and where nothing is left to gain on the user's task, they are what the Agent is improved on.
// Every task has its standard, its key conclusion or trials settled and frozen by hash before
// anybody attempts it (for the user's own: before anybody opens a result).
import path from "node:path";
import { agreeBrief, caseBrief, keyBrief, solveBrief, trialsBrief } from "./briefs.mjs";
import { readJson, visiblePath, writeJson } from "./files.mjs";
import { holdStandard, solveSpec, trialsFile } from "./jobs.mjs";
import { differ, hideKey, withKey } from "./key.mjs";
import { withTop } from "./score.mjs";
import { hashOf, pending, resultOf, runDir, want } from "./steps.mjs";
import { agrees, LEAST_AGREED, numbered, settled, split, withTrials } from "./trials.mjs";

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

/** The trials of a case, to keep for a later run; and those of an earlier run, frozen for this one. */
export const frozenSets = (run, c) =>
  Object.fromEntries(
    ["trials", "held"].flatMap((name) => {
      const set = readJson(trialsFile(runDir(run), `${c.at}${name}`));
      return set ? [[name, set]] : [];
    }),
  );
export function thawSets(run, at, sets) {
  for (const [name, set] of Object.entries(sets ?? {})) freeze(run, `${at}${name}`, set);
}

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
 * The trials of a case; true once `tested`, its standard with them, is there. Two authors write
 * them, two others work them out again, a third settles what is in dispute. Half of the set is
 * what the rounds are chosen by; the other half is kept back to confirm the gain.
 */
function tested(run, c) {
  const { criteria } = c;
  const done = (value) => Boolean((c.tested = value));
  if (!criteria.some((k) => k.run)) return done(criteria);
  const step = (name) => `${c.at}${name}`;
  for (const author of [1, 2]) {
    want(run, step(`trials-${author}`), "trials", { criteria }, (dir, check) =>
      trialsBrief({ dir, check, criteria, author, ...briefOf(run, c) }),
    );
  }
  // Each author's trials go on as soon as they are there.
  const written = [1, 2].map((n) => resultOf(run, step(`trials-${n}`))?.trials ?? []);
  written.forEach((trials, i) => {
    if (trials.length > 0) wantSolve(run, step(`solve-${i + 1}`), c, { trials });
  });
  if (["trials-1", "trials-2", "solve-1", "solve-2"].some((s) => pending(run, step(s))))
    return false;
  const pairs = written.flatMap((trials, i) => {
    const solved = resultOf(run, step(`solve-${i + 1}`))?.solved;
    return solved ? trials.map((trial, k) => ({ trial, solved: solved[k] })) : [];
  });
  const disputes = pairs.filter((p) => !agrees(p.trial, p.solved));
  if (disputes.length > 0) wantSolve(run, step("solve-3"), c, { disputes });
  if (pending(run, step("solve-3"))) return false;
  const verdicts = resultOf(run, step("solve-3"))?.solved;
  const trials = numbered([
    ...pairs.filter((p) => agrees(p.trial, p.solved)).map((p) => p.trial),
    ...disputes.map((d, i) => verdicts && settled(d, verdicts[i])).filter(Boolean),
  ]);
  const enough = trials.length >= LEAST_AGREED;
  c.trials = { written: written.flat().length, kept: enough ? trials.length : 0 };
  if (!enough) return done(criteria);
  const [open, held] = split(trials);
  freeze(run, `${c.at}trials`, { trials: open });
  freeze(run, `${c.at}held`, { trials: held });
  c.held = held.map(({ id, criterion }) => ({ id, criterion }));
  return done(withTrials(criteria, open));
}

/**
 * What a set of judges scores by: `{ criteria, trials }`. The ones that confirm a gain get the
 * trials that nobody has chosen a round by. A task done again (`sets_at`) has the trials it had.
 */
export function measureOf(c, confirming = false) {
  const measured = c.standard.some((k) => k.trials);
  if (!measured) return { criteria: c.standard };
  const at = c.sets_at ?? c.at;
  if (!confirming) return { criteria: c.standard, trials: `${at}trials` };
  const plain = c.standard.map(({ trials, ...k }) => k);
  return { criteria: withTrials(plain, c.held), trials: `${at}held` };
}

export const textOf = (c) => `${c.task.request}\n${c.task.context ?? ""}`;
/** The key conclusions nobody but the judges may read out. */
export const secretsOf = (c) => (c.key?.conclusions ?? []).map((k) => k.value ?? "").join("\n");
/** The trials the rounds of a case are chosen by. */
export const setOf = (run, c) => trialsNamed(run, `${c.sets_at ?? c.at}trials`);
export const trialsNamed = (run, name) => readJson(trialsFile(runDir(run), name))?.trials ?? [];
