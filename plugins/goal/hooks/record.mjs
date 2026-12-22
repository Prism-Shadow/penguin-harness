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

/** A new persistent goal's record; `timeLimitS` > 0 fixes the deadline now. */
export function newRecord({ objective, budget, timeLimitS, now }) {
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
    idle_rounds: 0,
  };
}

/** Whether GOAL.json is a persistent goal's that has not ended (see modelView). */
function namesLiveGoal(scratchpadDir) {
  const file = readGoalFile(scratchpadDir);
  return file !== null && file.persistent === true && file.ended !== true;
}

/**
 * Reads a Session's record: null when it holds none, `"broken"` when it does not parse — or is
 * gone from under a goal whose GOAL.json is still there. Neither can go on: the objective and
 * the updates are only in the record.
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
  if (r === null || typeof r !== "object" || r.persistent !== true) return "broken";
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
    idle_rounds: num(r.idle_rounds, 0),
    ...(r.wrap_up === "time" || r.wrap_up === "budget" ? { wrap_up: r.wrap_up } : {}),
    ...(r.cut_off === true ? { cut_off: true } : {}),
    ...(r.ended === true ? { ended: true, ended_at: str(r.ended_at, "") } : {}),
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
    awaiting: record.awaiting,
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

/** Drops the record of an earlier persistent goal: a goal that is not persistent starts here. */
export function dropRecord(scratchpadDir) {
  fs.rmSync(path.join(scratchpadDir, RECORD_FILE), { force: true });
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
