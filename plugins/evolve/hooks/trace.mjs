// What the scripts read off a Trace: how the last Task ended, which background subagents were
// started and whether they ended, and how many Tokens they used.
import fs from "node:fs";
import path from "node:path";

/** Reads a JSONL Trace file tolerantly: a missing file is empty, a malformed line is skipped. */
export function readTrace(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return [];
  }
  return text.split("\n").flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line)] : [];
    } catch {
      return []; // A torn tail: not ours to repair.
    }
  });
}

const entries = (dir) => {
  try {
    return fs.readdirSync(dir).sort();
  } catch {
    return [];
  }
};

/** Every Trace file of one Session, oldest first (a compaction starts a new one). */
function traceFiles(agentDir, sessionId) {
  const root = path.join(agentDir, "traces");
  return entries(root)
    .flatMap((day) => entries(path.join(root, day)).map((name) => path.join(root, day, name)))
    .flatMap((file) => {
      const match = /^(.*)_(\d+)\.jsonl$/.exec(path.basename(file));
      return match?.[1] === sessionId ? [{ file, index: Number(match[2]) }] : [];
    })
    .sort((a, b) => a.index - b.index)
    .map(({ file }) => file);
}

export const readSession = (agentDir, sessionId) =>
  traceFiles(agentDir, sessionId).flatMap(readTrace);

/** When one of a Session's Trace files was last written, in ms; 0 when it has none. */
export const lastWrite = (agentDir, sessionId) =>
  Math.max(
    0,
    ...traceFiles(agentDir, sessionId).map(
      (file) => fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0,
    ),
  );

const own = (r) => r && !r.origin?.length;
const isEvent = (r, type) => own(r) && r.type === "event_msg" && r.payload?.type === type;
const texts = (records, is) =>
  records
    .filter((r) => own(r) && r.type === "model_msg" && r.payload?.type === "text")
    .filter((r) => is(r.payload))
    .map((r) => r.payload.text || "");

/** The records of the Task that just ended. */
export const lastTask = (records) =>
  records.slice(1 + records.findLastIndex((r) => isEvent(r, "task_begin")));

/** How a Task ended: `aborted` (the user, or the turn cap), `shutdown`, `failed` or `completed`. */
export function endOf(task) {
  const abort = task.find((r) => isEvent(r, "abort"));
  if (abort) return abort.payload.error_code === "server_shutdown" ? "shutdown" : "aborted";
  const last = task.findLast((r) => isEvent(r, "request_end"));
  return !last || (last.payload.status ?? "completed") === "completed" ? "completed" : "failed";
}

export const lastSaid = (records) =>
  (texts(records, (p) => p.role === "assistant").at(-1) ?? "").trim();
/** What the harness wrote to the main Agent, one entry per message. */
export const harnessTexts = (records) =>
  texts(records, (p) => p.role === "user" && p.sender === "harness");

/** The tool calls of the Session itself: name, raw arguments, and the output when it is there. */
export function toolCalls(records) {
  const calls = new Map();
  for (const { type, payload: p = {}, origin } of records) {
    if (type !== "model_msg" || origin?.length) continue;
    if (p.type === "tool_call") {
      const args = typeof p.arguments === "string" ? p.arguments : JSON.stringify(p.arguments);
      calls.set(p.tool_call_id, { name: p.name, args: args ?? "", output: "" });
    } else if (p.type === "tool_call_output" && calls.has(p.tool_call_id))
      calls.get(p.tool_call_id).output = String(p.output ?? "");
  }
  return [...calls.values()];
}

/** The background tasks reported as over: id to status, `completed`, `failed` or `stopped`. */
export function doneNotices(records) {
  const over = new Map();
  for (const text of harnessTexts(records)) {
    const block = /^\s*\[background_task_done\]\n([^]*?)\n\[\/background_task_done\]/.exec(text);
    const id = block && /^id: (.+)$/m.exec(block[1]);
    if (id) over.set(id[1].trim(), /^status: (\w+)$/m.exec(block[1])?.[1]);
  }
  return over;
}

/** Whether something the Session started in the background is still to report, `ours` left out. */
export function hasOpenWork(records, ours) {
  const over = doneNotices(records);
  return toolCalls(records).some(({ output }) => {
    const id = /in background with (?:process_id|subagent_id) ([\w-]+)/.exec(output)?.[1];
    return id !== undefined && !over.has(id) && !ours.has(id);
  });
}

/** New Tokens (written to the cache, and output): nearly all of the price. */
export const newTokens = (records, since = "") =>
  records
    .filter((r) => isEvent(r, "token_usage") && String(r.timestamp ?? "") >= since)
    .map((r) => r.payload.request ?? {})
    .reduce((sum, q) => sum + (q.cache_write || 0) + (q.output || 0), 0);
