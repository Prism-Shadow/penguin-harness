// One run, as a state on disk: which jobs are due, what came back, and what the script decides from
// it. Everything follows from the state, so it can be looked at any number of times.
//
// For work with many rules that comes back:
//   while the first version is made: an open exam, two sealed ones, and those who work out what is right
//   first version -> work -> grade -> tries of the lesson, with and without it -> judge
// For any other work: first version -> one reader who looks for mistakes.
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
  thrownOut,
  unseal,
} from "./exam.mjs";
import {
  listFiles,
  parseLoose,
  randomId,
  readJson,
  readText,
  writeJson,
  writeText,
} from "./files.mjs";
import { layJob, sealedChecks } from "./briefs.mjs";
import { withoutPrivate } from "./private.mjs";
import { lastSaid, lastWrite, newTokens, readSession, toolCalls } from "./trace.mjs";
import { copyFiles, deliver, filesOf, keepVersion, keepWorkspace } from "./work.mjs";

/** First guesses; every run records what it used, step by step, so that they can be set from data. */
const LIMIT = { minutes: 45, tokens: 3_000_000 };
/** What a job may take, of those that have a time of their own, and what the tries of a lesson need. */
const MINUTES = { work: 14, check: 3 };
const PROOF_MINUTES = 9;
/** So long those a run can do without are waited for once the first version is there, and at least. */
const WAIT_MS = 2 * 60_000;
const LEAST_MS = 6 * 60_000;
/** With this share of the hidden checks right a first version that nobody could better is good. */
const GOOD = 95;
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
/** The folders and files of a pass. */
export function placesOf(run, p) {
  const dir = path.join(runDir(run), `pass-${run.passes.indexOf(p) + 1}`);
  const at = (name) => path.join(dir, name);
  return {
    dir,
    origin: at("origin"),
    first: at("first"),
    inputs: (n) => path.join(dir, `inputs-${n}.json`),
    figures: (n) => path.join(dir, `figures-${n}.md`),
    open: at("open.json"),
    final: at("final"),
    lesson: at("lesson"),
    faults: at("faults.md"),
    sealed: (n) => path.join(dir, `sealed-${n}`),
    sibling: at("sibling"),
    siblingChecks: at("sibling-checks"),
    try: (n) => path.join(dir, `try-${n}`),
  };
}
/** Which of its kind a step is: `try-3` the third. */
export const numberOf = (step) => Number(/-(\d+)$/.exec(step)?.[1] ?? 1);
/** Whether a try has the lesson. */
export const hasLesson = (n) => n > TRIES;

// ---------------------------------------------------------------- beginning and ending

const lastSign = (agentDir) => (holder) => {
  const state = holder.state ? readJson(holder.state) : null;
  if (state?.run !== holder.run || state.status !== "running") return 0;
  const sessions = [state.session, ...state.jobs.map((j) => j.session)].filter(Boolean);
  return Math.max(Date.parse(state.updated_at), ...sessions.map((id) => lastWrite(agentDir, id)));
};

/**
 * Begins the run a message was offered, `loop` or one quick `check`; the main Agent then does the
 * task as it always does.
 */
export function begin(scratchpad, kind) {
  const offer = readJson(path.join(scratchpad, "evolve", "offer.json"));
  if (!offer) throw new RunError("no run was offered for this message; do the task as usual");
  if (loadRun(scratchpad)?.status === "running")
    throw new RunError("a run is under way in this conversation; do the task as usual");
  const agentDir = path.dirname(path.dirname(scratchpad));
  const blocked = kind === "loop" && unwritable(agentDir);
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
    passes: [{ kind }],
    jobs: [],
    tell: [],
  };
  const holder = { run: run.run, session: run.session, state: stateFile(scratchpad) };
  if (kind === "loop") {
    if (takeAgent(agentDir, holder, lastSign(agentDir)))
      throw new RunError(
        "another conversation is evolving this Agent. Tell the user in one sentence, then do the task as usual",
      );
    recover(agentDir);
  }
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
  if (kind === "loop") whileFirst(run);
  // For one check nobody has to start before the first version is there.
  else run.told_first = true;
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

/** Ends a run that cannot go on, with what is known by then. */
function cutShort(run, reason) {
  const p = passOf(run);
  if (p.verdict?.gain && reason === "limit") return endRun(run, "done", "limit", "rolled_back");
  endRun(run, "failed", reason);
}

/** Lays out the folder of a job that is about to be started and returns the job. */
export function nextJob(run) {
  const job = run.jobs.find((j) => j.state === "due" && !(Date.parse(j.not_before) > Date.now()));
  if (!job) return null;
  const minutes = MINUTES[job.step];
  if (minutes) job.until = new Date(Date.now() + minutes * 60_000).toISOString();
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
    writeJson(at.open, { checks });
  },
  sealed: (run, at, work, job) => sealChecks(work, at.sealed(numberOf(job.step))),
  /** All that can be used is taken; what cannot stands in the state as `unused`. */
  apart(run, at, work, job) {
    const n = numberOf(job.step);
    const figures = readText(path.join(work, "figures.md"))?.trim();
    const read = readInputs(path.join(work, "inputs.json"));
    const inputs = read?.inputs.length ?? 0;
    if (inputs > 0) writeJson(at.inputs(n), { inputs: read.inputs });
    if (figures) writeText(at.figures(n), `${figures}\n`);
    const unused = [
      ...(read && inputs === 0 ? ["inputs.json has no input"] : []),
      ...(read?.unusable ? [`${read.unusable} entries of inputs.json have no input`] : []),
      ...(inputs > 0 && figures ? ["figures.md is not used where there are inputs"] : []),
    ].join("; ");
    if (unused) job.unused = unused;
    if (inputs > 0 || figures || fs.existsSync(path.join(work, "none.md"))) return;
    return unused || "nothing was handed in";
  },
  check(run, at, work) {
    const list = parseLoose(readText(path.join(work, "mistakes.json")) ?? "");
    if (!Array.isArray(list)) return "mistakes.json is missing or no JSON list";
    passOf(run).mistakes = list.filter((m) => m?.what && m.right && m.proof);
  },
  sibling: (run, at, work) => sealChecks(work, at.siblingChecks) ?? keepTask(work, at.sibling),
  work(run, at, work) {
    if (!readText(path.join(work, "answer.md"))?.trim()) return "answer.md is empty";
    keepVersion(at.final, {
      answer: readText(path.join(work, "answer.md")),
      dir: path.join(work, "result"),
      origin: at.origin,
    });
    const faults = readText(path.join(work, "faults.md"))?.trim();
    if (!faults || !fs.existsSync(path.join(work, "lesson/SKILL.md"))) return;
    writeText(at.faults, `${faults}\n`);
    copyFiles(path.join(work, "lesson"), at.lesson);
  },
  try(run, at, work, job) {
    const checks = unseal(at.siblingChecks);
    // Not a bad result but none: it is done once more, never marked as wrong in every check.
    if (isProgram(checks) && !hasProgram(checks, work)) return "its program was not found";
    return keepAnswer(run, job, work, at.try(numberOf(job.step)), path.join(at.sibling, "files"));
  },
  grade(run, at, work, job) {
    const checks = sealedChecks(at);
    const { marks, error } = readMarks(path.join(work, "marks.json"), checks, ["X", "Y"]);
    if (error) return error;
    const { first, final } = job.labels;
    const came = (row, label) => String(row.came[label] ?? "").trim();
    const thrown = thrownOut(marks) ? { left: tally(marks, first).of, of: marks.length } : null;
    const verdict = compare(checks, marks, first, final);
    passOf(run).verdict = {
      ...verdict,
      gain: verdict.gain && !thrown,
      ...(thrown ? { thrown } : {}),
      rows: marks.map((row, i) => ({
        ...checks[i],
        ...(row.void ? { void: row.void } : {}),
        first: { right: row.right[first], came: came(row, first) },
        final: { right: row.right[final], came: came(row, final) },
      })),
    };
  },
  judge(run, at, work, job) {
    const p = passOf(run);
    const labels = Object.keys(job.labels);
    const checks = unseal(at.siblingChecks);
    const { marks, error } = readMarks(path.join(work, "marks.json"), checks, labels);
    if (error) return error;
    const points = (having) =>
      labels.filter((l) => hasLesson(job.labels[l]) === having).map((l) => tally(marks, l).points);
    p.proof = proofOf(titleOf(at.sibling), points(false), points(true));
  },
};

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

/** Those who work out by themselves what is right. The run can do without them: each is asked once. */
export const APART = [1, 2, 3, 4];
const EXTRA = APART.map((n) => `apart-${n}`);
/** What is done while a first version is made, by people who can know nothing of it. */
function whileFirst(run) {
  for (const step of ["open", "sealed-1", "sealed-2"]) want(run, step);
  for (const step of EXTRA) if (jobsOf(run, step).length === 0) want(run, step);
}

/** Moves a run as far as it goes now. `quiet`: the main Agent is idle, and every report has come in. */
export function advance(run, quiet) {
  if (run.status !== "running" || !run.first_at || run.pending) return;
  const p = passOf(run);
  const at = placesOf(run, p);
  if (p.kind === "loop" && !holdsAgent(run.agent_dir, run.run))
    return endRun(run, "failed", "taken");
  watch(run, quiet);
  if (p.kind === "check") return checked(run, p);
  const { minutes, tokens } = used(run);
  if (minutes > run.limit.minutes || tokens > run.limit.tokens) return cutShort(run, "limit");
  whileFirst(run);
  if (!p.accepted && !better(run, p, at)) return;
  prove(run, p, at);
}

/** One reader, asked once: what he cannot find in his time is not found. */
function checked(run, p) {
  if (jobsOf(run, "check").length === 0) want(run, "check");
  if (jobsOf(run, "check").some((j) => j.state === "lost")) return endRun(run, "failed", "check");
  if (p.mistakes) endRun(run, "done", p.mistakes.length > 0 ? "mistakes" : "checked", "kept");
}

/** Whether there is a better version by an exam its maker did not see. */
function better(run, p, at) {
  const over = (step) => jobsOf(run, step).some((j) => j.state === "done" || j.state === "lost");
  if (!isDone(run, "open") || !EXTRA.every(over)) return false;
  p.program = isProgram(readJson(at.open).checks);
  want(run, "work");
  if (!isDone(run, "work")) return false;
  // Meanwhile somebody can write the task on which the lesson is tried; if he fails, there is time later.
  if (fs.existsSync(at.faults) && jobsOf(run, "sibling").length === 0) want(run, "sibling");
  if (!isDone(run, "sealed-1") || !isDone(run, "sealed-2")) return false;
  want(run, "grade");
  if (!isDone(run, "grade") || run.status !== "running") return false;
  const { thrown, gain, from, wishLost } = p.verdict;
  if (thrown) return endRun(run, "done", "thrown", "kept");
  if (!gain)
    return endRun(run, "done", from.points >= GOOD && !wishLost ? "good" : "no gain", "kept");
  p.accepted = true;
  run.pending = "deliver";
  return true;
}

/** Tries what was learned on another task. */
function prove(run, p, at) {
  if (!fs.existsSync(path.join(at.lesson, "SKILL.md")))
    return endRun(run, "done", "no lesson", "rolled_back");
  if (p.proof) {
    if (!p.proof.helps) return endRun(run, "done", "lesson", "rolled_back");
    run.pending = "upgrade";
    return void run.tell.push("end");
  }
  if (!proofFits(run, p)) return endRun(run, "done", "limit", "rolled_back");
  if (run.pending) return void run.tell.push("better");
  if (!isDone(run, "sibling")) return want(run, "sibling");
  const tries = Array.from({ length: 2 * TRIES }, (_, i) => `try-${i + 1}`);
  for (const step of tries) want(run, step);
  if (tries.every((step) => isDone(run, step))) want(run, "judge");
}

/** Whether the tries still fit, by what the first version took. Asked once. */
function proofFits(run, p) {
  if (p.proof_fits !== undefined) return p.proof_fits;
  const { minutes, tokens } = used(run);
  const one = newTokens(
    readSession(run.agent_dir, run.session).filter((r) => r.timestamp <= run.first_at),
    run.started_at,
  );
  p.proof_fits =
    minutes + PROOF_MINUTES <= run.limit.minutes && tokens + 2 * TRIES * one <= run.limit.tokens;
  return p.proof_fits;
}

/**
 * Takes over the work of a worker whose time is up, and gives up on whoever has long been silent:
 * only in a quiet moment, for while the main Agent is busy nobody's end is reported.
 */
function watch(run, quiet) {
  for (const job of live(run).filter((j) => j.state === "started")) {
    const sign = Math.max(lastWrite(run.agent_dir, job.session), Date.parse(job.at));
    const late =
      EXTRA.includes(job.step) &&
      Date.now() > Math.max(Date.parse(run.first_at) + WAIT_MS, Date.parse(job.at) + LEAST_MS);
    if (late || (job.until && Date.now() > Date.parse(job.until) + 60_000)) {
      collect(run, job);
      job.leave = true;
    } else if (quiet && Date.now() - sign > SILENT_MS) {
      lose(job, "silent");
      job.leave = true;
    }
  }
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
    const input = stdin?.trim() ? ` Input: ${JSON.stringify(stdin.trim())}.` : "";
    return `- ${tried}${input} Right: ${right} Came out: ${final.came || "something else"}`;
  });
  return `${page}\n\n${UNSOLVED[run.language]}\n${lines.join("\n")}\n`;
}
/** What lies beside the page: for a program the better version and inputs with what is right. */
export function lessonFiles(p, at) {
  if (!p.program)
    return listFiles(at.lesson)
      .filter((f) => f !== "SKILL.md")
      .map((f) => ({ path: f, text: readText(path.join(at.lesson, f)) }));
  const checks = readJson(at.open).checks.filter((c) => c.run);
  const files = filesOf(at.final).map((f) => ({
    path: `example/${f}`,
    text: readText(path.join(at.final, "files", f)),
  }));
  const text = JSON.stringify(
    checks.map(({ run, stdin, files, right }) => ({ run, stdin, files, right })),
    null,
    2,
  );
  return [...files, { path: "example/checks.json", text }];
}
