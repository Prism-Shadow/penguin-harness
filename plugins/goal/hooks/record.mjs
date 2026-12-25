// What the harness keeps of a persistent goal (PRFC-0032), apart from the file the model edits.
// Plain Node, builtins only, like lib.mjs.
//
// Two files sit side by side in the Session's scratchpad:
//   GOAL.record.json — the goal's record: the objective, the user's updates, the clock, the
//                      limits, the state. Only these scripts write it.
//   GOAL.json        — the model's channel: the state as each message shows it, of which the
//                      model edits `status` and nothing else.
// Everything but `status` is read from the record, so an edit that drops a field, rewrites the
// file or leaves it unparseable costs the goal nothing. GOAL.json is written only between
// Tasks, when no tool call of the model's can be editing it; what a running Task adds goes to
// the record alone.
import fs from "node:fs";
import path from "node:path";
import { GOAL_FILE, writeGoal } from "./lib.mjs";

/** The record's name inside the Session's scratchpad directory, beside GOAL.json. */
export const RECORD_FILE = "GOAL.record.json";

const str = (v, d = null) => (typeof v === "string" ? v : d);
const num = (v, d) => (Number.isFinite(v) ? v : d);
const list = (v) => (Array.isArray(v) ? v : []);
/** Stretches of time; one that is still open has no `to`. */
const times = (v) =>
  list(v)
    .filter((span) => span && typeof span.from === "string")
    .map((span) => ({ from: span.from, to: str(span.to) }));

/** A new persistent goal's record; `timeLimitS` > 0 fixes the deadline now, and `silent` is what silentTimes says. */
export function newRecord({ objective, budget, timeLimitS, now, silent }) {
  return {
    persistent: true,
    objective,
    status: "active",
    budget,
    round: 1,
    tokens_used: 0,
    started_at: now.toISOString(),
    deadline: timeLimitS > 0 ? new Date(now.getTime() + timeLimitS * 1000).toISOString() : null,
    updates: [],
    awaiting: [],
    own: [{ from: now.toISOString(), to: null }],
    silent,
    idle_rounds: 0,
  };
}

/** Whether GOAL.json is a persistent goal's that has not ended (see modelView). */
function namesLiveGoal(scratchpadDir) {
  const file = readGoalFile(scratchpadDir);
  return file !== null && file.persistent === true && file.ended !== true;
}

/**
 * Reads a Session's record: null when it holds none of a persistent goal's, `"broken"` when it
 * does not parse — or is gone from under a goal whose GOAL.json is still there. Neither can go
 * on: the objective and the updates are only in the record.
 */
export function readRecord(scratchpadDir) {
  let raw;
  try {
    raw = fs.readFileSync(path.join(scratchpadDir, RECORD_FILE), "utf8");
  } catch {
    return namesLiveGoal(scratchpadDir) ? "broken" : null;
  }
  let r;
  try {
    r = JSON.parse(raw);
  } catch {
    return "broken";
  }
  if (r?.persistent === false) return null;
  if (r === null || typeof r !== "object" || r.persistent !== true) return "broken";
  const own = times(r.own);
  return {
    persistent: true,
    objective: str(r.objective, ""),
    status: str(r.status, "active"),
    budget: num(r.budget, -1),
    round: num(r.round, 1),
    tokens_used: num(r.tokens_used, 0),
    started_at: str(r.started_at, new Date().toISOString()),
    deadline: str(r.deadline),
    updates: list(r.updates)
      .filter((u) => u && typeof u.text === "string")
      .map((u) => ({ at: str(u.at, ""), text: u.text })),
    awaiting: list(r.awaiting)
      .filter((w) => w && typeof w.id === "string")
      .map((w) => ({
        kind: w.kind === "subagent" ? "subagent" : "command",
        id: w.id,
        label: str(w.label, w.id),
      })),
    // When the background work that is the goal's own was started: since it began, but not while
    // the Session was answering somebody else's message, such as a schedule's prompt.
    own: own.length > 0 ? own : [{ from: str(r.started_at, ""), to: str(r.ended_at) }],
    // The same of the goals before it (see silentTimes).
    silent: times(r.silent),
    idle_rounds: num(r.idle_rounds, 0),
    ...(r.wrap_up === "time" || r.wrap_up === "budget" ? { wrap_up: r.wrap_up } : {}),
    ...(r.cut_off === true ? { cut_off: true } : {}),
    ...(r.ended === true ? { ended: true, ended_at: str(r.ended_at, "") } : {}),
    ...(r.told === true ? { told: true } : {}),
  };
}

/** The state as the model sees it: the whole content of GOAL.json, and what every message quotes. */
export function modelView(record) {
  return {
    status: record.status,
    persistent: true,
    round: record.round,
    tokens_used: record.tokens_used,
    budget: record.budget,
    started_at: record.started_at,
    deadline: record.deadline,
    // In a round it is empty, and would read as if nothing ran in the background.
    ...(record.status === "resting" ? { awaiting: record.awaiting } : {}),
    ...(record.ended ? { ended: true } : {}),
  };
}

/** GOAL.json as an object; null when it is missing or does not parse as one. */
function readGoalFile(scratchpadDir) {
  try {
    const file = JSON.parse(fs.readFileSync(path.join(scratchpadDir, GOAL_FILE), "utf8"));
    return file !== null && typeof file === "object" ? file : null;
  } catch {
    return null;
  }
}

/** The `status` the model left in GOAL.json; null when the file cannot be read or holds none. */
export const readAskedStatus = (scratchpadDir) => str(readGoalFile(scratchpadDir)?.status);

/** Writes the record alone: what a running Task adds to the goal. */
export function saveRecord(scratchpadDir, record) {
  writeGoal(path.join(scratchpadDir, RECORD_FILE), record);
}

/** Writes the record and the model's file from it: between Tasks only. */
export function saveBetweenTasks(scratchpadDir, record) {
  saveRecord(scratchpadDir, record);
  writeGoal(path.join(scratchpadDir, GOAL_FILE), modelView(record));
}

/**
 * When the work was started that has fallen silent with the goals before the one that starts now,
 * the live one it takes the place of included. Kept from record to record: a server that restarts
 * would bring back the report of a subagent among it, and nothing else says that it must not.
 */
export function silentTimes(scratchpadDir, now) {
  let r;
  try {
    r = JSON.parse(fs.readFileSync(path.join(scratchpadDir, RECORD_FILE), "utf8"));
  } catch {
    return [];
  }
  const until = str(r?.ended_at) ?? now.toISOString();
  const own = r?.persistent === true ? times(r.own) : [];
  return [...times(r?.silent), ...own].map(({ from, to }) => ({
    from,
    to: to ?? until,
  }));
}

/** Drops the record of an earlier persistent goal, all but what silentTimes says: a goal that is not persistent starts here. */
export function dropRecord(scratchpadDir, silent) {
  const file = path.join(scratchpadDir, RECORD_FILE);
  if (silent.length > 0) writeGoal(file, { persistent: false, silent });
  else fs.rmSync(file, { force: true });
}

/** Closes a goal whose record is broken: the record is moved aside, as stop.mjs does a broken GOAL.json, and the model's file says the goal has ended. */
export function closeBroken(scratchpadDir) {
  const file = path.join(scratchpadDir, RECORD_FILE);
  if (fs.existsSync(file)) fs.renameSync(file, `${file}.broken`);
  writeGoal(path.join(scratchpadDir, GOAL_FILE), {
    status: "blocked",
    persistent: true,
    ended: true,
  });
}
