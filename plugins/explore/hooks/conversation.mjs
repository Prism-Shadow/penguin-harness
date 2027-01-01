// What was said in a conversation, read off its Trace files.
import fs from "node:fs";
import path from "node:path";
import { readText } from "./files.mjs";

/** Reads a JSONL Trace file tolerantly: a missing file is empty, a malformed line is skipped. */
export function readTrace(file) {
  return (readText(file) ?? "").split("\n").flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });
}

/** The number of a Trace file; a compaction starts the next one. */
export const segmentOf = (file) => Number(/_(\d+)\.jsonl$/.exec(file)?.[1] ?? 1);

/** Every Trace file of one Session, oldest first. */
export function traceFiles(agentDir, sessionId) {
  const root = path.join(agentDir, "traces");
  const list = (dir) => {
    try {
      return fs.readdirSync(dir).sort();
    } catch {
      return [];
    }
  };
  return list(root)
    .flatMap((day) => list(path.join(root, day)).map((name) => path.join(root, day, name)))
    .filter((file) => path.basename(file).replace(/_\d+\.jsonl$/, "") === sessionId)
    .sort((a, b) => segmentOf(a) - segmentOf(b));
}

const own = (record) => record && !record.origin?.length;

/** The Session's facts as its Trace file opens with them. */
export const metaOf = (records) =>
  records.find((r) => own(r) && r.type === "session_meta")?.payload ?? null;

/** Whether the Task that just ended was cut off: the user stopped it, or the model failed. */
export function cutOff(records) {
  const ended = records.findLast(
    (r) => own(r) && r.type === "event_msg" && ["abort", "request_end"].includes(r.payload?.type),
  )?.payload;
  return ended?.type === "abort" || (ended?.status ?? "completed") !== "completed";
}

/**
 * The conversation as messages of the user and the Agent, `{ id, at, role, text }`. What the
 * harness wrote (hooks, notices, summaries) is left out, and so is what a compaction carried over
 * into the next file: a message counts once. The ids stay the same as the conversation goes on.
 */
export function messagesOf(agentDir, sessionId) {
  const seen = new Set();
  const messages = [];
  for (const file of traceFiles(agentDir, sessionId)) {
    for (const record of readTrace(file)) {
      const p = record.payload;
      if (!own(record) || record.type !== "model_msg" || p?.type !== "text") continue;
      if (p.role === "user" ? p.sender && p.sender !== "user" : p.role !== "assistant") continue;
      const text = String(p.text ?? "").trim();
      const key = `${p.role}\0${text.length > 40 ? "" : record.timestamp}\0${text}`;
      if (!text || seen.has(key)) continue;
      seen.add(key);
      messages.push({
        id: `m${messages.length + 1}`,
        at: record.timestamp ?? "",
        role: p.role,
        text,
      });
    }
  }
  return messages;
}

const clip = (text, max) =>
  text.length <= max ? text : `${text.slice(0, max)}\n[… ${text.length - max} more characters]`;

/** The last `max` characters or so of the messages, as the background agent reads them. */
export function asMarkdown(messages, max = 60_000) {
  const parts = [];
  let left = max;
  for (const m of messages.toReversed()) {
    const who = m.role === "user" ? "The user" : "The Agent";
    const part = `## ${m.id} · ${who} · ${m.at.slice(0, 16).replace("T", " ")}\n\n${clip(m.text, m.role === "user" ? 4000 : 1500)}\n`;
    left -= part.length;
    if (left < 0) break;
    parts.unshift(part);
  }
  return parts.join("\n");
}
