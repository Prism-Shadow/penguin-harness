#!/usr/bin/env node
// Starts a goal — the plugin's user_prompt hook: writes the Session's GOAL.json and prints
// the round-1 protocol message as the prompt's expansion context. The manifest marks it
// `trigger: "host"`: it runs when the host starts a goal, never on an ordinary prompt.
//
// stdin:  { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "prompt",
//           "budget", "persistent", "time_limit" }
//         prompt = the user's text with leading marker blocks stripped (the objective later
//         rounds restate and the file records); budget = tokens for the whole goal, -1 or
//         absent = none; persistent = true starts a persistent goal (PRFC-0016), which may
//         also carry time_limit = seconds until its deadline.
// stdout: { "context": "<round-1 protocol message>" } — the host sends it right AFTER the
//         user's own message (and any images), stamped `sender: "harness"`; the protocol
//         text points back at that message as the objective.
//
// The host runs this when a user submits the prompt that starts a goal (the harness server
// does so for the `goal` field of POST /tasks); the stop hook (stop.mjs) drives every
// later round.
//
// The same flow carries the host's two other actions on a persistent goal, told apart by
// `action` (absent = start):
//   "wake"   — a Task is about to start on a Session whose goal rests. `cause` says why
//              (`report`, `user`, `deadline`), `prompt` is the user's text for `user`,
//              `report_ids` names the reports the Task carries ("kind:id,…"),
//              `background_work` is the Session's live background work (JSON) and
//              `reports_pending` whether reports are queued. The answer's `context` is the
//              goal's message for that Task; none = the goal has nothing to add (it ended, or
//              the report was already consumed).
//   "cancel" — the user stopped the goal while it rests: it ends as `cancelled`; no context.
// Neither does anything to a goal that is not a live persistent goal.
import path from "node:path";
import { GOAL_FILE, readGoal, readInput, roundMessage, writeGoal } from "./lib.mjs";
import {
  backgroundWorkOf,
  isLivePersistent,
  isResting,
  newPersistentFields,
  persistentRoundMessage,
  wakePersistent,
} from "./persistent.mjs";

const input = readInput();
const scratchpadDir = String(input.scratchpad_dir || "");
const action = typeof input.action === "string" ? input.action : "start";
if (!scratchpadDir) {
  process.stderr.write("start.mjs: scratchpad_dir and a non-empty prompt are required\n");
  process.exit(1);
}
const goalFile = path.join(scratchpadDir, GOAL_FILE);
const answer = (context) => process.stdout.write(`${JSON.stringify(context ? { context } : {})}\n`);

if (action === "wake") {
  const goal = readGoal(goalFile);
  if (!isResting(goal)) {
    answer("");
    process.exit(0);
  }
  const cause = input.cause === "report" || input.cause === "deadline" ? input.cause : "user";
  const woke = wakePersistent(goal, goalFile, new Date(), {
    cause,
    text: String(input.prompt || "").trim(),
    reportIds: String(input.report_ids || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
    backgroundWork: backgroundWorkOf(input.background_work),
    reportsPending: input.reports_pending === true,
  });
  writeGoal(goalFile, woke.goal);
  answer(woke.context);
  process.exit(0);
}

if (action === "cancel") {
  const goal = readGoal(goalFile);
  if (isLivePersistent(goal)) {
    goal.status = "cancelled";
    goal.ended = true;
    goal.awaiting = [];
    writeGoal(goalFile, goal);
  }
  answer("");
  process.exit(0);
}

const objective = String(input.prompt || "").trim();
if (!objective) {
  process.stderr.write("start.mjs: scratchpad_dir and a non-empty prompt are required\n");
  process.exit(1);
}
const budget = Number.isFinite(input.budget) && input.budget > 0 ? Math.round(input.budget) : -1;
if (input.persistent === true) {
  const now = new Date();
  const timeLimit =
    Number.isFinite(input.time_limit) && input.time_limit > 0 ? Math.round(input.time_limit) : 0;
  const goal = {
    objective,
    status: "active",
    budget,
    round: 1,
    tokens_used: 0,
    ...newPersistentFields(now, timeLimit),
  };
  writeGoal(goalFile, goal);
  answer(persistentRoundMessage(goal, goalFile, now, { firstRound: true }));
  process.exit(0);
}
const goal = { objective, status: "active", budget, round: 1, tokens_used: 0 };
writeGoal(goalFile, goal);
process.stdout.write(
  `${JSON.stringify({ context: roundMessage(goal, goalFile, { firstRound: true }) })}\n`,
);
