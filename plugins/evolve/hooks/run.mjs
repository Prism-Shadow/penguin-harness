// One run, as a state on disk: which jobs are due, what came back, and what the script decides from
// it. Everything follows from the state, so it can be looked at any number of times.
//
// A run is a list of passes. The first is the user's own task. When a program is good already, one
// more pass follows on a harder task. Each pass is the same:
//   first version -> open and sealed exam -> work -> grade -> tries with and without -> judge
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
import { compare, helps, isProgram, readChecks, readMarks, seal, tally, unseal } from "./exam.mjs";
import { randomId, readJson, readText, writeJson, writeText } from "./files.mjs";
import { layJob } from "./briefs.mjs";
import { withoutPrivate } from "./private.mjs";
import { lastSaid, lastWrite, newTokens, readSession } from "./trace.mjs";
import { copyFiles, deliver, filesOf, keepVersion, keepWorkspace, sameVersion } from "./work.mjs";

/** First guesses; every run records what it used, step by step, so that they can be set from data. */
const LIMIT = { minutes: 35, tokens: 2_000_000 };
const LIMIT_HARDER = { minutes: 50, tokens: 2_600_000 };
/** What the worker may use of it, and what the proof needs. */
const WORK_MINUTES = 12;
const PROOF_MINUTES = 9;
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
/** The folders and files of a pass. */
export function placesOf(run, p) {
  const dir = path.join(runDir(run), `pass-${run.passes.indexOf(p) + 1}`);
  const at = (name) => path.join(dir, name);
  return {
    dir,
    origin: at("origin"),
    first: at("first"),
    final: at("final"),
    lesson: at("lesson"),
    sibling: at("sibling"),
    open: at("open.json"),
    sealed: at("sealed"),
    siblingChecks: at("sibling-checks"),
    try: (n) => at(`try-${n}`),
  };
}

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
  saveRun(run);
  return run;
}

/** Freezes the main Agent's answer and files as the first version. */
export function freezeFirst(run, answer) {
  const { first, origin } = placesOf(run, run.passes[0]);
  keepVersion(first, { answer, dir: run.workspace, origin });
  run.first_at = new Date().toISOString();
}

export function endRun(run, status, reason, outcome) {
  Object.assign(run, { status, reason, finished_at: new Date().toISOString(), used: used(run) });
  if (outcome) run.outcome = outcome;
  if (status !== "dropped") run.tell.push("end");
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

const LIVE = new Set(["called", "started"]);
export const live = (run) => run.jobs.filter((j) => LIVE.has(j.state));
const jobsOf = (run, step) =>
  run.jobs.filter((j) => j.pass === run.passes.length && j.step === step);
const isDone = (run, step) => jobsOf(run, step).some((j) => j.state === "done");

/** Has a step done unless somebody is at it; one that failed twice ends the run. */
function want(run, step) {
  const jobs = jobsOf(run, step);
  if (jobs.some((j) => j.state !== "lost")) return;
  if (jobs.length >= 2) return endRun(run, "failed", `lost:${jobs.at(-1).why}`);
  run.jobs.push({ id: randomId(), pass: run.passes.length, step, state: "due" });
}

/** Lays out the folder of a job that is about to be started and returns the job. */
export function nextJob(run) {
  const job = run.jobs.find((j) => j.state === "due" && !(Date.parse(j.not_before) > Date.now()));
  if (!job) return null;
  if (job.step === "work") job.until = new Date(Date.now() + WORK_MINUTES * 60_000).toISOString();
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
    // Frozen before he saw the result; what the file says now counts no more.
    const { checks } = readJson(path.join(work, "../frozen.json")) ?? {};
    if (!checks) return "the checks were never frozen";
    const { marks, error: unmarked } = readMarks(path.join(work, "marks.json"), checks, ["result"]);
    if (unmarked) return unmarked;
    writeJson(at.open, { checks, marks });
  },
  sealed: (run, at, work) => sealChecks(work, at.sealed),
  sibling(run, at, work) {
    const error = sealChecks(work, at.siblingChecks);
    return error ?? keepTask(work, at.sibling);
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
  first: (run, at, work, job) => keepAnswer(run, job, work, at.first, at.origin),
  try: (run, at, work, job) =>
    keepAnswer(run, job, work, at.try(job.step.slice(4)), path.join(at.sibling, "files")),
  grade(run, at, work, job) {
    const checks = unseal(at.sealed);
    const { marks, error } = readMarks(path.join(work, "marks.json"), checks, ["X", "Y"]);
    if (error) return error;
    const { first, final } = job.labels;
    const came = (row, label) => String(row.came[label] ?? "").trim();
    passOf(run).verdict = {
      ...compare(checks, marks, first, final),
      rows: marks.map((row, i) => ({
        ...checks[i],
        ...(row.void ? { void: row.void } : {}),
        first: { right: row.right[first], came: came(row, first) },
        final: { right: row.right[final], came: came(row, final) },
      })),
    };
  },
  judge(run, at, work, job) {
    const labels = Object.keys(job.labels);
    const { marks, error } = readMarks(
      path.join(work, "marks.json"),
      unseal(at.siblingChecks),
      labels,
    );
    if (error) return error;
    const points = (having) =>
      labels.filter((l) => job.labels[l] > TRIES === having).map((l) => tally(marks, l).points);
    const [without, having] = [points(false), points(true)];
    passOf(run).proof = { title: titleOf(at.sibling), without, having, ...helps(without, having) };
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

export function collect(run, job) {
  const work = path.join(jobDir(run, job), "work");
  const kind = job.step.replace(/-\d+$/, "");
  const error = COLLECT[kind](run, placesOf(run, passOf(run)), work, job);
  if (error) return lose(job, error);
  Object.assign(job, { state: "done", done_at: new Date().toISOString() });
}

// ---------------------------------------------------------------- what is due

const triesOf = () => Array.from({ length: 2 * TRIES }, (_, i) => `try-${i + 1}`);

/** Moves a run as far as it goes now. */
export function advance(run) {
  if (run.status !== "running" || !run.first_at || run.pending) return;
  if (!holdsAgent(run.agent_dir, run.run)) return endRun(run, "failed", "taken");
  watch(run);
  const { minutes, tokens } = used(run);
  if (minutes > run.limit.minutes || tokens > run.limit.tokens)
    return passOf(run).verdict?.gain
      ? endRun(run, "done", "limit", "rolled_back")
      : endRun(run, "failed", "limit");
  const p = passOf(run);
  const at = placesOf(run, p);
  if (p.kind === "harder") {
    if (!isDone(run, "harder")) return want(run, "harder");
    p.request ??= readText(path.join(at.dir, "task.md")).trim();
    p.title ??= titleOf(at.dir);
    if (!fs.existsSync(at.origin)) copyFiles(path.join(at.dir, "files"), at.origin);
    if (!isDone(run, "first")) {
      want(run, "sealed");
      return want(run, "first");
    }
  }
  want(run, "open");
  if (!isDone(run, "open")) return want(run, "sealed");
  if (p.good === undefined) {
    const { checks, marks } = readJson(at.open);
    const { passed, of } = tally(marks, "result");
    p.program = isProgram(checks);
    const wishMissed = checks.some((c, i) => c.wish && !marks[i].void && !marks[i].right.result);
    p.good = passed >= GOOD * of && !wishMissed;
    p.flawless = passed === of;
    if (p.good && p.kind === "own") run.tell.push("good");
  }
  if (p.good && p.program) {
    if (p.kind === "harder") return endRun(run, "done", "good", "kept");
    Object.assign(run, { limit: LIMIT_HARDER });
    run.passes.push({ kind: "harder" });
    return advance(run);
  }
  if (p.good && p.flawless) return endRun(run, "done", "good", "kept");
  want(run, "sealed");
  want(run, "work");
  if (!p.good) want(run, "sibling");
  if (!isDone(run, "work")) return;
  if (sameVersion(at.first, at.final)) return endRun(run, "done", "same", "kept");
  if (!isDone(run, "sealed")) return;
  want(run, "grade");
  if (!p.verdict) return;
  // Where the first version was good, only its errors were corrected: that needs no lead.
  if (p.good && p.verdict.lost.length === 0) p.verdict.gain = true;
  if (!p.verdict.gain) return endRun(run, "done", "no gain", "kept");
  if (p.kind === "own" && !p.delivered) run.pending = "deliver";
  if (p.good) return endAfter(run, "good", "kept");
  if (!fs.existsSync(path.join(at.lesson, "SKILL.md")))
    return endAfter(run, "no lesson", "rolled_back");
  if (!proofFits(run, p)) return endAfter(run, "limit", "rolled_back");
  if (run.pending) return run.tell.push("better");
  if (!isDone(run, "sibling")) return;
  for (const step of triesOf()) want(run, step);
  if (!triesOf().every((step) => isDone(run, step))) return;
  want(run, "judge");
  if (!p.proof) return;
  if (!p.proof.helps) return endRun(run, "done", "lesson", "rolled_back");
  run.pending = "upgrade";
  run.tell.push("end");
}
/** Ends the run; a better version that is still to be handed over goes with the last message. */
const endAfter = (run, reason, outcome) => endRun(run, "done", reason, outcome);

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

/** Takes over the work of a worker whose time is up, and gives up on whoever has long been silent. */
function watch(run) {
  for (const job of live(run).filter((j) => j.state === "started")) {
    const sign = Math.max(lastWrite(run.agent_dir, job.session), Date.parse(job.at));
    if (job.until && Date.now() > Date.parse(job.until) + 60_000) {
      collect(run, job);
      job.leave = true;
    } else if (Date.now() - sign > SILENT_MS) {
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
  const page = readText(path.join(at.lesson, "SKILL.md"));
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
const EXAMPLES = 20;
/** What lies beside the page: for a program the better version and some of the open checks. */
export function lessonFiles(p, at) {
  if (!p.program) return [];
  const checks = readJson(at.open)
    .checks.filter((c) => c.run)
    .slice(0, EXAMPLES);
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
