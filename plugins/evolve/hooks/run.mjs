// One evolution run: which jobs are due, what their results mean, and how it ends. The order is
// fixed here and the state is on disk after every step, so a run goes on after a crash from where
// it was. The steps:
//
//   base-1            the current version does the task
//   trials-1 / -2     meanwhile, for a result that can be run: two authors write trials; solve-1 / -2
//                     work them out again, solve-3 settles what they disagree on; the set is frozen
//   review-1 / -2     two reviewers score base-1 and name the causes; the second looks for faults
//   settle            only when they disagree: a third decides those points. Full marks are `kept`,
//                     the end, before anybody writes a lesson
//   lesson-N          the candidate, written from the causes
//   base-2, sibling   meanwhile the current version does the task again, and the check task is written
//   new-N-1, new-N-2  the candidate does the task twice, and the check task once (as the old does)
//   judge-N-1 / -2    two judges score all of that blind; `decide` has the last word
//
// Nothing is written into the Agent before that word is `improved`.
import fs from "node:fs";
import path from "node:path";
import {
  accept,
  isOwnSkill,
  lastRunOfSkill,
  readRecord,
  recover,
  releaseAgent,
  stateDir,
  takeAgent,
  untestedEdits,
  unwritable,
  versionOf,
  writeRecord,
} from "./agent-state.mjs";
import {
  judgeBrief,
  lessonBrief,
  reviewBrief,
  settleBrief,
  siblingBrief,
  solveBrief,
  trialsBrief,
  workBrief,
} from "./briefs.mjs";
import {
  hashTree,
  listFiles,
  randomId,
  readJson,
  readText,
  sha256,
  visiblePath,
  writeJson,
  writeText,
} from "./files.mjs";
import {
  copyWork,
  createJob,
  holdAnswers,
  pagesOf,
  passedResult,
  solveSpec,
  trialsFile,
  unverified,
} from "./jobs.mjs";
import { skillFile } from "./lesson.mjs";
import { evolutionOf, reportText } from "./report.mjs";
import {
  checkList,
  decide,
  figures,
  FULL,
  mean,
  pickResult,
  readCriteria,
  score,
  shownNew,
  shownOld,
  trialsPassed,
} from "./score.mjs";
import {
  addTokens,
  doneNotices,
  lastWrite,
  modelOf,
  readSession,
  refusedStarts,
  saidIn,
  startedSubagents,
  tokensOf,
  toolCalls,
  userTexts,
} from "./trace.mjs";
import { agrees, LEAST_OF_SET, numbered, settled, withTrials } from "./trials.mjs";

export const MAX_ATTEMPTS = 2;
/** How often one job is started before the run gives up on it. */
const MAX_TRIES = 2;
/** A started subagent whose Trace has been silent this long is taken for lost. */
const SILENT_MS = 30 * 60 * 1000;
/** A result that passed its check this long ago and has not changed since needs no notice of the end. */
const SETTLED_MS = 5 * 60 * 1000;

const STATE_FILE = "EVOLVE.json";
export const stateFile = (scratchpad) => path.join(scratchpad, STATE_FILE);
export const loadRun = (scratchpad) => readJson(stateFile(scratchpad)) ?? null;

export class RunError extends Error {}

/**
 * Saves the run in its own folder and, once it has begun, as the Session's current one. An offer
 * stays in its folder: several messages may wait in the queue, each with an offer of its own.
 */
export function saveRun(run) {
  writeJson(path.join(runDir(run), STATE_FILE), run);
  if (run.status !== "offered" && run.status !== "refused")
    writeJson(stateFile(run.scratchpad), run);
}

/** The run a message was offered, by its id. */
export const loadOffer = (scratchpad, id) =>
  /^[\w-]+$/.test(id ?? "")
    ? (readJson(path.join(scratchpad, "evolve", id, STATE_FILE)) ?? null)
    : null;

const runDir = (run) => path.join(run.scratchpad, "evolve", run.run);
const jobsDir = (run) => path.join(run.scratchpad, "evolve", "jobs");
const frozenDir = (run, step) => path.join(runDir(run), "frozen", step);

/** The user's language as far as the fixed texts go: Chinese, or English for everything else. */
export const languageOf = (text) =>
  /\p{Script=Han}/u.test(text) &&
  !/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)
    ? "zh"
    : "en";

// ---------------------------------------------------------------- starting

/** Prepares a run for a message sent with the mode on. Nothing starts until `begin`. */
export function offerRun({ scratchpad, session, request, follows, language, command }) {
  const now = new Date();
  const stamp = now
    .toISOString()
    .replace(/[-:]|\.\d+Z/g, "")
    .replace("T", "-");
  const run = {
    run: `${stamp}-${randomId()}`,
    status: "offered",
    session,
    scratchpad,
    agent_dir: path.dirname(path.dirname(scratchpad)),
    command,
    language: language ?? languageOf(request),
    request,
    ...(follows ? { follows } : {}),
    offered_at: now.toISOString(),
  };
  saveRun(run);
  return run;
}

/** Freezes the rubric and takes the Agent. `setup` is what the main Agent wrote. */
export function beginRun(run, setup) {
  if (run.status !== "offered") {
    throw new RunError(
      run.status === "running"
        ? "this run has begun and its standard is frozen; it cannot be changed. Run the `next` command."
        : "this run is over.",
    );
  }
  if (loadRun(run.scratchpad)?.status === "running") {
    throw new RunError(
      "a run is already in progress in this conversation, and only one at a time may. Leave it alone and do this task yourself the normal way.",
    );
  }
  if (!setup) throw new RunError("setup.json is missing or is not valid JSON.");
  const session = readSession(run.agent_dir, run.session);
  const said = userTexts(session);
  // Before a second message there is nothing the conversation could add; what a model puts here
  // all the same is its own idea of the answer, and every worker would start from it.
  const context = said.length > 1 ? String(setup.context ?? "").trim() : "";
  const { criteria, errors = [] } = readCriteria(setup.criteria, [run.request, ...said].join("\n"));
  const known = figures([...said, saidIn(session)].join("\n"));
  const guessed = [...figures(context)].filter((f) => !known.has(f));
  if (guessed.length > 0) {
    errors.push(
      `\`context\` names ${guessed.join(", ")}, which nobody has said in this conversation; leave your own view of the task out`,
    );
  }
  if (errors.length > 0)
    throw new RunError(`setup.json needs a correction:\n- ${errors.join("\n- ")}`);
  const blocked = unwritable(run.agent_dir);
  if (blocked) {
    run.status = "refused";
    run.reason = blocked;
    saveRun(run);
    throw new RunError(
      `self-evolution cannot run here: ${blocked}. Tell the user so in one sentence, before anything else (a sandbox set to "Workspace" is the usual cause), then do the task yourself the normal way.`,
    );
  }
  const holder = takeAgent(
    run.agent_dir,
    { run: run.run, session: run.session, state: stateFile(run.scratchpad) },
    lastSign(run.agent_dir),
  );
  if (holder) {
    run.status = "refused";
    run.reason = `run ${holder.run} holds the Agent`;
    saveRun(run);
    throw new RunError(
      "another conversation is evolving this Agent right now, and only one run at a time may. Tell the user so in one sentence, then do the task yourself the normal way.",
    );
  }
  // Ours now, so a write that a crash cut short is nobody's any more.
  recover(run.agent_dir);
  const meta = session.find((r) => r?.type === "session_meta");
  run.workspace = meta?.payload?.workspace || process.cwd();
  run.status = "running";
  run.phase = "baseline";
  run.started_at = new Date().toISOString();
  run.context = context;
  run.baseline_version = versionOf(run.agent_dir);
  run.untested_edits = untestedEdits(run.agent_dir);
  run.rubric = { criteria, hash: sha256(JSON.stringify(criteria)) };
  run.jobs = [];
  run.attempts = [];
  saveRun(run);
}

/** When the run that holds an Agent last showed a sign of life; 0 when it is over. */
const lastSign = (agentDir) => (holder) => {
  const state = holder.state ? readJson(holder.state) : null;
  if (!state || state.run !== holder.run || state.status !== "running") return 0;
  const sessions = [state.session, ...state.jobs.map((j) => j.session)].filter(Boolean);
  return Math.max(
    Date.parse(state.updated_at ?? state.started_at) || 0,
    ...sessions.map((id) => lastWrite(agentDir, id)),
  );
};

// ---------------------------------------------------------------- following the subagents

const activeJob = (run, step) => run.jobs.findLast((j) => j.step === step);
const doneJob = (run, step) => {
  const job = activeJob(run, step);
  return job?.state === "done" ? job : null;
};

/** What the main Session's Trace says about the jobs: which subagent got which, which ended. */
export function observe(run, records) {
  const started = startedSubagents(records);
  const refused = refusedStarts(records);
  const notices = doneNotices(records);
  for (const job of run.jobs) {
    if (job.state === "issued") {
      const found = started.findLast((s) => s.prompt.includes(job.id));
      if (found)
        Object.assign(job, {
          state: "started",
          session: found.session,
          subagent: found.id,
          ended: found.ended,
        });
      else job.refused = refused.find((r) => r.prompt.includes(job.id))?.why;
    }
    if (job.subagent && !job.ended) {
      const notice = notices.findLast((n) => n.id === job.subagent);
      if (notice) job.ended = true;
      if (notice?.status === "stopped" && job.state === "started") job.stopped = true;
    }
  }
}

/** The run's subagents whose end has not been reported yet, those it no longer waits for included. */
export const atWork = (run) => (run.jobs ?? []).filter((j) => j.subagent && !j.ended);

/**
 * What the next step waits for, as the harness's `hold_notices` answer: the notice of a finished
 * subagent opens a turn, and there should be one only when it has a step to take. So the notices
 * are kept back until the ones named in `until` are all there. Keeping them back is also what has
 * the harness put them to the stop hook and not to the main Agent.
 */
export function holdOf(run) {
  const all = atWork(run);
  if (all.length === 0) return {};
  const awaited = all.filter((j) => run.status === "running" && j.state === "started");
  const open = awaited.length > 0 ? awaited : all;
  // The steps that let others start while longer ones still work; without one of these the next
  // thing to do needs them all.
  const first = [/^trials-/, /^(lesson-\d|sibling)$/, /^solve-sibling$/]
    .map((steps) => open.filter((j) => steps.test(j.step)))
    .find((jobs) => jobs.length > 0);
  const ids = (jobs) => jobs.map((j) => j.subagent);
  return { hold_notices: ids(all), until: ids(first ?? open) };
}

/**
 * Whether a subagent opened what it was told to leave alone: another job's folder, the run's
 * state, or the exams kept beside the snapshots. Read off its Trace, so asking is not needed.
 */
function trespassed(run, job) {
  if (!job.session) return false;
  const ids = new Set(run.jobs.map((j) => j.id));
  return toolCalls(readSession(run.agent_dir, job.session)).some(({ args }) => {
    const text = args.replace(/\\+/g, "/");
    if (/evolve\/jobs\/+\w+\/+\.\.|\.\.\/+(\*|[0-9a-f]{8}\b)/.test(text)) return true;
    // The run's own folder holds the trials, too.
    if (/EVOLVE\.json|snapshots\/evolve-/.test(text) || text.includes(`evolve/${run.run}`))
      return true;
    // A bare listing of the jobs shows names only; a search through them reads what is inside.
    const deep = /\b(find|grep|rg|tar|cp|cat|xargs)\b|\s-\w*[rR]/.test(text);
    return [...text.matchAll(/evolve\/jobs(?:\/+([\w*?.[\]-]*)|(?=["'\s;]))/g)].some(
      // A mistyped id is no job's folder, and nothing can be read there.
      ([, id]) => (id ? /\W/.test(id) || (id !== job.id && ids.has(id)) : deep),
    );
  });
}

/** Takes over what passed its check, and sorts out what ended without a result. */
function collect(run) {
  for (const job of run.jobs) {
    if (job.state !== "started" && job.state !== "issued") continue;
    const passed = passedResult(job.dir, job.ended);
    // Until it ends, a subagent may have passed its check with a draft, to see what is asked for.
    const final = job.ended || Date.now() - Date.parse(passed?.at) > SETTLED_MS;
    if (passed && !final) continue;
    if (passed && job.state === "started") {
      if (trespassed(run, job)) {
        Object.assign(job, { state: "void", why: "opened a folder that was closed to it" });
        continue;
      }
      job.state = "done";
      job.done_at = passed.at;
      if (job.kind === "work") {
        copyWork(job.dir, frozenDir(run, job.step));
        job.hash = hashTree(frozenDir(run, job.step));
      } else {
        const { result } = passed;
        if (job.kind === "review" || job.kind === "judge") {
          const calls = toolCalls(readSession(run.agent_dir, job.session));
          result.open = unverified(job.dir, calls);
        }
        writeJson(path.join(runDir(run), "results", `${job.step}.json`), result);
      }
      continue;
    }
    const silent =
      job.state === "started" &&
      Date.now() - (lastWrite(run.agent_dir, job.session) || Date.parse(job.issued_at)) > SILENT_MS;
    if (job.state === "started" && (job.ended || silent)) {
      Object.assign(job, {
        state: "void",
        why: job.ended ? "ended without a result" : "went silent",
      });
    }
  }
}

const resultOf = (run, step) => readJson(path.join(runDir(run), "results", `${step}.json`));

/** The frozen answer of a step; a run whose frozen work changed cannot be trusted any more. */
function frozenWork(run, step) {
  const dir = frozenDir(run, step);
  if (hashTree(dir) !== doneJob(run, step)?.hash)
    throw new RunError(`the frozen work of ${step} was changed`);
  return dir;
}

// ---------------------------------------------------------------- the jobs

/** Makes sure a step has a job that is done or on its way; false once it is given up. */
function want(run, step, kind, spec, write) {
  const tries = run.jobs.filter((j) => j.step === step);
  const last = tries.at(-1);
  if (last && last.state !== "void") return true;
  if (tries.length >= MAX_TRIES) return false;
  const id = randomId();
  const dir = createJob(jobsDir(run), id, { kind, run: run.run, ...spec }, write);
  run.jobs.push({ id, step, kind, dir, state: "issued", issued_at: new Date().toISOString() });
  return true;
}

const taskOf = (run) => ({ request: run.request, context: run.context });

function need(run, step, ...rest) {
  if (!want(run, step, ...rest)) {
    const why = run.jobs.findLast((j) => j.step === step)?.why;
    throw new RunError(`the step "${step}" failed ${MAX_TRIES} times (${why})`);
  }
}

function wantWork(run, step, task, lesson) {
  need(run, step, "work", {}, (dir, check, real) => {
    if (lesson?.kind === "skill") {
      writeText(path.join(real, "skill", "SKILL.md"), candidateFile(run, lesson));
    } else if (lesson) writeText(path.join(real, "instruction.md"), `${lesson.text}\n`);
    return workBrief({
      dir,
      check,
      workspace: visiblePath(run.workspace),
      task,
      lesson,
      lang: run.language,
    });
  });
}

const skillPath = (run, name) => path.join(stateDir(run.agent_dir), "skills", name, "SKILL.md");
const candidateFile = (run, lesson) => skillFile(lesson, readText(skillPath(run, lesson.name)));

const LETTERS = "ABCDEFGH";

function shuffled(items) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const k = parseInt(randomId(), 16) % (i + 1);
    [list[i], list[k]] = [list[k], list[i]];
  }
  return list;
}

/** Two judges for one set of answers: the second gets the first one's order turned round. */
function wantJudges(run, prefix, steps, { task, criteria, key, trials, lesson }) {
  const order = (run.orders ??= {});
  order[prefix] ??= shuffled(steps);
  for (const judge of [1, 2]) {
    const placed = judge === 1 ? order[prefix] : [...order[prefix]].reverse();
    const labels = placed.map((_, i) => LETTERS[i]);
    (run.labels ??= {})[`${prefix}-${judge}`] = Object.fromEntries(
      labels.map((l, i) => [l, placed[i]]),
    );
    need(run, `${prefix}-${judge}`, "judge", { criteria, labels, trials }, (dir, check, real) => {
      const copy = (from) => (to) => copyWork(frozenWork(run, from), to, neutral(run, lesson));
      holdAnswers(real, Object.fromEntries(labels.map((label, i) => [label, copy(placed[i])])));
      return judgeBrief({
        dir,
        check,
        workspace: visiblePath(run.workspace),
        task,
        criteria,
        labels,
        key,
        pages: key
          ? []
          : [...new Set([1, 2].flatMap((n) => pagesOf(doneJob(run, `review-${n}`).dir)))],
        lang: run.language,
      });
    });
  }
}

/** Removes from an answer what would tell a judge which version wrote it. */
const neutral = (run, lesson) => (text) => {
  let clean = text.replace(new RegExp(`${escape(visiblePath(jobsDir(run)))}/\\w+/?`, "g"), "");
  if (lesson?.kind === "skill") clean = clean.replaceAll(lesson.name, "…");
  return clean;
};
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const judged = (run, prefix) => [1, 2].every((j) => doneJob(run, `${prefix}-${j}`));

/** Every step's score in a judged set, one entry per judge. */
function scoresOf(run, prefix, criteria) {
  const sheets = [1, 2].map((judge) => {
    const { verdicts, open } = resultOf(run, `${prefix}-${judge}`);
    const labels = Object.entries(run.labels[`${prefix}-${judge}`]);
    return { open, of: Object.fromEntries(labels.map(([label, step]) => [step, verdicts[label]])) };
  });
  // The trials ran once for each judge. One counts only if it passed both times, so both sheets
  // hold the same number, and that is the number the report shows.
  const passed = (step) =>
    Object.fromEntries(
      criteria
        .flatMap((c) => c.trials ?? [])
        .map((id) => [id, sheets.every((sheet) => sheet.of[step][id] === true)]),
    );
  return sheets.map(({ open, of }) =>
    Object.fromEntries(
      Object.keys(of).map((step) => [
        step,
        score(criteria, { ...of[step], ...passed(step) }, open),
      ]),
    ),
  );
}

/** Whether a step still has a job on its way. */
const pending = (run, step) => ["issued", "started"].includes(activeJob(run, step)?.state);

const siblingOf = (run) => {
  const { task, criteria } = resultOf(run, "sibling");
  return { task: { request: task }, criteria };
};

function wantSolve(run, step, { task, criteria }, work) {
  const spec = solveSpec(work);
  return want(run, step, "solve", spec, (dir, check, real) => {
    writeJson(path.join(real, "solved.json"), spec.sheet);
    const dispute = Boolean(work.disputes);
    return solveBrief({ dir, check, task, criteria, lang: run.language, dispute });
  });
}

/** Freezes the trials of a set and returns them, or null when too few were agreed on. */
function freeze(run, name, agreed, least) {
  const trials = numbered(agreed);
  if (trials.length < least) return null;
  writeJson(trialsFile(runDir(run), name), { trials });
  (run.trial_hashes ??= {})[name] = hashOf(trialsFile(runDir(run), name));
  return trials;
}

/**
 * The trials of the user's task, settled and frozen before anybody has looked at a result; true
 * once `run.standard`, the rubric with its trials, is there. Where the result cannot be run, or
 * the authors agree on too little, the standard is the rubric and the reviewers judge.
 */
function freezeTrials(run) {
  if (run.standard) return true;
  const { criteria } = run.rubric;
  const task = taskOf(run);
  const done = (standard) => Boolean((run.standard = standard));
  if (!criteria.some((c) => c.run)) return done(criteria);
  const authors = [1, 2];
  for (const author of authors) {
    want(run, `trials-${author}`, "trials", { criteria }, (dir, check) => {
      const workspace = visiblePath(run.workspace);
      return trialsBrief({ dir, check, workspace, task, criteria, lang: run.language, author });
    });
  }
  if (authors.some((n) => pending(run, `trials-${n}`))) return false;
  const written = authors.map((n) => resultOf(run, `trials-${n}`)?.trials ?? []);
  authors.forEach((n, i) => {
    if (written[i].length > 0)
      wantSolve(run, `solve-${n}`, { task, criteria }, { trials: written[i] });
  });
  if (authors.some((n) => pending(run, `solve-${n}`))) return false;
  const pairs = authors.flatMap((n, i) => {
    const solved = resultOf(run, `solve-${n}`)?.solved;
    return solved ? written[i].map((trial, k) => ({ trial, solved: solved[k] })) : [];
  });
  const disputes = pairs.filter((p) => !agrees(p.trial, p.solved));
  if (disputes.length > 0) wantSolve(run, "solve-3", { task, criteria }, { disputes });
  if (pending(run, "solve-3")) return false;
  const verdicts = resultOf(run, "solve-3")?.solved;
  const agreed = [
    ...pairs.filter((p) => agrees(p.trial, p.solved)).map((p) => p.trial),
    ...disputes.map((d, i) => verdicts && settled(d, verdicts[i])).filter(Boolean),
  ];
  const trials = freeze(run, "main", agreed, LEAST_OF_SET.main);
  run.trials = {
    written: written.flat().length,
    kept: trials?.length ?? 0,
    ...(trials ? { name: "main" } : {}),
  };
  return done(trials ? withTrials(criteria, trials) : criteria);
}

/** Whether a reviewer's sheet lets a check or a trial stand. */
const holds = (r, id) => r.verdicts[id] === true && !r.open.includes(id);

/**
 * Scores the first answer; true once `run.review` is there. Two reviewers work side by side, and
 * what they do not agree on is settled before anything is learned from it: a lesson for an answer
 * that was right costs more than everything up to here.
 */
function review(run) {
  const criteria = run.standard;
  const task = taskOf(run);
  const common = {
    criteria,
    trials: run.trials?.name,
    task_text: `${task.request}\n${task.context}`,
  };
  const base = { work: (to) => copyWork(frozenWork(run, "base-1"), to) };
  const brief = { workspace: visiblePath(run.workspace), task, criteria, lang: run.language };
  for (const n of [1, 2]) {
    need(run, `review-${n}`, "review", common, (dir, check, real) => {
      holdAnswers(real, base);
      return reviewBrief({ dir, check, ...brief, faults: n === 2 });
    });
  }
  if (![1, 2].every((n) => doneJob(run, `review-${n}`))) return false;
  const [a, b] = [1, 2].map((n) => resultOf(run, `review-${n}`));
  const ids = Object.keys(a.verdicts);
  const read = new Set(Object.keys(a.why));
  // A value that came out right only once is no matter of opinion: it does not hold.
  const disputed = ids.filter((id) => read.has(id) && holds(a, id) !== holds(b, id));
  const verdicts = Object.fromEntries(ids.map((id) => [id, holds(a, id) && holds(b, id)]));
  let open = a.open.filter((id) => b.open.includes(id));
  let causes = [...new Set([...b.causes, ...a.causes])];
  if (disputed.length > 0) {
    const lost = ids.some((id) => !verdicts[id] && !disputed.includes(id));
    need(run, "settle", "review", { ...common, only: disputed, lost }, (dir, check, real) => {
      holdAnswers(real, base);
      return settleBrief({
        dir,
        check,
        ...brief,
        causes,
        disputed: disputed.map((id) => ({
          id,
          text: a.asked[id],
          trial: /^t/.test(id),
          reasons: shuffled([a, b]).map((r) => ({ holds: holds(r, id), why: r.why[id] })),
        })),
      });
    });
    if (!doneJob(run, "settle")) return false;
    const last = resultOf(run, "settle");
    for (const id of disputed) verdicts[id] = holds(last, id);
    open = [...open, ...last.open];
    causes = last.causes;
  }
  run.review = { score: score(criteria, verdicts, open), causes, verdicts };
  run.unverified = namesOf(criteria, [open]);
  return true;
}

/**
 * The check task of an attempt: the exam kept from the run that last wrote this Skill, else the
 * sibling written for this run, else null (the task has no second of its kind).
 */
function examFor(run, lesson) {
  const kept = lesson.kind === "skill" ? lastRunOfSkill(run.agent_dir, lesson.name) : null;
  const sibling = resultOf(run, "sibling");
  const exam = kept?.exam?.sibling
    ? { id: kept.run, ...kept.exam.sibling }
    : sibling?.task && { id: "sibling", ...sibling, trials: solvedOf(run, sibling) };
  if (!exam) return null;
  const trials = exam.trials && freeze(run, exam.id, exam.trials, LEAST_OF_SET.sibling);
  return { ...exam, trials, criteria: trials ? withTrials(exam.criteria, trials) : exam.criteria };
}

/** The check task's trials that a second person arrived at as well. */
function solvedOf(run, { trials }) {
  const solved = resultOf(run, "solve-sibling")?.solved;
  return solved && trials.filter((t, i) => agrees(t, solved[i]));
}

// ---------------------------------------------------------------- the order of things

/** Moves the run as far as the finished jobs allow and issues what is due next. */
export function advance(run) {
  if (run.status !== "running") return;
  run.updated_at = new Date().toISOString();
  if (sha256(JSON.stringify(run.rubric.criteria)) !== run.rubric.hash) {
    return fail(run, "the scoring standard was changed after it was frozen");
  }
  for (const [name, hash] of Object.entries(run.trial_hashes ?? {})) {
    if (hashOf(trialsFile(runDir(run), name)) !== hash)
      return fail(run, "the trials were changed after they were frozen");
  }
  if (run.jobs.some((j) => j.stopped)) return stopRun(run, "the user stopped one of its subagents");
  const refused = run.jobs.find((j) => j.state === "issued" && j.refused);
  if (refused) return fail(run, `a subagent could not be started (${refused.refused})`);
  try {
    collect(run);
    step(run);
  } catch (err) {
    // Whatever went wrong, the Agent is as it was: `accept` puts back what it could not finish.
    fail(run, err.message);
  }
  saveRun(run);
}

function step(run) {
  const task = taskOf(run);
  const lang = run.language;

  wantWork(run, "base-1", task);
  const frozen = freezeTrials(run);
  if (!doneJob(run, "base-1") || !frozen) return;

  run.phase = "review";
  if (!review(run)) return;
  const criteria = run.standard;
  if (run.review.score.total === FULL) {
    run.tries = { "base-1": { attempt: 0, total: FULL } };
    return finish(run, "kept");
  }

  wantWork(run, "base-2", task);
  // It is run like the first task only if that one turned out to have trials worth running.
  const run_criteria = criteria.some((c) => c.trials);
  const siblingComing = want(run, "sibling", "sibling", { run_criteria }, (dir, check) =>
    siblingBrief({ dir, check, task, criteria, lang }),
  );
  // The check task's trials have one author; what somebody else does not arrive at is dropped.
  const siblings = resultOf(run, "sibling")?.trials;
  if (siblings) wantSolve(run, "solve-sibling", siblingOf(run), { trials: siblings });
  for (let n = 1; n <= MAX_ATTEMPTS; n += 1) {
    run.phase = "optimize";
    wantLesson(run, n);
    if (!doneJob(run, `lesson-${n}`)) return;
    const lesson = resultOf(run, `lesson-${n}`);
    // Two reviewers often name the same cause in different words; the author said each once.
    if (lesson.causes) run.review.causes = lesson.causes;
    const attempt = (run.attempts[n - 1] ??= {
      kind: lesson.kind,
      ...(lesson.name ? { name: lesson.name } : {}),
      summary: lesson.summary,
      base: lesson.kind === "skill" ? hashOf(skillPath(run, lesson.name)) : null,
    });

    run.phase = "verify";
    const tries = [`new-${n}-1`, `new-${n}-2`];
    for (const t of tries) wantWork(run, t, task, lesson);
    if (siblingComing && !doneJob(run, "sibling")) return;
    if (siblings && pending(run, "solve-sibling")) return;
    attempt.exam ??= examFor(run, lesson);
    const { exam } = attempt;
    const oldCheck = exam && `check-old-${exam.id}`;
    const newCheck = exam && `check-new-${n}`;
    if (exam) {
      wantWork(run, oldCheck, { request: exam.task });
      wantWork(run, newCheck, { request: exam.task }, lesson);
      attempt.check = {
        name: exam.title,
        ...(exam.id === "sibling" ? {} : { kept_from: exam.id }),
      };
    }
    // The version rejected before stands in the same line-up, so every point of the chart
    // comes from the same two judges.
    const earlier = run.attempts.slice(0, n - 1).map((a) => a.shown);
    const line = ["base-1", "base-2", ...earlier, ...tries];
    const ready = (steps) => steps.every((s) => doneJob(run, s));
    // Either set is judged as soon as it is complete, without waiting for the other.
    if (ready(line))
      wantJudges(run, `judge-${n}`, line, { task, criteria, trials: run.trials?.name, lesson });
    if (exam && ready([oldCheck, newCheck])) {
      wantJudges(run, `judge-check-${n}`, [oldCheck, newCheck], {
        task: { request: exam.task },
        criteria: exam.criteria,
        key: exam.answer_key,
        trials: exam.trials && exam.id,
        lesson,
      });
    }
    if (!judged(run, `judge-${n}`) || (exam && !judged(run, `judge-check-${n}`))) return;

    if (judgeAttempt(run, n, { tries, earlier, exam, oldCheck, newCheck })) {
      return adopt(run, n, lesson, exam);
    }
    // Both judges gave a try of the old version full marks: no lesson can score higher than that.
    const { judges } = run.attempts[n - 1];
    if (["base-1", "base-2"].some((t) => judges.every((sheet) => sheet[t].total === FULL))) break;
  }
  finish(run, "rolled_back");
}

/** The criteria with a check that is open in every one of `sheets`, by name. */
const namesOf = (criteria, sheets) => {
  const open = checkList(criteria).filter(({ id }) => sheets.every((ids) => ids.includes(id)));
  return [...new Set(open.map((c) => criteria[c.criterion].name))];
};

const hashOf = (file) => {
  const text = readText(file);
  return text === null ? null : sha256(text);
};

function wantLesson(run, n) {
  const criteria = run.standard;
  const skills = path.join(stateDir(run.agent_dir), "skills");
  const names = fs.existsSync(skills) ? fs.readdirSync(skills) : [];
  const own = names.filter(
    (name) => isOwnSkill(run.agent_dir, name) && readText(skillPath(run, name)),
  );
  const merge = n === 1 && run.review.causes.length > 1;
  const spec = {
    task_text: `${run.request}\n${run.context}`,
    checks: criteria.flatMap((c) => c.checks),
    taken: names.filter((name) => !own.includes(name)),
    ...(merge ? { causes: run.review.causes.length } : {}),
  };
  need(run, `lesson-${n}`, "lesson", spec, (dir, check, real) => {
    copyWork(frozenWork(run, "base-1"), path.join(real, "work"));
    const { score: got, verdicts, causes } = run.review;
    writeJson(path.join(real, "review.json"), {
      lost: criteria
        .map((c, i) => ({ criterion: c.name, points: `${got.points[i]} of ${c.points}`, i }))
        .filter(({ i }) => got.points[i] < criteria[i].points)
        .map(({ i, ...row }) => {
          const failed = checkList(criteria).filter((k) => k.criterion === i && !verdicts[k.id]);
          return { ...row, ...(failed.length > 0 ? { failed: failed.map((k) => k.text) } : {}) };
        }),
      causes,
    });
    for (const name of own) {
      writeText(path.join(real, "own", name, "SKILL.md"), readText(skillPath(run, name)));
    }
    const last = run.attempts[n - 2];
    if (last) {
      writeText(path.join(real, "tried", "lesson.md"), resultOf(run, `lesson-${n - 1}`).text);
      copyWork(frozenWork(run, last.shown), path.join(real, "tried", "work"));
    }
    return lessonBrief({
      dir,
      check,
      task: taskOf(run),
      criteria,
      lang: run.language,
      own: own.map((name) => ({
        name,
        description: descriptionOf(readText(skillPath(run, name))),
      })),
      history: last ? historyOf(run, last, dir) : null,
      merge,
    });
  });
}

const descriptionOf = (text) => /^description:\s*(.*)$/m.exec(text)?.[1] ?? "";

/** What the next author may know of a failed attempt: where it still lost points, nothing of the check task. */
function historyOf(run, attempt, dir) {
  const criteria = run.standard;
  const parts = [`${dir}/tried/work holds an answer written with it.`];
  const lost = criteria.filter((c, i) => attempt.new.points[i] < c.points).map((c) => c.name);
  if (lost.length > 0) parts.push(`Blind judges still took points off for: ${lost.join("; ")}.`);
  if (attempt.failed.includes("worse_on_check")) {
    parts.push("It made another task of this kind worse: it was too narrow, wrong, or in the way.");
  }
  return parts.join(" ");
}

/** Reads the judges' sheets into the attempt; true when the candidate is really better. */
function judgeAttempt(run, n, { tries, earlier, exam, oldCheck, newCheck }) {
  const criteria = run.standard;
  const attempt = run.attempts[n - 1];
  const sheets = scoresOf(run, `judge-${n}`, criteria);
  const of = (sheet, steps) => steps.map((s) => ({ ...sheet[s], step: s }));
  const olds = ["base-1", "base-2"];
  const checks = exam
    ? scoresOf(run, `judge-check-${n}`, exam.criteria).map((s) => ({
        old: s[oldCheck],
        new: s[newCheck],
      }))
    : null;
  const { improved, failed, lost } = decide(
    criteria,
    sheets.map((s) => ({ old: of(s, olds), new: of(s, tries) })),
    checks,
  );
  const means = Object.fromEntries(
    [...olds, ...earlier, ...tries].map((s) => [
      s,
      { ...mean(sheets.map((sheet) => sheet[s])), step: s },
    ]),
  );
  const old = shownOld(olds.map((s) => means[s]));
  const fresh = shownNew(tries.map((s) => means[s]));
  run.unverified = namesOf(
    criteria,
    [1, 2].map((judge) => resultOf(run, `judge-${n}-${judge}`).open),
  );
  Object.assign(attempt, {
    improved,
    failed,
    lost,
    old,
    new: fresh,
    shown: fresh.step,
    judges: sheets,
  });
  attempt.check = exam
    ? {
        ...attempt.check,
        kind: "sibling",
        from: mean(checks.map((c) => c.old)).total,
        to: mean(checks.map((c) => c.new)).total,
        judges: checks.map((c) => ({ from: c.old.total, to: c.new.total })),
      }
    : {
        kind: "retest",
        from: means[olds.find((s) => s !== old.step)].total,
        to: means[tries.find((s) => s !== fresh.step)].total,
      };
  run.points = [old, ...earlier.map((s) => means[s]), fresh].map(({ points, total }) => ({
    points,
    total,
  }));
  // What every try is worth, as the last judges to see it found.
  const measuredOnes = criteria.flatMap((c, i) => (c.trials ? [{ c, i }] : []));
  run.tries ??= {};
  for (const [step, { points, total }] of Object.entries(means)) {
    const passed = measuredOnes.reduce((sum, { c, i }) => sum + trialsPassed(c, points[i]), 0);
    run.tries[step] = {
      attempt: Number(/^new-(\d)/.exec(step)?.[1] ?? 0),
      total,
      ...(measuredOnes.length > 0 ? { passed } : {}),
    };
  }
  return improved;
}

// ---------------------------------------------------------------- endings

function adopt(run, n, lesson, exam) {
  const attempt = run.attempts[n - 1];
  run.adopted = {
    n,
    lesson: {
      kind: lesson.kind,
      ...(lesson.name ? { name: lesson.name } : {}),
      summary: lesson.summary,
    },
  };
  finish(run, "improved", (record) =>
    accept(run.agent_dir, {
      run: run.run,
      version: run.baseline_version,
      lesson:
        lesson.kind === "skill"
          ? {
              kind: "skill",
              name: lesson.name,
              text: candidateFile(run, lesson),
              base: attempt.base,
            }
          : { kind: "agents_md", text: lesson.text },
      record: {
        ...record,
        exam: {
          task: taskOf(run),
          rubric: run.rubric.criteria,
          ...(exam
            ? {
                sibling: {
                  title: exam.title,
                  task: exam.task,
                  answer_key: exam.answer_key,
                  criteria: exam.criteria,
                  ...(exam.trials ? { trials: exam.trials } : {}),
                },
              }
            : {}),
        },
      },
    }),
  );
}

/** Ends a run with an outcome: the record beside the snapshots, the files for the user, the Agent given back. */
function finish(run, outcome, write) {
  for (const step of Object.keys(run.tries)) frozenWork(run, step);
  run.outcome = outcome;
  run.agent = { from: run.baseline_version, to: run.baseline_version };
  const record = () => ({
    run: run.run,
    session: run.session,
    outcome: run.outcome,
    agent: run.agent,
    ...(run.adopted ? { lesson: run.adopted.lesson } : {}),
    started_at: run.started_at,
    ...usage(run),
  });
  if (write) {
    // After a crash between the Agent's files and this state the record already says it is in.
    const there = readRecord(run.agent_dir, run.run);
    const written =
      there?.state === "applied" ? { ...there.agent, snapshot: there.snapshot } : write(record());
    if (written.conflict) {
      run.outcome = "rolled_back";
      run.conflict = written.conflict;
      delete run.adopted;
    } else {
      run.agent = { from: written.from, to: written.to };
      run.snapshot = written.snapshot;
    }
  }
  run.best = pickResult(run.tries, run.adopted?.n);
  run.delivered = deliver(run);
  run.status = "done";
  run.phase = "done";
  run.finished_at = new Date().toISOString();
  Object.assign(run, usage(run));
  // What a reader outside the Session finds: how the run went, in figures and as it was reported.
  writeRecord(run.agent_dir, {
    ...(run.outcome === "improved"
      ? readRecord(run.agent_dir, run.run)
      : { ...record(), state: "closed" }),
    ...usage(run),
    finished_at: run.finished_at,
    language: run.language,
    request: run.request,
    evolution: evolutionOf(run),
    report: reportText(run),
  });
  releaseAgent(run.agent_dir, run.run);
}

/** Copies the chosen answer's files into the Workspace; a file the user changed meanwhile is left alone. */
function deliver(run) {
  const from = path.join(frozenWork(run, run.best), "files");
  const written = [];
  const left = [];
  for (const rel of listFiles(from)) {
    const target = path.join(run.workspace, rel);
    const content = fs.readFileSync(path.join(from, rel));
    try {
      const stat = fs.existsSync(target) ? fs.statSync(target) : null;
      if (stat && fs.readFileSync(target).equals(content)) continue;
      if (stat && stat.mtimeMs > Date.parse(run.started_at)) {
        left.push(rel);
        continue;
      }
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content);
      written.push(rel);
    } catch {
      left.push(rel);
    }
  }
  return { answer: path.join(frozenDir(run, run.best), "answer.md"), files: written, left };
}

/** Real time and Tokens of a run so far: its subagents, and the main Session's share since it began. */
export function usage(run) {
  const since = run.started_at;
  const main = readSession(run.agent_dir, run.session);
  let workers = tokensOf([]);
  for (const job of run.jobs.filter((j) => j.session)) {
    workers = addTokens(workers, tokensOf(readSession(run.agent_dir, job.session)));
  }
  const model = modelOf(main);
  return {
    duration_s: Math.round(
      (Date.parse(run.finished_at ?? new Date().toISOString()) - Date.parse(since)) / 1000,
    ),
    subagents: run.jobs.filter((j) => j.session).length,
    tokens: { subagents: workers, main: tokensOf(main, since) },
    ...(model ? { model } : {}),
  };
}

function close(run, status, reason) {
  run.status = status;
  run.reason = reason;
  run.finished_at = new Date().toISOString();
  releaseAgent(run.agent_dir, run.run);
  saveRun(run);
}

/** Ends a run that cannot go on. The Agent was never touched. */
const fail = (run, reason) => close(run, "failed", reason);

/** Ends a run the user stopped. The Agent was never touched. */
export const stopRun = (run, reason) => close(run, "stopped", reason);
