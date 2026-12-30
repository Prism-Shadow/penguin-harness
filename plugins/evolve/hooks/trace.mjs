// What the scripts read off a Trace: how the last Task ended, which background subagents were
// started for which job, whether they ended, what they opened and how many Tokens they used.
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
  const records = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      records.push(JSON.parse(line));
    } catch {
      // A torn tail: not ours to repair.
    }
  }
  return records;
}

/** Every Trace file of one Session, oldest first (a compaction starts a new one). */
export function traceFiles(agentDir, sessionId) {
  const root = path.join(agentDir, "traces");
  const files = [];
  let days;
  try {
    days = fs.readdirSync(root).sort();
  } catch {
    return [];
  }
  for (const day of days) {
    let names;
    try {
      names = fs.readdirSync(path.join(root, day));
    } catch {
      continue;
    }
    for (const name of names) {
      const match = /^(.*)_(\d+)\.jsonl$/.exec(name);
      if (match && match[1] === sessionId) {
        files.push({ file: path.join(root, day, name), index: Number(match[2]) });
      }
    }
  }
  return files.sort((a, b) => a.index - b.index).map((f) => f.file);
}

export const readSession = (agentDir, sessionId) =>
  traceFiles(agentDir, sessionId).flatMap(readTrace);

/** When one of a Session's Trace files was last written, in ms; 0 when it has none. */
export function lastWrite(agentDir, sessionId) {
  let latest = 0;
  for (const file of traceFiles(agentDir, sessionId)) {
    try {
      latest = Math.max(latest, fs.statSync(file).mtimeMs);
    } catch {
      // Removed meanwhile.
    }
  }
  return latest;
}

/** The last records of a Session, without reading all of a long Trace. */
function tailOf(agentDir, sessionId, bytes = 8192) {
  const file = traceFiles(agentDir, sessionId).at(-1);
  if (!file) return [];
  try {
    const fd = fs.openSync(file, "r");
    try {
      const { size } = fs.fstatSync(fd);
      const from = Math.max(0, size - bytes);
      const buffer = Buffer.alloc(size - from);
      fs.readSync(fd, buffer, 0, buffer.length, from);
      const lines = buffer.toString("utf8").split("\n");
      return lines.flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return [];
        }
      });
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return [];
  }
}

/** When a Session's turn ended, in ms; 0 while one is under way, or before the first. */
export function turnEndedAt(agentDir, sessionId) {
  const last = tailOf(agentDir, sessionId).findLast(own);
  return last?.payload?.type === "task_end" ? Date.parse(last.timestamp) : 0;
}

/** Whether nothing a Session started in the background is still to report: its last turn was the last. */
export function nothingRuns(agentDir, sessionId) {
  const records = readSession(agentDir, sessionId);
  const over = new Set(doneNotices(records).map((n) => n.id));
  return toolCalls(records).every(({ output }) => {
    const id = /^\[command running in background with process_id ([\w-]+)/m.exec(output)?.[1];
    return !id || over.has(id);
  });
}

const own = (record) => record && !(record.origin && record.origin.length);

/** The records of the Task that just ended: all there is when it began in an earlier file. */
export function lastTask(records) {
  const begin = records.findLastIndex(
    (r) => own(r) && r.type === "event_msg" && r.payload?.type === "task_begin",
  );
  return records.slice(begin + 1);
}

/**
 * The Task the harness opened at or after `since` with a text that begins with `words`: its records,
 * or null when there was none. Another one may have come behind it.
 */
export function taskWith(records, words, since) {
  const at = records.findIndex(
    (r) =>
      (r?.timestamp ?? "") >= since && harnessTexts([r]).some((text) => text.startsWith(words)),
  );
  if (at < 0) return null;
  const rest = records.slice(at);
  const next = rest.findIndex(
    (r) => own(r) && r.type === "event_msg" && r.payload?.type === "task_begin",
  );
  return next < 0 ? rest : rest.slice(0, next);
}

/** Causes for which a later request may well get through: the model is out of reach for a while. */
const OUTAGE = new Set(["network", "timeout", "rate_limited"]);

/**
 * How a Task ended: `aborted` (the user, or the turn cap), `shutdown` (the server went down in an
 * orderly way), `outage` (the model could not be reached), `failed` (it would not answer this
 * request) or `completed`.
 */
export function endOf(task) {
  let outcome = "completed";
  let compacting = false;
  for (const r of task) {
    if (!own(r)) continue;
    if (r.type === "session_meta") compacting = false;
    if (r.type !== "event_msg") continue;
    const p = r.payload || {};
    if (p.type === "abort") return p.error_code === "server_shutdown" ? "shutdown" : "aborted";
    if (p.type === "compaction_begin") compacting = true;
    if (p.type === "compaction_end" || (p.type === "request_end" && !compacting)) {
      if (p.type === "compaction_end") compacting = false;
      const fine = p.status === undefined || p.status === "completed";
      outcome = fine ? "completed" : OUTAGE.has(p.error_code) ? "outage" : "failed";
    }
  }
  return outcome;
}

/** `records` up to the last answer that the model gave in full; none when it gave none. */
export const answeredIn = (records) =>
  records.slice(
    0,
    1 +
      records.findLastIndex(
        (r) =>
          own(r) &&
          r.type === "event_msg" &&
          r.payload?.type === "request_end" &&
          r.payload.status === "completed",
      ),
  );

/** The tool calls of the main Session in `records`: when, name, raw arguments, and output when it is there. */
export function toolCalls(records) {
  const calls = new Map();
  for (const r of records) {
    if (!own(r) || r.type !== "model_msg") continue;
    const p = r.payload || {};
    if (p.type === "tool_call") {
      calls.set(p.tool_call_id, {
        at: r.timestamp ?? "",
        name: p.name,
        args: typeof p.arguments === "string" ? p.arguments : JSON.stringify(p.arguments ?? ""),
        output: "",
      });
    } else if (p.type === "tool_call_output" && calls.has(p.tool_call_id)) {
      calls.get(p.tool_call_id).output = String(p.output ?? "");
    }
  }
  return [...calls.values()];
}

/** The arguments of a call; none when they cannot be read. */
export const argumentsOf = (args) => {
  try {
    return JSON.parse(args) ?? {};
  } catch {
    return {};
  }
};
/**
 * Every call that was to start a subagent, in order: the prompt, and the ids of the subagent it
 * started. One without a `session` was refused: `why` has the first line of the answer.
 */
export function subagentCalls(records) {
  return toolCalls(records)
    .filter((call) => call.name === "run_subagent")
    .map(({ args, output }) => {
      const told = { prompt: args, said: argumentsOf(args).prompt };
      const session = /Session ID: ([\w.-]+)/.exec(output);
      if (!session) return { ...told, why: output.trim().split("\n")[0].slice(0, 200) };
      const id = /subagent_id ([\w.-]+)/.exec(output);
      return {
        ...told,
        session: session[1].replace(/\.$/, ""),
        id: id ? id[1].replace(/\.$/, "") : null,
        // A start in the foreground that ended inside its window reports nothing later.
        ended: /\[subagent idle with/.test(output),
      };
    });
}

/** The ids of the subagents the main Agent has stopped, which it does when the user tells it to. */
export const stoppedSubagents = (records) =>
  toolCalls(records)
    .filter((c) => c.name === "input_subagent")
    .flatMap((c) => {
      const { subagent_id, abort } = argumentsOf(c.args);
      return abort === true ? [subagent_id] : [];
    });

/** The background tasks `records` report as over: `{ id, status }`, status `completed`, `failed` or `stopped`. */
export function doneNotices(records) {
  const notices = [];
  for (const r of records) {
    if (!own(r) || r.type !== "model_msg") continue;
    const p = r.payload || {};
    if (p.type !== "text" || p.role !== "user" || p.sender !== "harness") continue;
    const block = /^\s*\[background_task_done\]\n([\s\S]*?)\n\[\/background_task_done\]/.exec(
      p.text || "",
    );
    const id = block && /^id: (.+)$/m.exec(block[1]);
    if (id) notices.push({ id: id[1].trim(), status: /^status: (\w+)$/m.exec(block[1])?.[1] });
  }
  return notices;
}

/** What the harness wrote to the main Agent in `records`, one entry per message. */
export const harnessTexts = (records) =>
  records
    .filter((r) => own(r) && r.type === "model_msg")
    .map((r) => r.payload || {})
    .filter((p) => p.type === "text" && p.role === "user" && p.sender === "harness")
    .map((p) => p.text || "");

/** What the user wrote in `records`, one entry per message; the harness's own messages left out. */
export const userTexts = (records) =>
  records
    .filter((r) => own(r) && r.type === "model_msg")
    .map((r) => r.payload || {})
    .filter((p) => p.type === "text" && p.role === "user" && !p.sender)
    .map((p) => p.text || "");

/** The assistant's messages in `records`. */
const messagesIn = (records) =>
  records
    .filter((r) => own(r) && r.type === "model_msg")
    .map((r) => r.payload || {})
    .filter((p) => p.type === "text" && p.role === "assistant")
    .map((p) => p.text || "");
export const saidIn = (records) => messagesIn(records).join("\n");
export const lastSaid = (records) => (messagesIn(records).at(-1) ?? "").trim();

const NO_TOKENS = { requests: 0, cache_read: 0, cache_write: 0, output: 0 };

/** The Tokens the main Session of `records` used from `since` (an ISO time) on. */
export function tokensOf(records, since = "") {
  const sum = { ...NO_TOKENS };
  for (const r of records) {
    if (!own(r) || r.type !== "event_msg" || r.payload?.type !== "token_usage") continue;
    if (since && String(r.timestamp || "") < since) continue;
    const q = r.payload.request || {};
    sum.requests += 1;
    sum.cache_read += q.cache_read || 0;
    sum.cache_write += q.cache_write || 0;
    sum.output += q.output || 0;
  }
  return sum;
}

export function addTokens(a = NO_TOKENS, b = NO_TOKENS) {
  return {
    requests: a.requests + b.requests,
    cache_read: a.cache_read + b.cache_read,
    cache_write: a.cache_write + b.cache_write,
    output: a.output + b.output,
  };
}

/** The model a Session ran on, `provider/model`. */
export function modelOf(records) {
  const meta = records.find((r) => r?.type === "session_meta" && own(r));
  return meta?.payload?.model_id
    ? `${meta.payload.provider ?? ""}/${meta.payload.model_id}`
    : undefined;
}
