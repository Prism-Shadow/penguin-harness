// The steps of a run as background jobs: each step has a subagent with a folder of its own, is
// started again once when it comes back without a result, and leaves a frozen result behind.
import fs from "node:fs";
import path from "node:path";
import { createJob, copyWork, passedResult, unverified } from "./jobs.mjs";
import {
  hashTree,
  randomId,
  readJson,
  readText,
  sha256,
  visiblePath,
  writeJson,
  writeText,
} from "./files.mjs";
import { lastSaid, lastWrite, readSession, toolCalls } from "./trace.mjs";

export class RunError extends Error {}

/** How often one job is started before the run gives up on it. */
const MAX_TRIES = 2;
/** A started subagent whose Trace has been silent this long is taken for lost. */
const SILENT_MS = 30 * 60 * 1000;
/** A result that passed its check this long ago and has not changed since needs no notice of the end. */
const SETTLED_MS = 5 * 60 * 1000;

export const runDir = (run) => path.join(run.scratchpad, "evolve", run.run);
export const jobsDir = (run) => path.join(run.scratchpad, "evolve", "jobs");
export const frozenDir = (run, step) => path.join(runDir(run), "frozen", step);

export const activeJob = (run, step) => run.jobs.findLast((j) => j.step === step);
export const doneJob = (run, step) => {
  const job = activeJob(run, step);
  return job?.state === "done" ? job : null;
};

/** Whether a step came to nothing as often as it is tried. */
export const givenUp = (run, step) => {
  const tries = run.jobs.filter((j) => j.step === step);
  return tries.length >= MAX_TRIES && tries.at(-1).state === "void";
};

/** Whether a step still has a job on its way. */
export const pending = (run, step) => ["issued", "started"].includes(activeJob(run, step)?.state);

/** Makes sure a step has a job that is done or on its way; false once it is given up. */
export function want(run, step, kind, spec, write) {
  const tries = run.jobs.filter((j) => j.step === step);
  const last = tries.at(-1);
  if (last && last.state !== "void") return true;
  if (tries.length >= MAX_TRIES) return false;
  const id = randomId();
  const dir = createJob(jobsDir(run), id, { kind, run: run.run, ...spec }, write);
  run.jobs.push({ id, step, kind, dir, state: "issued", issued_at: new Date().toISOString() });
  return true;
}

export function need(run, step, ...rest) {
  if (!want(run, step, ...rest)) {
    const why = run.jobs.findLast((j) => j.step === step)?.why;
    throw new RunError(`the step "${step}" failed ${MAX_TRIES} times (${why})`);
  }
}

/**
 * Whether a subagent opened what it was told to leave alone: another job's folder, the run's
 * state, or the exams kept beside the snapshots. Read off its Trace, so asking is not needed.
 */
function trespassed(run, job) {
  if (!job.session) return false;
  // What the same subagent did before this job was his own, too.
  const ids = new Set(
    run.jobs
      .filter((j) => j.id !== job.id && !(job.worker && j.worker === job.worker))
      .map((j) => j.id),
  );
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
      ([, id]) => (id ? /\W/.test(id) || ids.has(id) : deep),
    );
  });
}

/** A last message this long is a result, not a word about one. */
const LONG = 200;

/** An answer its author has only said and not written down is still his answer. */
function keepLastWords(run, job) {
  const file = path.join(job.dir, "answer.md");
  if (readText(file)?.trim()) return;
  const said = lastSaid(readSession(run.agent_dir, job.session));
  if (said.length > LONG) writeText(file, `${said}\n`);
}

/** Takes over what passed its check, and sorts out what ended without a result. */
export function collect(run) {
  for (const job of run.jobs) {
    if (job.state !== "started" && job.state !== "issued") continue;
    if (job.ended && job.kind === "work") keepLastWords(run, job);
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
      if (job.kind === "work" || job.kind === "optimize") {
        copyWork(job.dir, frozenDir(run, job.step));
        job.hash = hashTree(frozenDir(run, job.step));
      }
      if (job.kind !== "work") {
        const { result } = passed;
        if (["review", "judge", "key", "agree", "optimize"].includes(job.kind)) {
          const calls = toolCalls(readSession(run.agent_dir, job.session));
          const open = unverified(job.dir, calls);
          if (job.kind === "optimize") {
            const rows = result.added.filter((row) => row.source !== "open");
            result.never_opened = open.map((i) => rows[i].claim);
          } else result.open = open;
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
    throw new RunError(`the frozen work of ${step} was changed`);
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
  let clean = text.replace(new RegExp(`${escape(visiblePath(jobsDir(run)))}/\\w+/?`, "g"), "");
  if (lesson?.kind === "skill") clean = clean.replaceAll(lesson.name, "…");
  return clean;
};
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
