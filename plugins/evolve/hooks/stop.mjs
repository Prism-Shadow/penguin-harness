#!/usr/bin/env node
// Self-Evolution Mode's stop hook: after every Task, when a subagent has ended, and when the time it
// asked for is over, it takes the run a step further. It then does one thing: stop subagents that
// are no longer needed, start one that is due, or have the user told something.
//
// stdin:  { "hook": "stop", "session_id", "trace_path", "notices": true when asked before the
//           model, "wake": true when asked because the time is over }
// stdout: nothing without a run; otherwise the harness's stop hook answer (core, stop-hook.ts).
import path from "node:path";
import { callFor } from "./briefs.mjs";
import { readInput } from "./files.mjs";
import { enter } from "./lock.mjs";
import { leftOut, openingText, takeNews, tellsCard, untell, withoutCard } from "./report.mjs";
import {
  advance,
  collect,
  endRun,
  freezeFirst,
  jobDir,
  live,
  loadRun,
  lose,
  nextJob,
  passOf,
  placesOf,
  saveRun,
} from "./run.mjs";
import {
  doneNotices,
  endOf,
  harnessTexts,
  hasOpenWork,
  lastSaid,
  lastTask,
  readSession,
  readTrace,
  toolCalls,
} from "./trace.mjs";
import { changedFiles } from "./work.mjs";

/** How long until the next look when nothing ends before; twenty in a row are as long as a run lasts. */
const LOOK_S = 180;
const SOON_S = 30;
/** A quick check is over in three minutes, and so is the wait for one that is late. */
const CHECK_LOOK_S = 60;
const WORDS =
  "make it your message to him, word for word to its last line, with nothing before or after it";
const CARD =
  ". The block `<Evolution … />` is part of it: the app draws it as the card on which he sees the result";
/** More than a main Agent writes after the opening when it ends its turn: it did the task at once. */
const WORDY = 300;
/** So often is the main Agent asked for the same thing before the run goes on without it. */
const ASKS = 2;
/** So often is a model that does not answer tried again, over about twenty minutes. */
const FAILURES = 10;
const OURS = "Self-evolution:";

const input = readInput();
if (!input.session_id || !input.trace_path) process.exit(0);
const records = readTrace(input.trace_path);
const state = records.find((r) => r?.type === "session_meta" && !r.origin?.length)?.payload
  ?.agent_state;
if (typeof state !== "string") process.exit(0);
const agentDir = path.dirname(state);
const scratchpad = path.join(agentDir, "scratchpad", String(input.session_id));
if (!loadRun(scratchpad)) process.exit(0);
enter(scratchpad);
const run = loadRun(scratchpad);
const asked = input.notices === true || input.wake === true;
const over = () => run.status !== "running";

const look = passOf(run).kind === "check" ? CHECK_LOOK_S : LOOK_S;
function answer(result = {}, wake = over() ? 0 : look) {
  saveRun(run);
  const holds = run.jobs
    .filter((j) => j.subagent && !j.home)
    .map(({ subagent }) => ({ notices: [subagent], until: [subagent] }));
  const full = {
    ...(input.notices && !result.decision ? { decision: "stop" } : {}),
    ...result,
    ...(holds.length > 0 ? { hold_notices: holds } : {}),
    ...(wake ? { wake_after_s: wake } : {}),
  };
  if (Object.keys(full).length > 0) process.stdout.write(`${JSON.stringify(full)}\n`);
  process.exit(0);
}
const goOn = (text, more = {}) =>
  answer({ decision: "continue", input: `${OURS} ${text}`, reason: run.status, ...more });

const startJob = (job) =>
  goOn(
    `call run_subagent once with exactly these arguments, and write nothing. You are called again when something is due.\n${JSON.stringify(callFor(run, job))}`,
    { calls_only: true, subagent_workspace: path.join(jobDir(run, job), "work") },
  );

const unanswered = (end) => end === "failed" || end === "shutdown";
/** What became of the subagent the last turn was to start. */
function started(session, end) {
  for (const job of run.jobs.filter((j) => j.state === "called")) {
    const call = toolCalls(session).findLast(
      (c) => c.name === "run_subagent" && c.args.includes(job.id),
    );
    const [, subagent] = /subagent_id ([\w-]+)/.exec(call?.output ?? "") ?? [];
    const [, id] = /Session ID: ([\w.-]*[\w-])/.exec(call?.output ?? "") ?? [];
    if (subagent && id) Object.assign(job, { state: "started", subagent, session: id });
    else if (/^Tool call denied by user/.test(call?.output ?? "")) endRun(run, "stopped", "user");
    else if (unanswered(end)) job.state = "due";
    else {
      job.refused = (job.refused ?? 0) + 1;
      if (job.refused > 5) lose(job, "it could not be started");
      else
        Object.assign(job, {
          state: "due",
          not_before: new Date(Date.now() + 1000 * SOON_S * (job.refused - 1)).toISOString(),
        });
    }
  }
}

/** Whose end the harness has reported. */
function cameHome(session) {
  const over = doneNotices(session);
  for (const job of run.jobs.filter((j) => j.subagent && !j.home && over.has(j.subagent))) {
    job.home = true;
    if (job.state !== "started") continue;
    // The user stopped it by hand: he wants no more of the run.
    if (over.get(job.subagent) === "stopped") return endRun(run, "stopped", "user");
    // What a model that failed left behind is half done: it is neither graded nor handed on.
    if (over.get(job.subagent) === "failed") lose(job, "model");
    else collect(run, job);
  }
}

/**
 * Up to the first version. The main Agent ends its turn after `begin` with a sentence on what it
 * is going to make (asked for none, it wrote one of its own or did not stop), starts those whose work must
 * not know of a first version, and is then told to do the task: its answer to that is the first
 * version. If it did the task at once, that is the first version, and the others start behind it.
 */
function firstVersion(task, end) {
  // A start that failed with the model is tried again; otherwise only the end of a turn counts here.
  if (asked && !(input.wake && run.unreached && !run.told_first)) return answer();
  const words = lastSaid(task);
  const dropped = () => {
    endRun(run, "dropped", end);
    return answer();
  };
  if (end === "aborted" || (end !== "completed" && run.told_first)) return dropped();
  if (end !== "completed") return;
  const { origin } = placesOf(run, passOf(run));
  const early =
    !run.told_first &&
    run.jobs.every((j) => j.state === "due") &&
    (words.split(openingText(run.language)).pop().length > WORDY ||
      changedFiles(run.workspace, origin).length > 0);
  if (!run.told_first && !early) {
    const job = nextJob(run);
    if (job) return startJob(job);
    run.told_first = true;
    return goOn(
      "now do what the user asked in his message, and answer him as you always do. Say nothing about this line or about the subagents.",
    );
  }
  if (hasOpenWork(records, new Set(run.jobs.map((j) => j.subagent)))) return answer();
  if (!words) return dropped();
  freezeFirst(run, words);
}

const task = lastTask(records);
const end = asked ? "completed" : endOf(task);
if (over() && run.reported && live(run).length === 0) process.exit(0);
const session = readSession(agentDir, run.session);
started(session, end);
cameHome(session);
if (!over() && !run.first_at) firstVersion(task, end);
const ours = !asked && harnessTexts(task).some((text) => text.startsWith(OURS));
if (end === "aborted" && ours && !over()) endRun(run, "stopped", "user");
if (end === "aborted") {
  delete run.telling;
  answer();
}
if (unanswered(end)) {
  untell(run);
  if (run.pending && run.asks) run.asks -= 1;
  run.unreached = (run.unreached ?? 0) + 1;
  if (run.unreached > FAILURES) {
    // He hears of it behind his next message, when the model answers again.
    if (!over()) endRun(run, "failed", "model");
    answer({}, 0);
  }
  answer({}, SOON_S * Math.min(run.unreached, 5));
}
if (!asked) {
  delete run.unreached;
  delete run.telling;
}
if (!asked && ours && !run.pending && run.must) {
  run.must = leftOut(run, lastSaid(task));
  run.repeats = (run.repeats ?? 0) + 1;
  const card = run.must.some((part) => part.startsWith("<Evolution"));
  if (run.must.length > 0 && run.repeats <= ASKS)
    goOn(
      `your message left out the part below, so he does not see it. Send it to him now, word for word, with nothing before or after it${card ? CARD : ""}.\n\n${run.must.join("\n\n")}`,
    );
  delete run.must;
  delete run.repeats;
}
advance(run, input.wake === true);

const leave = run.jobs.filter((j) => j.subagent && !j.home && (over() || j.leave));
if (leave.length > 0) {
  for (const job of leave) {
    job.home = true;
    if (job.state === "started") lose(job, "not needed");
  }
  goOn(
    `these subagents are no longer needed. Call input_subagent once for each, with \`abort: true\` and no prompt, and write nothing: ${leave.map((j) => j.subagent).join(", ")}.`,
    { calls_only: true },
  );
}
const job = over() ? null : nextJob(run);
if (job) startJob(job);

// A stopped run was answered when it was stopped; a user who pressed the button needs no word.
if (run.status === "stopped") {
  run.tell = [];
  delete run.pending;
}
if (run.pending) {
  run.asks = run.asked_for === run.pending ? run.asks + 1 : 1;
  run.asked_for = run.pending;
  // What changes his files or the Agent goes through the main Agent's command, and so by his approval.
  if (run.asks <= ASKS)
    goOn(
      `there is news for the user. Run \`${run.command} take\`; what it prints, ${WORDS}${tellsCard(run) ? CARD : ""}.`,
    );
  if (run.pending === "deliver") passOf(run).delivered = { declined: true };
  else endRun(run, "done", "declined", "rolled_back");
  delete run.pending;
  run.tell = [...new Set(run.tell)];
}
const { mistakes = [] } = passOf(run);
if (mistakes.length > 0 && !run.told?.length) {
  run.told = run.telling = ["mistakes"];
  run.tell = [];
  const list = mistakes.map((m) => `- ${m.what} Right: ${m.right} Proof: ${m.proof}`).join("\n");
  goOn(
    `somebody else looked through your result for mistakes and names those below. Check each by its proof. Put right what is proven, where it stands, and leave the rest. Then write to the user, who has seen nothing of this: in one or two sentences that somebody else has looked it over, what was wrong, and how it reads now, or that nothing was. Repeat the rest only if it is a text that he will use as it stands, such as a letter.\n\n${withoutCard(list)}`,
  );
}
if (run.tell.length > 0) {
  const words = `${WORDS}${tellsCard(run) ? CARD : ""}`;
  const text = takeNews(run);
  goOn(`there is news for the user. It stands below; ${words}.\n\n${text}`);
}
if (!over() || run.reported) answer();
run.reported = true;
const { from, to } = run.agent ?? {};
answer({
  decision: "stop",
  reason: run.outcome ?? run.status,
  output: {
    run: run.run,
    status: run.status,
    ...(run.outcome ? { outcome: run.outcome } : {}),
    ...(run.agent ? { from, to } : {}),
    minutes: run.used?.minutes ?? 0,
    tokens: run.used?.tokens ?? 0,
    subagents: run.jobs.filter((j) => j.session).length,
  },
});
