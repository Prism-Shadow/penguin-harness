// Who does the jobs. One subagent does one job: it is started when the job can be done, and goes
// home with it. Nobody is started ahead of his work, and nothing is remembered but the jobs and who
// was started for which. So what is due follows from the state alone, at every look: the jobs that
// are ready and have nobody, in a fixed order (order.mjs), as many as there are places.
import fs from "node:fs";
import path from "node:path";
import { randomId, readText, visiblePath } from "./files.mjs";
import { inOrder, isUrgent } from "./order.mjs";
import { briefOf } from "./steps.mjs";
import {
  answeredIn,
  doneNotices,
  endOf,
  lastTask,
  lastWrite,
  nothingRuns,
  readSession,
  stoppedSubagents,
  subagentCalls,
  turnEndedAt,
} from "./trace.mjs";

/** How many subagents the harness lets one conversation have at work. */
const MOST_AT_ONCE = 8;
/** So many places at most go to jobs the next score does not wait for, so that one of those finds room. */
const MOST_BESIDE = 6;
/**
 * A subagent whose Trace has been silent this long is taken for lost. In 638 recorded ones the
 * longest silence of one that was still at work was under three minutes.
 */
export const SILENT_MS = 10 * 60_000;

const crewOf = (run) => run.crew ?? [];
const jobOf = (run, w) => run.jobs.find((j) => j.id === w.job);
/** Those who take a place; `over` is set as soon as one's own Trace shows its end. */
const alive = (run) => crewOf(run).filter((w) => !w.over);
/** The same without those who were asked for and have not been seen yet. */
export const working = (run) => alive(run).filter((w) => w.subagent);

/** The subagents whose end the main Session has not been told yet. */
export const atWork = (run) => crewOf(run).filter((w) => w.subagent && !w.told);
/** What the main Agent has to do about those who still work on a run that is over. */
export function leaveOff(run) {
  // The notices nobody waits for any more join the turn, behind what it is asked for.
  const aside =
    atWork(run).length > 0
      ? "Notices of the run's subagents may stand below; there is nothing to do or to say about them. "
      : "";
  const left = atWork(run).filter((w) => !w.over || w.lost);
  return left.length === 0
    ? aside
    : `${aside}First stop the run's subagents that still work: call input_subagent once for each of these, with \`abort: true\` and no prompt, all in one go: ${left.map((w) => w.subagent).join(", ")}. `;
}

// ---------------------------------------------------------------- who is started

/** How long a job rests after its start was refused, by how often that was so. */
const RESTS_S = [30, 60, 120, 240];
/** The same after the main Agent did not make the call: most often it had something else in mind once. */
const SKIPPED_S = [0, 30, 60, 120, 240];
/** After the requests of whoever had the job before failed, the next one waits as after a refusal. */
function afterOutage(run, job) {
  const before = run.jobs.filter((j) => j.step === job.step && j.offline);
  if (before.length === 0) return 0;
  const rest = RESTS_S[Math.min(before.length, RESTS_S.length) - 1];
  return Date.parse(before.at(-1).offline) + 1000 * rest;
}
/** When a job may be given out, in ms. A place that has become free is worth another try at once. */
export function dueAt(run, job) {
  const last = job.refusals?.at(-1);
  if (!last) return afterOutage(run, job);
  const at = Date.parse(last.at);
  if (last.room && crewOf(run).some((w) => Date.parse(w.home_at) > at)) return 0;
  const rests = last.skipped ? SKIPPED_S : RESTS_S;
  return at + 1000 * rests[Math.min(job.refusals.length, rests.length) - 1];
}

/** The jobs that wait for somebody. */
export const unstaffed = (run) =>
  run.jobs.filter((j) => j.state === "issued" && !alive(run).some((w) => w.job === j.id));

/** Has somebody asked for as many of the jobs that are ready as there are places; returns them. */
export function hire(run) {
  run.crew ??= [];
  const now = Date.now();
  let free = MOST_AT_ONCE - alive(run).length;
  let beside = MOST_BESIDE - alive(run).filter((w) => !isUrgent(run, w.for)).length;
  const hired = [];
  for (const job of inOrder(run, unstaffed(run))) {
    if (free <= 0) break;
    if (dueAt(run, job) > now) continue;
    const urgent = isUrgent(run, job.step);
    if (!urgent && beside <= 0) continue;
    free -= 1;
    if (!urgent) beside -= 1;
    const w = {
      id: randomId(),
      job: job.id,
      for: job.step,
      brief: visiblePath(briefOf(run, job)),
      state: "called",
      at: new Date(now).toISOString(),
      // The calls for this job that stand in the Trace already: refused ones.
      before: job.calls ?? 0,
    };
    run.crew.push(w);
    hired.push(w);
  }
  return hired;
}

// ---------------------------------------------------------------- following it

const NO_ROOM = /too many background subagents/;
const BY_USER = /^Tool call denied by user/;
const now = () => new Date().toISOString();

/** A start that came to nothing. The job stays as it is, and is given out again a little later. */
function notStarted(run, w, why) {
  const at = now();
  Object.assign(w, { over: true, told: true, state: "refused", why });
  if (BY_USER.test(why)) run.denied = true;
  const job = jobOf(run, w);
  if (job) (job.refusals ??= []).push({ at, why, ...(NO_ROOM.test(why) ? { room: true } : {}) });
}

/** What became of those the last turn was asked to start; that turn is over by now. */
function answered(run, records, cut) {
  const called = crewOf(run).filter((w) => w.state === "called");
  if (called.length === 0) return;
  const calls = subagentCalls(records);
  const found = called.map((w) => {
    const mine = calls.filter((c) => c.prompt.includes(path.dirname(w.brief)));
    const job = jobOf(run, w);
    if (job) job.calls = mine.length;
    return { w, job, call: mine.slice(w.before).at(-1) };
  });
  // A model that makes one call after the other is slow, and one that was out of reach or went with
  // the server was never asked: neither has refused anything.
  const some = cut || run.unreached || found.some(({ call }) => call?.session);
  for (const { w, job, call } of found) {
    if (!call || (cut && !call.session)) {
      Object.assign(w, { over: true, told: true, state: "skipped" });
      if (job && !some)
        (job.refusals ??= []).push({ at: now(), why: "it was not started", skipped: true });
      continue;
    }
    if (!call.session) {
      notStarted(run, w, call.why || "the call was cut off");
      continue;
    }
    Object.assign(w, { state: "started", session: call.session, subagent: call.id });
    if (job) {
      Object.assign(job, {
        ...(job.state === "issued" ? { state: "started" } : {}),
        session: w.session,
        subagent: w.subagent,
        started_at: w.at,
      });
      retold(run, job, call.said);
    }
    if (call.ended) wentHome(run, w, { told: true });
  }
}

function wentHome(run, w, more = {}) {
  Object.assign(w, { over: true, home_at: w.home_at ?? now(), ...more });
  const job = jobOf(run, w);
  if (!job || job.ended) return;
  job.ended = true;
  cutShort(run, w, job);
}
/** Notes on his job when he did not end his last turn himself: the model, the server or the user did. */
function cutShort(run, w, job) {
  const task = lastTaskOf(run, w);
  const end = endOf(task);
  if (end === "completed") return;
  job.cut = true;
  if (end === "outage")
    Object.assign(job, {
      offline: w.home_at ?? now(),
      answered_at: answeredIn(task).at(-1)?.timestamp,
    });
  if (end === "shutdown") job.away = true;
}
const lastTaskOf = (run, w) => lastTask(readSession(run.agent_dir, w.session));

/**
 * What the main Session's Trace says: who was started, who was refused, whose end was reported.
 * `cut` is whether the turn that was to start them was broken off.
 */
export function observe(run, records, cut = false) {
  answered(run, records, cut);
  const notices = doneNotices(records);
  const stopped = stoppedSubagents(records);
  for (const w of atWork(run)) {
    const notice = notices.findLast((n) => n.id === w.subagent);
    // The user wants no more of it, and the main Agent has seen to that without the stop command.
    if (notice?.status === "stopped" || stopped.includes(w.subagent)) w.stopped = true;
    if (notice || w.stopped) wentHome(run, w, { told: true });
  }
}

/** Words longer than this are not copied by a model: the subagent reads them in their file. */
const COPIED = 4000;
/** The user's words with what belongs to them, when they are short enough to be the message itself. */
export function wordsIn(file) {
  const text = readText(file)?.trim();
  return text && text.length <= COPIED ? text : null;
}
/** The user's words have to reach whoever does the task as he wrote them; if not, he reads them himself. */
function retold(run, job, prompt) {
  if (job.kind !== "work" || job.state !== "started" || !prompt) return;
  const flat = (text) => (text ?? "").replace(/\s+/g, "");
  const file = briefOf(run, job);
  if (prompt.includes(visiblePath(file))) return;
  if (flat(prompt).includes(flat(readText(file)))) return;
  run.by_file = true;
  Object.assign(job, { state: "void", why: "was given other words than the user's" });
}

/** When a subagent last gave a sign, in ms; before that, when it was started or the run was woken. */
export const lastSignOf = (run, w) =>
  Math.max(lastWrite(run.agent_dir, w.session), Date.parse(w.at), Date.parse(run.awake_from) || 0);

/**
 * What the subagents' own Traces say, before the main Session hears of their ends: whose turn ended
 * with nothing left running is home, and who has given no sign for long will never be.
 */
export function follow(run) {
  for (const w of working(run)) {
    const turnOver = turnEndedAt(run.agent_dir, w.session) > 0;
    // Nothing outlives the server either.
    if (
      turnOver &&
      (nothingRuns(run.agent_dir, w.session) || endOf(lastTaskOf(run, w)) === "shutdown")
    ) {
      wentHome(run, w);
      continue;
    }
    const job = jobOf(run, w);
    // Something it left running keeps it there, but its work is handed in.
    if (turnOver && job && fs.existsSync(path.join(job.dir, "passed.json"))) {
      job.ended = true;
      cutShort(run, w, job);
    }
    if (Date.now() - lastSignOf(run, w) <= SILENT_MS) continue;
    // Whoever was at work while the server was down went with it; that says nothing about the job.
    const away = Date.parse(w.at) < Date.parse(run.awake_from);
    Object.assign(w, { over: true, lost: true, home_at: now(), ...(away ? { away } : {}) });
    if (job?.state === "started")
      Object.assign(job, {
        [turnOver ? "ended" : "silent"]: true,
        ...(away ? { away, cut: !turnOver } : {}),
      });
    if (job?.ended) cutShort(run, w, job);
  }
}

// ---------------------------------------------------------------- whose end is heard of when

/**
 * Every end is put to the hook on its own and before the model, as the harness's `hold_notices`
 * answer: where it makes nothing due, no request is spent on it. That holds behind the end of a run
 * as well, for those who come home late.
 */
export function holdOf(run) {
  const holds = atWork(run).map(({ subagent }) => ({ notices: [subagent], until: [subagent] }));
  return holds.length > 0 ? { hold_notices: holds } : {};
}
