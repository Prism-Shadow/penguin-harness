// One run, as a state on disk: which jobs are due, what came back, and what the script decides from
// it. Everything follows from the state, so it can be looked at any number of times.
//
// A run is a list of passes. The first is the user's own task. When a program is good already, one
// more pass follows on a harder task. Each pass is the same:
//   while the first version is made: open exam, sealed exam, two others who do the task themselves
//   first version -> settle -> work -> grade -> tries with and without -> judge
// Refused by the exam, the worker has one more go, against a new exam. Undecided after the tries, a
// second task decides.
import fs from "node:fs";
import path from "node:path";
import {
  accept,
  holdsAgent,
  recover,
  releaseAgent,
  skillHash,
  takeAgent,
  unwritable,
  versionOf,
} from "./agent-state.mjs";
import {
  compare,
  hasProgram,
  isProgram,
  proofOf,
  readChecks,
  readInputs,
  readMarks,
  seal,
  tally,
  unseal,
  withKey,
} from "./exam.mjs";
import { parseLoose, randomId, readJson, readText, writeJson, writeText } from "./files.mjs";
import { layJob } from "./briefs.mjs";
import { withoutPrivate } from "./private.mjs";
import { lastSaid, lastWrite, newTokens, readSession, toolCalls } from "./trace.mjs";
import { copyFiles, deliver, filesOf, keepVersion, keepWorkspace, sameVersion } from "./work.mjs";

/** First guesses; every run records what it used, step by step, so that they can be set from data. */
const LIMIT = { minutes: 45, tokens: 3_000_000 };
const LIMIT_HARDER = { minutes: 65, tokens: 4_000_000 };
/** What the worker may use of it in his first and his second go, and what else has to fit in. */
const WORK_MINUTES = [12, 8];
const ROUND_MINUTES = 10;
const PROOF_MINUTES = 9;
/** So long the two others are waited for once the first version is there, and so long they have at least. */
const OTHERS_MS = 2 * 60_000;
const OTHERS_LEAST_MS = 6 * 60_000;
/** A first version with this share of the open checks right is good already. */
const GOOD = 0.9;
const TRIES = 4;
const SILENT_MS = 10 * 60_000;

export class RunError extends Error {}

const stateFile = (scratchpad) => path.join(scratchpad, "EVOLVE.json");
export const loadRun = (scratchpad) => readJson(stateFile(scratchpad)) || null;
export function saveRun(run) {
  run.updated_at = new Date().toISOString();
  writeJson(stateFile(run.scratchpad), run);
}
const runDir = (run) => path.join(run.scratchpad, "evolve", run.run);
export const jobDir = (run, job) => path.join(runDir(run), "jobs", job.id);
export const passOf = (run) => run.passes.at(-1);
/** The folders and files of a pass; those of a second go or a second task end with "-2". */
export function placesOf(run, p) {
  const dir = path.join(runDir(run), `pass-${run.passes.indexOf(p) + 1}`);
  const at = (name, n = 1) => path.join(dir, `${name}${n > 1 ? `-${n}` : ""}`);
  return {
    dir,
    origin: at("origin"),
    first: at("first"),
    other: (n) => path.join(dir, `other-${n}`),
    open: at("open.json"),
    final: at("final", p.round),
    lesson: at("lesson", p.round),
    sealed: at("sealed", p.round),
    refused: at("final"),
    refusedLesson: at("lesson"),
    sibling: (n) => at("sibling", n),
    siblingChecks: (n) => at("sibling-checks", n),
    try: (n) => path.join(dir, `try-${n}`),
  };
}
/** Which of its kind a step is: `grade` the first, `grade-2` the second. */
export const numberOf = (step) => Number(/-(\d+)$/.exec(step)?.[1] ?? 1);
/** On which of the two tasks a try is, and whether it has the lesson. */
export const tryOf = (n) => ({
  task: Math.ceil(n / (2 * TRIES)),
  having: (n - 1) % (2 * TRIES) >= TRIES,
});

// ---------------------------------------------------------------- beginning and ending

const lastSign = (agentDir) => (holder) => {
  const state = holder.state ? readJson(holder.state) : null;
  if (state?.run !== holder.run || state.status !== "running") return 0;
  const sessions = [state.session, ...state.jobs.map((j) => j.session)].filter(Boolean);
  return Math.max(Date.parse(state.updated_at), ...sessions.map((id) => lastWrite(agentDir, id)));
};

/** Begins the run a message was offered; the main Agent then does the task as it always does. */
export function begin(scratchpad) {
  const offer = readJson(path.join(scratchpad, "evolve", "offer.json"));
  if (!offer) throw new RunError("no run was offered for this message; do the task as usual");
  if (loadRun(scratchpad)?.status === "running")
    throw new RunError("a run is under way in this conversation; do the task as usual");
  const agentDir = path.dirname(path.dirname(scratchpad));
  const blocked = unwritable(agentDir);
  if (blocked)
    throw new RunError(`${blocked}. Tell the user in one sentence, then do the task as usual`);
  // Read here and not when the run was offered: before its first answer a conversation has no Trace.
  const meta = readSession(agentDir, offer.session).find((r) => r.type === "session_meta");
  const workspace = meta?.payload?.workspace;
  if (!workspace) throw new RunError("this conversation has no Workspace; do the task as usual");
  const stamp = offer.at.replace(/[-:]|\.\d+Z/g, "").replace("T", "-");
  const run = {
    run: `${stamp}-${randomId()}`,
    status: "running",
    ...offer,
    workspace,
    scratchpad,
    agent_dir: agentDir,
    started_at: new Date().toISOString(),
    baseline_version: versionOf(agentDir),
    limit: LIMIT,
    passes: [{ kind: "own" }],
    jobs: [],
    tell: [],
  };
  const holder = { run: run.run, session: run.session, state: stateFile(scratchpad) };
  if (takeAgent(agentDir, holder, lastSign(agentDir)))
    throw new RunError(
      "another conversation is evolving this Agent. Tell the user in one sentence, then do the task as usual",
    );
  recover(agentDir);
  if (!keepWorkspace(run.workspace, placesOf(run, passOf(run)).origin)) {
    releaseAgent(agentDir, run.run);
    throw new RunError(
      "the Workspace is too large to try versions beside it. Tell the user in one sentence, then do the task as usual",
    );
  }
  const context = readText(path.join(scratchpad, "evolve", "context.md"))?.trim();
  if (context) {
    run.request = `${run.request}\n\n(Said earlier: ${context})`;
    fs.rmSync(path.join(scratchpad, "evolve", "context.md"));
  }
  passOf(run).request = run.request;
  whileFirst(run);
  saveRun(run);
  return run;
}

/** Freezes the main Agent's answer and files as the first version. */
export function freezeFirst(run, answer) {
  const { first, origin } = placesOf(run, run.passes[0]);
  keepVersion(first, { answer, dir: run.workspace, origin });
  run.first_at = new Date().toISOString();
  run.passes[0].first_at = run.first_at;
}

export function endRun(run, status, reason, outcome) {
  Object.assign(run, { status, reason, finished_at: new Date().toISOString(), used: used(run) });
  if (outcome) run.outcome = outcome;
  // The last message has the better version in it, where he was not told of it before.
  if (status !== "dropped") run.tell = [...run.tell.filter((t) => t !== "better"), "end"];
  releaseAgent(run.agent_dir, run.run);
}

/** Minutes and new Tokens so far. */
export const used = (run) => ({
  minutes:
    Math.round((Date.parse(run.finished_at ?? new Date()) - Date.parse(run.started_at)) / 6000) /
    10,
  tokens: [run.session, ...run.jobs.map((j) => j.session).filter(Boolean)].reduce(
    (sum, id) => sum + newTokens(readSession(run.agent_dir, id), run.started_at),
    0,
  ),
});

// ---------------------------------------------------------------- jobs

/** So long after a failure of the model somebody else is tried. */
const AGAIN_MS = 60_000;
const LIVE = new Set(["called", "started"]);
export const live = (run) => run.jobs.filter((j) => LIVE.has(j.state));
const jobsOf = (run, step) =>
  run.jobs.filter((j) => j.pass === run.passes.length && j.step === step);
const isDone = (run, step) => jobsOf(run, step).some((j) => j.state === "done");

/** Has a step done unless somebody is at it; one that failed twice ends the run. */
function want(run, step) {
  const jobs = jobsOf(run, step);
  if (jobs.some((j) => j.state !== "lost")) return;
  const why = jobs.at(-1)?.why;
  if (jobs.length >= 2) return cutShort(run, why === "model" ? why : `lost:${why}`);
  const later =
    why === "model" ? { not_before: new Date(Date.now() + AGAIN_MS).toISOString() } : {};
  run.jobs.push({ id: randomId(), pass: run.passes.length, step, state: "due", ...later });
}
/** Has a step done that the run can do without: once, and no more. */
const wantOnce = (run, step) => jobsOf(run, step).length === 0 && want(run, step);

/** Ends a run that cannot go on, with what is known by then. */
function cutShort(run, reason) {
  const p = passOf(run);
  if (p.refused && !p.verdict) {
    // The second go was not graded, so nothing is said of it but that.
    p.verdict = p.refused;
    delete p.refused;
    p.cut = reason;
    return endRun(run, "done", "no gain", "kept");
  }
  if (p.proof) return endRun(run, "done", "lesson", "rolled_back");
  if (p.verdict?.gain && reason === "limit") return endRun(run, "done", "limit", "rolled_back");
  endRun(run, "failed", reason);
}

/** Lays out the folder of a job that is about to be started and returns the job. */
export function nextJob(run) {
  const job = run.jobs.find((j) => j.state === "due" && !(Date.parse(j.not_before) > Date.now()));
  if (!job) return null;
  if (/^work/.test(job.step)) {
    const minutes = WORK_MINUTES[numberOf(job.step) - 1];
    job.until = new Date(Date.now() + minutes * 60_000).toISOString();
  }
  layJob(run, job);
  job.state = "called";
  job.at = new Date().toISOString();
  return job;
}

export const lose = (job, why) =>
  Object.assign(job, { state: "lost", why, done_at: new Date().toISOString() });

/** What a subagent handed in: moved to its place, or the reason why it cannot be used. */
const COLLECT = {
  open(run, at, work) {
    const { checks, error } = readChecks(path.join(work, "checks.json"));
    if (error) return error;
    writeJson(at.open, { checks, inputs: readInputs(path.join(work, "inputs.json")) });
  },
  sealed: (run, at, work) => sealChecks(work, at.sealed),
  other(run, at, work, job) {
    const to = at.other(numberOf(job.step));
    const inputs = readInputs(path.join(work, "inputs.json"));
    fs.rmSync(path.join(work, "inputs.json"), { force: true });
    keepVersion(to, { answer: "", dir: work, origin: at.origin });
    if (filesOf(to).length === 0) return "nothing was handed in";
    writeJson(path.join(to, "inputs.json"), { inputs });
  },
  settle(run, at, work) {
    const open = readJson(at.open);
    const { marks, error } = readMarks(path.join(work, "marks.json"), open.checks, ["first"]);
    if (error) return error;
    const { tried, rows } = readJson(path.join(work, "../disputed.json"));
    writeJson(at.open, { ...open, marks, tried, cases: readCases(work, rows) });
  },
  sibling(run, at, work, job) {
    const n = numberOf(job.step);
    return sealChecks(work, at.siblingChecks(n)) ?? keepTask(work, at.sibling(n));
  },
  harder: (run, at, work) => keepTask(work, at.dir),
  work(run, at, work) {
    if (!readText(path.join(work, "answer.md"))?.trim()) return "answer.md is empty";
    keepVersion(at.final, {
      answer: readText(path.join(work, "answer.md")),
      dir: path.join(work, "result"),
      origin: at.origin,
    });
    if (fs.existsSync(path.join(work, "lesson/SKILL.md")))
      copyFiles(path.join(work, "lesson"), at.lesson);
  },
  first(run, at, work, job) {
    passOf(run).first_at = new Date().toISOString();
    return keepAnswer(run, job, work, at.first, at.origin);
  },
  try(run, at, work, job) {
    const n = numberOf(job.step);
    const { task } = tryOf(n);
    const checks = unseal(at.siblingChecks(task));
    // Not a bad result but none: it is done once more, never marked as wrong in every check.
    if (isProgram(checks) && !hasProgram(checks, work)) return "its program was not found";
    return keepAnswer(run, job, work, at.try(n), path.join(at.sibling(task), "files"));
  },
  grade(run, at, work, job) {
    const checks = examOf(run);
    const { marks, error } = readMarks(path.join(work, "marks.json"), checks, ["X", "Y"]);
    if (error) return error;
    const { first, final } = job.labels;
    const came = (row, label) => String(row.came[label] ?? "").trim();
    passOf(run).verdict = {
      ...compare(checks, marks, first, final),
      rows: marks.map((row, i) => ({
        ...checks[i],
        ...(row.void ? { void: row.void } : {}),
        ...(row.figure ? { right: row.figure } : {}),
        first: { right: row.right[first], came: came(row, first) },
        final: { right: row.right[final], came: came(row, final) },
      })),
    };
  },
  judge(run, at, work, job) {
    const p = passOf(run);
    const n = numberOf(job.step);
    const labels = Object.keys(job.labels);
    const checks = unseal(at.siblingChecks(n));
    const { marks, error } = readMarks(path.join(work, "marks.json"), checks, labels);
    if (error) return error;
    const points = (having) =>
      labels
        .filter((l) => tryOf(job.labels[l]).having === having)
        .map((l) => tally(marks, l).points);
    const task = { title: titleOf(at.sibling(n)), without: points(false), having: points(true) };
    p.proof = proofOf([...(p.proof?.tasks ?? []), task]);
  },
};

const KEY = {
  en: "The main figure or conclusion he decides by.",
  zh: "他据此做决定的主要数字或结论。",
};
/** The sealed checks the first version and the present one are marked by. */
export function examOf(run) {
  const p = passOf(run);
  const checks = unseal(placesOf(run, p).sealed);
  return p.program ? checks : withKey(checks, KEY[run.language]);
}

/** What was settled beyond the checks: `{ tried, right, first, came }`, for a program with `stdin`. */
export function readCases(work, rows) {
  const list = parseLoose(readText(path.join(work, "cases.json")) ?? "");
  const text = (v) => (v === null || v === undefined ? "" : String(v).trim());
  return (Array.isArray(list) ? list : []).flatMap((row) => {
    const stdin = rows.find((r) => r.n === Number(row?.n))?.stdin;
    const tried = stdin === undefined ? text(row?.tried) : stdin.trim().split("\n").join(" / ");
    if (!tried || !text(row?.right) || typeof row.first !== "boolean") return [];
    const { first } = row;
    return [{ tried, right: text(row.right), first, came: text(row.came), stdin }];
  });
}

function sealChecks(work, to) {
  const { checks, error } = readChecks(path.join(work, "checks.json"));
  if (error) return error;
  seal(to, checks);
  fs.rmSync(path.join(work, "checks.json"));
}
function keepTask(work, to) {
  const task = readText(path.join(work, "task.md"))?.trim();
  if (!task) return "task.md is empty";
  writeText(path.join(to, "task.md"), `${task}\n`);
  copyFiles(path.join(work, "files"), path.join(to, "files"));
}
function keepAnswer(run, job, work, to, origin) {
  const answer = lastSaid(readSession(run.agent_dir, job.session));
  if (!answer) return "there was no answer";
  keepVersion(to, { answer, dir: work, origin });
}
const titleOf = (dir) =>
  readText(path.join(dir, "task.md"))
    .split("\n")[0]
    .replace(/^#+\s*/, "")
    .slice(0, 60);

/**
 * Whether a subagent opened what another one made, or the state of the run. Every comparison rests
 * on each knowing no more than his brief: a hidden exam by somebody who read the versions is none.
 * It sees what the calls name, so a search through all folders by a script of his own escapes it.
 */
function lookedElsewhere(run, job) {
  const others = run.jobs.filter((j) => j !== job).map((j) => j.id);
  return toolCalls(readSession(run.agent_dir, job.session)).some(({ args }) => {
    const rest = args.replaceAll(jobDir(run, job), "");
    if (rest.includes("EVOLVE.json") || others.some((id) => rest.includes(id))) return true;
    return /\bpass-\d/.test(rest) && (rest.includes(run.run) || rest.includes("../"));
  });
}

export function collect(run, job) {
  if (lookedElsewhere(run, job)) return lose(job, "it looked at the work of others");
  const work = path.join(jobDir(run, job), "work");
  const kind = job.step.replace(/-\d+$/, "");
  const error = COLLECT[kind](run, placesOf(run, passOf(run)), work, job);
  if (error) return lose(job, error);
  Object.assign(job, { state: "done", done_at: new Date().toISOString() });
}

// ---------------------------------------------------------------- what is due

const OTHERS = ["other-1", "other-2"];
/** What is done while a first version is made, by people who can know nothing of it. */
function whileFirst(run) {
  want(run, "open");
  want(run, "sealed");
  for (const step of OTHERS) wantOnce(run, step);
}

/** Moves a run as far as it goes now. `quiet`: the main Agent is idle, and every report has come in. */
export function advance(run, quiet) {
  if (run.status !== "running" || !run.first_at || run.pending) return;
  if (!holdsAgent(run.agent_dir, run.run)) return endRun(run, "failed", "taken");
  watch(run, quiet);
  const { minutes, tokens } = used(run);
  if (minutes > run.limit.minutes || tokens > run.limit.tokens) return cutShort(run, "limit");
  const p = passOf(run);
  const at = placesOf(run, p);
  if (p.kind === "harder") {
    if (!isDone(run, "harder")) return want(run, "harder");
    p.request ??= readText(path.join(at.dir, "task.md")).trim();
    p.title ??= titleOf(at.dir);
    if (!fs.existsSync(at.origin)) copyFiles(path.join(at.dir, "files"), at.origin);
  }
  whileFirst(run);
  if (p.kind === "harder" && !isDone(run, "first")) return want(run, "first");
  if (p.good === undefined && !settled(run, p, at)) return;
  if (p.good && p.program) {
    if (p.kind === "harder") return endRun(run, "done", "good", "kept");
    Object.assign(run, { limit: LIMIT_HARDER });
    run.passes.push({ kind: "harder" });
    return advance(run, quiet);
  }
  if (p.good && p.flawless) return endRun(run, "done", "good", "kept");
  if (!p.accepted && !better(run, p, at)) return;
  prove(run, p, at);
}

/** Whether it is known what the first version gets wrong, and with it whether it is good already. */
function settled(run, p, at) {
  const over = (step) => jobsOf(run, step).some((j) => j.state === "done" || j.state === "lost");
  if (!isDone(run, "open") || !OTHERS.every(over)) return false;
  want(run, "settle");
  if (!isDone(run, "settle")) return false;
  const { checks, marks, cases, tried } = readJson(at.open);
  const { passed, of } = tally(marks, "first");
  const wrong = cases.filter((c) => !c.first).length;
  const wishMissed = checks.some((c, i) => c.wish && !marks[i].void && !marks[i].right.first);
  p.program = isProgram(checks);
  p.good = passed >= GOOD * of && wrong <= (1 - GOOD) * tried && !wishMissed;
  p.flawless = passed === of && wrong === 0;
  if (p.good && p.kind === "own") run.tell.push("good");
  return true;
}

/** Whether there is a better version by an exam its maker did not see. */
function better(run, p, at) {
  const nth = (step) => (p.round === 2 ? `${step}-2` : step);
  want(run, nth("sealed"));
  want(run, nth("work"));
  if (!p.good) want(run, "sibling");
  if (!isDone(run, nth("work"))) return false;
  if (sameVersion(at.first, at.final))
    return p.refused ? cutShort(run, "same") : endRun(run, "done", "same", "kept");
  if (!isDone(run, nth("sealed"))) return false;
  want(run, nth("grade"));
  if (!p.verdict || run.status !== "running") return false;
  // Where the first version was good, only its errors were corrected: that needs no lead.
  if (p.good && p.verdict.lost.length === 0 && !p.verdict.wrongKey) p.verdict.gain = true;
  if (p.verdict.gain) {
    p.accepted = true;
    if (p.kind === "own") run.pending = "deliver";
    return true;
  }
  // What this exam asked the worker may now know, so another one decides on his second go.
  if (!p.refused && used(run).minutes + ROUND_MINUTES <= run.limit.minutes) {
    Object.assign(p, { round: 2, refused: p.verdict });
    delete p.verdict;
    return better(run, p, placesOf(run, p));
  }
  endRun(run, "done", "no gain", "kept");
}

/** Tries what was learned on another task, and on a second one where the first does not decide. */
function prove(run, p, at) {
  if (p.good) return endAfter(run, "good", "kept");
  if (!fs.existsSync(path.join(at.lesson, "SKILL.md")))
    return endAfter(run, "no lesson", "rolled_back");
  const task = (p.proof?.tasks.length ?? 0) + 1;
  if (p.proof && !p.proof.open) {
    if (!p.proof.helps) return endRun(run, "done", "lesson", "rolled_back");
    run.pending = "upgrade";
    return void run.tell.push("end");
  }
  if (!proofFits(run, p, task)) return endAfter(run, p.proof ? "lesson" : "limit", "rolled_back");
  if (run.pending) return void run.tell.push("better");
  const sibling = task > 1 ? `sibling-${task}` : "sibling";
  want(run, sibling);
  if (!isDone(run, sibling)) return;
  const tries = Array.from(
    { length: 2 * TRIES },
    (_, i) => `try-${(task - 1) * 2 * TRIES + i + 1}`,
  );
  for (const step of tries) want(run, step);
  // Written beside the tries, for the two runs in three that need it: it then costs no time.
  if (task === 1) wantOnce(run, "sibling-2");
  if (tries.every((step) => isDone(run, step))) want(run, task > 1 ? `judge-${task}` : "judge");
}
/** Ends the run; a better version that is still to be handed over goes with the last message. */
const endAfter = (run, reason, outcome) => endRun(run, "done", reason, outcome);

/** Whether the tries on a task still fit, by what the first version took. Asked once for each. */
function proofFits(run, p, task) {
  p.proof_fits ??= [];
  if (p.proof_fits[task - 1] !== undefined) return p.proof_fits[task - 1];
  const { minutes, tokens } = used(run);
  const one = newTokens(
    readSession(run.agent_dir, run.session).filter((r) => r.timestamp <= run.first_at),
    run.started_at,
  );
  p.proof_fits[task - 1] =
    minutes + PROOF_MINUTES <= run.limit.minutes && tokens + 2 * TRIES * one <= run.limit.tokens;
  return p.proof_fits[task - 1];
}

/**
 * Takes over the work of a worker whose time is up, and gives up on whoever has long been silent:
 * only in a quiet moment, for while the main Agent is busy nobody's end is reported.
 */
function watch(run, quiet) {
  for (const job of live(run).filter((j) => j.state === "started")) {
    const sign = Math.max(lastWrite(run.agent_dir, job.session), Date.parse(job.at));
    const first = Date.parse(run.passes[job.pass - 1].first_at);
    const late =
      OTHERS.includes(job.step) &&
      Date.now() > Math.max(first + OTHERS_MS, Date.parse(job.at) + OTHERS_LEAST_MS);
    if (late || (job.until && Date.now() > Date.parse(job.until) + 60_000)) {
      collect(run, job);
      job.leave = true;
    } else if (quiet && Date.now() - sign > SILENT_MS) {
      lose(job, "silent");
      job.leave = true;
    }
  }
  if (run.passes.length > 1)
    for (const job of live(run).filter((j) => j.pass < run.passes.length))
      Object.assign(lose(job, "not needed"), { leave: true });
}

// ---------------------------------------------------------------- what the main Agent carries out

/** Puts the better version in place, or makes the lesson part of the Agent. */
export function carryOut(run) {
  const p = passOf(run);
  const at = placesOf(run, p);
  const what = run.pending;
  delete run.pending;
  if (what === "deliver")
    p.delivered = deliver(
      run.workspace,
      at,
      run.language === "zh" ? "更好的版本" : "better-version",
    );
  if (what !== "upgrade") return;
  const lesson = lessonOf(run, p, at);
  const done = accept(run.agent_dir, {
    run: run.run,
    version: run.baseline_version,
    lesson,
    record: {
      session: run.session,
      request: run.request,
      lesson: { kind: "skill", name: lesson.name },
    },
  });
  if (done.conflict) return finish(run, "changed", "rolled_back");
  run.agent = { from: done.from, to: done.to };
  run.lesson = { kind: "skill", name: lesson.name, summary: lesson.summary };
  finish(run, "upgraded", "improved");
}
function finish(run, reason, outcome) {
  run.tell = run.tell.filter((t) => t !== "end");
  endRun(run, "done", reason, outcome);
}

/** The lesson as a Skill: the worker's page, and for a program the program itself with open checks. */
function lessonOf(run, p, at) {
  const page = lessonPage(run, p, at);
  const field = (name) =>
    new RegExp(`^${name}:\\s*(.+)$`, "m").exec(page)?.[1].replace(/^["']|["']$/g, "");
  const slug = (field("name") ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  let name = (slug || "learned-here").slice(0, 50);
  while (skillHash(run.agent_dir, name) !== null) name = `${name}-${randomId().slice(0, 4)}`;
  const summary = field("description") ?? "";
  const files = lessonFiles(p, at).map((f) => ({ ...f, text: withoutPrivate(f.text) }));
  const body = page.replace(/^---\n[^]*?\n---\n/, "").trim();
  files.unshift({
    path: "SKILL.md",
    text: withoutPrivate(
      `---\nname: ${name}\ndescription: ${JSON.stringify(summary)}\n---\n\n${body}\n`,
    ),
  });
  return { name, summary, files };
}
const UNSOLVED = { en: "## Not solved", zh: "## 还没有解决" };
/** The worker's page, and what his version still gets wrong: whoever builds on it would copy that. */
export function lessonPage(run, p, at) {
  const page = readText(path.join(at.lesson, "SKILL.md")).trim();
  const rows = p.verdict.rows.filter((r) => !r.void && !r.final.right);
  if (rows.length === 0) return `${page}\n`;
  const lines = rows.map(({ tried, stdin, right, final }) => {
    const input = stdin ? ` Input: ${JSON.stringify(stdin.trim())}.` : "";
    return `- ${tried}${input} Right: ${right} Came out: ${final.came || "something else"}`;
  });
  return `${page}\n\n${UNSOLVED[run.language]}\n${lines.join("\n")}\n`;
}
const EXAMPLES = 40;
/** What lies beside the page: for a program the better version and inputs with what is right. */
export function lessonFiles(p, at) {
  if (!p.program) return [];
  const { checks: open, cases } = readJson(at.open);
  const checks = [...cases.filter((c) => !c.first), ...open.filter((c) => c.run)].slice(
    0,
    EXAMPLES,
  );
  const files = filesOf(at.final).map((f) => ({
    path: `example/${f}`,
    text: readText(path.join(at.final, "files", f)),
  }));
  const text = JSON.stringify(
    checks.map(({ stdin, right }) => ({ stdin, right })),
    null,
    2,
  );
  return [...files, { path: "example/checks.json", text }];
}
