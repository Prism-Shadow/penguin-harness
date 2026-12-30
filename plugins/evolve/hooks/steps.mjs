// The steps of a run as background jobs: each step has a subagent with a folder of its own, is
// started again once when it comes back without a result, and leaves a frozen result behind.
import fs from "node:fs";
import path from "node:path";
import { stateDir } from "./agent-state.mjs";
import { createJob, copyWork, passedResult, unverified } from "./jobs.mjs";
import {
  hashTree,
  listFiles,
  randomId,
  readJson,
  readText,
  removeFolder,
  sha256,
  visiblePath,
  writeJson,
  writeText,
} from "./files.mjs";
import { lastSaid, readSession, toolCalls } from "./trace.mjs";
import { withoutFolders } from "./shown.mjs";
import { borrowed } from "./temp.mjs";
import { trespassed } from "./trespass.mjs";
import { inRealWorkspace, realWorkspaceIn, strayFiles } from "./workspace.mjs";

const BORROWED = "used what another one had left in /tmp";

export class RunError extends Error {
  /** `why` is one of the reasons the user has words for (report.mjs). */
  constructor(message, why) {
    super(message);
    this.why = why;
  }
}

export const UNREACHED = "the model could not be reached";
/** How often one job is started before the run gives up on it. */
const MAX_TRIES = 2;
/** The same for those whose requests did not reach the model: more than an outage takes (pulse.mjs). */
const MAX_OFFLINE = 8;
/**
 * The jobs a step has had, and whether they were as many as it gets. One that went with the server
 * or did not reach the model says nothing about the step.
 */
const triesOf = (run, step) => run.jobs.filter((j) => j.step === step);
const usedUp = (tries) =>
  tries.filter((j) => !j.away && !j.offline).length >= MAX_TRIES ||
  tries.filter((j) => j.offline).length >= MAX_OFFLINE;
/** A result that passed its check this long ago and has not changed since needs no notice of the end. */
const SETTLED_MS = 5 * 60 * 1000;
/** From when on that is so, in ms. The time a restart or a sleep of the machine took says nothing. */
export const settledAt = (run, at) =>
  Math.max(Date.parse(at), Date.parse(run.awake_from) || 0) + SETTLED_MS;

export const runDir = (run) => path.join(run.scratchpad, "evolve", run.run);
export const jobsDir = (run) => path.join(run.scratchpad, "evolve", "jobs");
export const frozenDir = (run, step) => path.join(runDir(run), "frozen", step);

/**
 * Where whoever does the task puts his files. A folder with a brief, a check and other people's work
 * beside it tells him that he is being tried, and made one read the run's own state; so his lies
 * apart, among those of ordinary conversations, and holds nothing but what he was told.
 */
export const taskDir = (run, id) => path.join(path.dirname(run.scratchpad), `task-${id}`);
const TOLD = "message.md";
/** Has a job of this kind written: `write` lays its words and what belongs to them down there. */
export function wantTask(run, step, write) {
  need(run, step, "work", {}, (_dir, _check, real) => {
    const dir = taskDir(run, path.basename(real));
    fs.mkdirSync(path.join(dir, "files"), { recursive: true });
    const text = write(visiblePath(dir), dir);
    writeText(path.join(dir, TOLD), text);
    return text;
  });
}
/** The file that says what a job is, as its subagent gets to know it. */
export const briefOf = (run, job) =>
  job.kind === "work" ? path.join(taskDir(run, job.id), TOLD) : path.join(job.dir, "BRIEF.md");
/** What was done there is frozen or of no use once a run is over. */
export function clearTasks(run) {
  for (const job of (run.jobs ?? []).filter((j) => j.kind === "work"))
    removeFolder(taskDir(run, job.id));
}

export const activeJob = (run, step) => run.jobs.findLast((j) => j.step === step);
export const doneJob = (run, step) => {
  const job = activeJob(run, step);
  return job?.state === "done" ? job : null;
};

/** Whether a step came to nothing as often as it is tried. */
export const givenUp = (run, step) => {
  const tries = triesOf(run, step);
  return usedUp(tries) && tries.at(-1).state === "void";
};

/** Whether a step still has a job on its way. */
export const pending = (run, step) => ["issued", "started"].includes(activeJob(run, step)?.state);

/** Makes sure a step has a job that is done or on its way; false once it is given up. */
export function want(run, step, kind, spec, write) {
  const tries = triesOf(run, step);
  const last = tries.at(-1);
  if (last && last.state !== "void") return true;
  if (usedUp(tries)) return false;
  const id = randomId();
  const dir = createJob(jobsDir(run), id, { kind, run: run.run, ...spec }, write);
  run.jobs.push({ id, step, kind, dir, state: "issued", issued_at: new Date().toISOString() });
  return true;
}

export function need(run, step, ...rest) {
  if (!want(run, step, ...rest)) {
    const { why, offline } = run.jobs.findLast((j) => j.step === step);
    if (offline) throw new RunError(UNREACHED, "model");
    throw new RunError(`the step "${step}" failed ${MAX_TRIES} times (${why})`);
  }
}

/** The files of the Skill a job was given, and of those the Agent has: whoever works here may read them. */
const skillsOf = (run, job) =>
  [
    path.join(job.kind === "work" ? taskDir(run, job.id) : job.dir, "skill"),
    path.join(stateDir(run.agent_dir), "skills"),
  ].flatMap((dir) => listFiles(dir).map((rel) => path.join(dir, rel)));

/** The files this run has put into the Workspace, as it froze them: of the first result, then of a better one. */
const deliveredFiles = (run) => {
  const from = (step, files) =>
    files.map((name) => ({
      file: path.join(frozenWork(run, step), "files", name),
      at: run.workspace,
      name,
      apart: Boolean(run.copy),
    }));
  return [
    ...(run.first && !run.first.taken ? from("base", run.first.files) : []),
    ...(run.best && run.best !== "base" && run.delivered
      ? from(run.best, run.delivered.files)
      : []),
  ];
};

/**
 * The folders a result was put into by mistake, as the beginning of a path, or "". Told to put his
 * files into a folder, one may build the path of the Workspace again inside it; whoever runs the
 * result then finds nothing. It is one only when everything handed in lies in it, it ends with the
 * Workspace's own folder, and neither the Workspace nor the task knows of it.
 */
function byMistake(run, dir) {
  const names = [run.workspace, run.copy].filter(Boolean).map((at) => path.basename(at));
  const down = [];
  for (;;) {
    const at = path.join(dir, ...down);
    const [only, more] = fs.existsSync(at) ? fs.readdirSync(at, { withFileTypes: true }) : [];
    if (!only?.isDirectory() || more) return "";
    down.push(only.name);
    if (names.includes(only.name)) break;
  }
  const known =
    fs.existsSync(path.join(run.workspace, down[0])) ||
    run.cases.some((c) => `${c.task?.request}\n${c.task?.context}`.includes(`${down[0]}/`));
  return known ? "" : `${down.join("/")}/`;
}

/** Whoever does the task answers as he always does: with his last message, and the files he made. */
function takeHome(run, job) {
  const from = taskDir(run, job.id);
  const files = path.join(from, "files");
  const over = byMistake(run, files);
  if (over) {
    const lifted = path.join(from, "lifted");
    fs.renameSync(path.join(files, over), lifted);
    removeFolder(files);
    fs.renameSync(lifted, files);
  }
  copyWork(from, job.dir);
  const said = lastSaid(readSession(run.agent_dir, job.session));
  const clean = listFiles(files).reduce(
    (text, file) => (over ? text.replaceAll(`${over}${file}`, file) : text),
    said ?? "",
  );
  if (clean) writeText(path.join(job.dir, "answer.md"), `${clean}\n`);
}

/** An answer without the folder its files were handed in with, which its reader never sees. */
const outside = (dir) => (text) =>
  listFiles(path.join(dir, "files")).reduce(
    (clean, file) => clean.replaceAll(`files/${file}`, file),
    [dir, visiblePath(dir)].reduce((clean, at) => clean.replaceAll(`${at}/`, ""), text),
  );

/** Takes over what passed its check, and sorts out what ended without a result. */
export function collect(run) {
  // Looked for once and only where somebody may have seen them.
  let left;
  const strays = () => (left ??= strayFiles(run));
  for (const job of run.jobs) {
    if (job.state !== "started" && job.state !== "issued") continue;
    if (job.ended && job.kind === "work") takeHome(run, job);
    // Whoever was cut off had not finished: his last words are no answer, and what passed its check
    // may be a draft.
    const passed = job.cut ? null : passedResult(job.dir, job.ended);
    // Until it ends, a subagent may have passed its check with a draft, to see what is asked for.
    const final = job.ended || job.silent || Date.now() > settledAt(run, passed?.at);
    if (passed && !final) continue;
    if (passed && job.state === "started") {
      const closed = () => [...deliveredFiles(run), ...strays()];
      if (trespassed(run, job, jobsDir(run), closed, () => skillsOf(run, job))) {
        Object.assign(job, { state: "void", why: "opened what was closed to it" });
        continue;
      }
      const found = borrowed(run, job);
      if (found) {
        job.borrowed = found;
        // Once for a step: the finding rests on the text of commands, and must not end a run.
        if (!run.jobs.some((j) => j !== job && j.step === job.step && j.why === BORROWED)) {
          Object.assign(job, { state: "void", why: BORROWED });
          continue;
        }
      }
      job.state = "done";
      job.done_at = passed.at;
      if (["work", "optimize", "mend"].includes(job.kind)) {
        const at = job.kind === "work" ? taskDir(run, job.id) : job.dir;
        const tasks = run.cases.map((c) => `${c.task?.request ?? ""}\n${c.task?.context ?? ""}`);
        const clean = (text) =>
          inRealWorkspace(run, withoutFolders(outside(at)(text), tasks.join("\n")));
        const frozen = frozenDir(run, job.step);
        copyWork(job.dir, frozen, clean);
        const files = listFiles(path.join(frozen, "files"));
        realWorkspaceIn(run, path.join(frozen, "files"), files);
        job.hash = hashTree(frozen);
      }
      if (job.kind !== "work") {
        const { result } = passed;
        if (["review", "judge", "key", "agree", "look", "optimize", "mend"].includes(job.kind)) {
          const calls = toolCalls(readSession(run.agent_dir, job.session));
          const open = unverified(job.dir, calls);
          if (job.kind === "optimize" || job.kind === "mend") {
            const rows = result.added.filter((row) => row.source !== "open");
            result.never_opened = open.map((i) => rows[i].claim);
          } else result.open = open;
        }
        const file = path.join(runDir(run), "results", `${job.step}.json`);
        writeText(file, `${inRealWorkspace(run, JSON.stringify(result, null, 2))}\n`);
      }
      continue;
    }
    if (job.state === "started" && (job.ended || job.silent))
      Object.assign(job, {
        state: "void",
        why: job.offline
          ? "did not reach the model"
          : job.away
            ? "went with the server"
            : job.ended
              ? "ended without a result"
              : "went silent",
      });
  }
}

/**
 * Puts the jobs of some steps aside, done or not: what they were for did not come true. The steps
 * are free again, and what they left behind stays for whoever looks into the run.
 */
export function setAside(run, belongs, mark) {
  const jobs = run.jobs.filter((j) => belongs(j.step));
  for (const step of new Set(jobs.map((j) => j.step))) {
    const results = path.join(runDir(run), "results");
    for (const [from, to] of [
      [frozenDir(run, step), frozenDir(run, `${step}~${mark}`)],
      [path.join(results, `${step}.json`), path.join(results, `${step}~${mark}.json`)],
    ])
      if (fs.existsSync(from)) fs.renameSync(from, to);
  }
  for (const job of jobs) {
    job.step = `${job.step}~${mark}`;
    if (job.state === "issued" || job.state === "started") job.state = "dropped";
  }
  return jobs;
}

export const resultOf = (run, step) => readJson(path.join(runDir(run), "results", `${step}.json`));

/** The frozen answer of a step; a run whose frozen work changed cannot be trusted any more. */
export function frozenWork(run, step) {
  const dir = frozenDir(run, step);
  if (hashTree(dir) !== doneJob(run, step)?.hash)
    throw new RunError(`the frozen work of ${step} was changed`, "frozen");
  return dir;
}

export const hashOf = (file) => {
  const text = readText(file);
  return text === null ? null : sha256(text);
};

// ---------------------------------------------------------------- blind sets

export const LETTERS = "ABCDEFGH";

export function shuffled(items) {
  const list = [...items];
  for (let i = list.length - 1; i > 0; i -= 1) {
    const k = parseInt(randomId(), 16) % (i + 1);
    [list[i], list[k]] = [list[k], list[i]];
  }
  return list;
}

/** Removes from an answer what would tell a judge which version wrote it. */
export const neutral = (run, lesson) => (text) => {
  const [jobs, tasks] = [jobsDir(run), taskDir(run, "")].map((dir) => escape(visiblePath(dir)));
  let clean = text.replace(new RegExp(`(${jobs}/|${tasks})\\w+/?`, "g"), "");
  if (lesson?.kind === "skill") clean = clean.replaceAll(lesson.name, "…");
  return clean;
};
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
