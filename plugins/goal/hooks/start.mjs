#!/usr/bin/env node
// Starts a goal — the plugin's user_prompt hook: writes the Session's GOAL.json and prints
// the round-1 protocol message as the prompt's expansion context. The manifest marks it
// `trigger: "host"`: it runs when the host starts a goal, never on an ordinary prompt.
//
// stdin:  { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "prompt",
//           "budget", "persistent", "time_limit" }
//         prompt = the user's text with leading marker blocks stripped (the objective later
//         rounds restate and the file records); budget = tokens for the whole goal, -1 or
//         absent = none; persistent = true starts a persistent goal (PRFC-0032), which may
//         also carry time_limit = seconds until its deadline.
// stdout: { "context": "<round-1 protocol message>" } — the host sends it right AFTER the
//         user's own message (and any images), stamped `sender: "harness"`; the protocol
//         text points back at that message as the objective.
//
// The host runs this when a user submits the prompt that starts a goal (the harness server
// does so for the `goal` field of POST /tasks); the stop hook (stop.mjs) drives every
// later round.
//
// The same flow carries what the host has to tell a persistent goal between its Tasks and
// during them, told apart by `action` (absent = start). None but "ended" does anything to a
// Session without a live persistent goal.
//
// Between Tasks:
//   "wake"    — a Task is about to start on a resting goal. `cause` says why (`report`, `lost`,
//               `user`, `deadline`), `prompt` is the text of the user's message if one is what
//               starts it, `background_work` is the Session's live background work (JSON) and
//               `reports_pending` whether reports are queued. The answer's `context` is the
//               goal's message for that Task; none = the goal ended and the Task runs as an
//               ordinary one.
//   "cancel"  — the user stopped the goal: it ends as `cancelled`; no context.
//   "abandon" — the run that carried the goal is gone without a word (the server crashed): it
//               ends as `aborted`; no context.
//   "ended"   — a Task is about to start after the goal has ended. `context` says so, once; none
//               = it was said, or the goal is complete. It is said again, in full, when the Task
//               that carried it broke off and its context has been replaced since.
//               `background_work` as for "wake", and `retried` when the Task is the goal's
//               unfinished turn, which the user sends again.
// While its Task runs (the record alone is written — GOAL.json may be under the model's hands):
//   "limit"   — a limit was reached: `limit` is `time` or `budget`. `context` tells the Task to
//               wrap up; none = the model has ended the goal itself, and still knows of it.
//   "cut_off" — the host is about to stop a Task that went on past its wrap-up for `limit`; no
//               context.
//   "restate" — the context was compacted. `context` is the goal again.
//   With "limit" and "restate", `tokens_used` is what the goal has used by now, this Task included,
//   and `background_work` is as for "wake". Both take in the user's messages of this Task.
import path from "node:path";
import {
  GOAL_FILE,
  readInput,
  readTrace,
  roundMessage as goalRoundMessage,
  writeGoal,
} from "./lib.mjs";
import {
  backgroundWorkOf,
  endGoal,
  forgotten,
  readTaskRecords,
  recordUpdates,
  tellTask,
  unansweredEnding,
  wake,
} from "./persistent.mjs";
import { endedMessage, roundMessage } from "./persistent-messages.mjs";
import {
  dropRecord,
  newRecord,
  readAskedStatus,
  readRecord,
  saveBetweenTasks,
  saveRecord,
  silentTimes,
} from "./record.mjs";

const input = readInput();
const scratchpadDir = String(input.scratchpad_dir || "");
const action = typeof input.action === "string" ? input.action : "start";
const objective = String(input.prompt || "").trim();
if (!scratchpadDir || (action === "start" && !objective)) {
  process.stderr.write("start.mjs: scratchpad_dir and a non-empty prompt are required\n");
  process.exit(1);
}
const goalFile = path.join(scratchpadDir, GOAL_FILE);
const tracePath = String(input.trace_path || "");
/** The records of the Session's current context, in which it may have forgotten the goal. */
const latestRecords = () => (tracePath ? readTrace(tracePath) : []);
/** Those of its latest Task: the one that runs, or the last one. */
const latestTask = (records) => readTaskRecords(tracePath, String(input.session_id || ""), records);
const now = new Date();
const answer = (context) => process.stdout.write(`${JSON.stringify(context ? { context } : {})}\n`);

if (action === "start") {
  const budget = Number.isFinite(input.budget) && input.budget > 0 ? Math.round(input.budget) : -1;
  const silent = silentTimes(scratchpadDir, now);
  if (input.persistent === true) {
    const timeLimitS =
      Number.isFinite(input.time_limit) && input.time_limit > 0 ? Math.round(input.time_limit) : 0;
    const goal = newRecord({ objective, budget, timeLimitS, now, silent });
    saveBetweenTasks(scratchpadDir, goal);
    answer(roundMessage(goal, goalFile, now, { firstRound: true }));
  } else {
    dropRecord(scratchpadDir, silent);
    const goal = { objective, status: "active", budget, round: 1, tokens_used: 0 };
    writeGoal(goalFile, goal);
    answer(goalRoundMessage(goal, goalFile, { firstRound: true }));
  }
} else {
  const goal = readRecord(scratchpadDir);
  if (goal === null || goal === "broken") answer("");
  else if (goal.ended) answer(action === "ended" ? tellEnding(goal) : "");
  else answer(tell(goal));
}

/** The word that a goal is over that ended short of `complete`; null when there is none to give, or the model has it. */
function tellEnding(goal) {
  const records = latestRecords();
  const lost = forgotten(records);
  if (goal.status === "complete" || (goal.told && !(lost && unansweredEnding(records))))
    return null;
  goal.told = true;
  saveRecord(scratchpadDir, goal);
  return endedMessage(goal, {
    forgotten: lost,
    running: backgroundWorkOf(input.background_work),
    retried: input.retried === true,
  });
}

/** Does what `action` says to a live persistent goal and returns the message for the model, if any. */
function tell(goal) {
  const used = Number.isFinite(input.tokens_used) ? input.tokens_used : goal.tokens_used;
  switch (action) {
    case "wake": {
      if (goal.status !== "resting") return null;
      const records = latestRecords();
      const message = wake(goal, goalFile, now, {
        cause: ["report", "lost", "deadline"].includes(input.cause) ? input.cause : "user",
        text: objective,
        work: backgroundWorkOf(input.background_work),
        reportsPending: input.reports_pending === true,
        records,
        taskRecords: latestTask(records),
      });
      saveBetweenTasks(scratchpadDir, goal);
      return message;
    }
    case "cancel":
    case "abandon":
      recordUpdates(goal, latestTask(latestRecords()));
      endGoal(goal, action === "cancel" ? "cancelled" : "aborted", now);
      saveBetweenTasks(scratchpadDir, goal);
      return null;
    case "limit":
    case "restate": {
      const message = tellTask(goal, goalFile, now, used, {
        limit: action === "restate" ? null : input.limit === "budget" ? "budget" : "time",
        taskRecords: latestTask(latestRecords()),
        work: backgroundWorkOf(input.background_work),
        asked: readAskedStatus(scratchpadDir),
      });
      saveRecord(scratchpadDir, goal);
      return message;
    }
    case "cut_off":
      goal.cut_off = true;
      // Never told of the limit, if the script failed then: the ending is the limit's all the same.
      goal.wrap_up ??= input.limit === "budget" ? "budget" : "time";
      saveRecord(scratchpadDir, goal);
      return null;
    default:
      return null;
  }
}
