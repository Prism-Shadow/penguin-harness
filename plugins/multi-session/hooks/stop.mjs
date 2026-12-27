#!/usr/bin/env node
// Runs after every Task of a Session of this Agent. When a worker ends its turn without having said
// what came of it, asks for that, once for each message it got. In any other Session, and after a
// run that was cut off or failed, it does nothing: the board reads those from the record.
//
// stdin:  { session_id, trace_path }
// stdout: nothing, or { "decision": "continue", "input": "…", "reason": "…" }
import fs from "node:fs";
import path from "node:path";
import { emit, readInput, readJson, recordOf, writeJson } from "./lib.mjs";

const { session_id: sessionId, trace_path: trace } = readInput();
if (typeof sessionId !== "string" || typeof trace !== "string") process.exit(0);

const lines = fs.readFileSync(trace, "utf8").split("\n");
const parsed = (line) => {
  try {
    return JSON.parse(line);
  } catch {
    return null;
  }
};
// `agent_state` is `<agent dir>/agent_state`; the scratchpads are beside it.
const agentState = lines.map(parsed).find((r) => r?.type === "session_meta")?.payload?.agent_state;
if (typeof agentState !== "string") process.exit(0);
const scratchpad = path.join(path.dirname(agentState), "scratchpad", sessionId);
const worker = readJson(recordOf(scratchpad, "worker.json"));
if (worker === null) process.exit(0);

const turn = readJson(recordOf(scratchpad, "turn.json")) ?? {};
const reported =
  worker.report !== undefined && !(Date.parse(worker.report.at) < Date.parse(turn.at));
if (reported || turn.asked === true || !finished()) process.exit(0);

writeJson(recordOf(scratchpad, "turn.json"), { ...turn, asked: true });
emit({
  decision: "continue",
  reason: "The worker has not said what came of its work.",
  input: `The board does not know yet what came of this. If something you started is still running, end your turn and report once it is over. Otherwise run one of these now, with one line in the user's language, and end your turn without repeating your reply:

penguin worker report done "…"
penguin worker report question "…"
penguin worker report failed "…"`,
});

/** Whether the last request of the Session itself completed and nothing stopped the Task after it. */
function finished() {
  for (let i = lines.length - 1; i >= 0; i--) {
    const record = parsed(lines[i]);
    if (record === null || record.origin?.length > 0) continue;
    if (record.payload?.type === "abort") return false;
    if (record.payload?.type === "request_end") return record.payload.status === "completed";
  }
  return false;
}
