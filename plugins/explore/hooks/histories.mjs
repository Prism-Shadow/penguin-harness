// Conversations the user had with Claude Code and Codex, read off the files those tools keep.
// Neither documents the format as one to rely on, so a line that is not understood is passed over.
// Only what the user and the agent said is taken: no output of a tool, nothing of a subagent, and
// nothing the tool put in by itself.
import fs from "node:fs";
import zlib from "node:zlib";
import { withoutSecrets } from "./secrets.mjs";

/** A larger one is passed over. */
const MAX_BYTES = 200 * 1024 * 1024;
const HEAD_BYTES = 256 * 1024;

/** The file as text. Codex packs what is older than a week. Null when it cannot be read here. */
export function rawOf({ file, bytes }) {
  if (bytes > MAX_BYTES) return null;
  try {
    const data = fs.readFileSync(file);
    if (!file.endsWith(".zst")) return data.toString("utf8");
    return zlib.zstdDecompressSync(data, { maxOutputLength: MAX_BYTES }).toString("utf8");
  } catch {
    return null;
  }
}

/** The beginning of the file as text, enough for `placeOf`; empty when it cannot be read here. */
export function headOf(item) {
  if (item.file.endsWith(".zst")) return rawOf(item) ?? "";
  try {
    const fd = fs.openSync(item.file, "r");
    try {
      const data = Buffer.alloc(HEAD_BYTES);
      return data.toString("utf8", 0, fs.readSync(fd, data, 0, HEAD_BYTES, 0));
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return "";
  }
}

/** What a tool wrote into the conversation as if the user had said it. */
const PUT_IN =
  /^\s*(?:<(?:environment_context|user_instructions|permissions|turn_aborted|INSTRUCTIONS|command-|local-command|bash-|task-notification|user-prompt-submit-hook)|# AGENTS\.md instructions|Caveat: The messages below)/i;

function saidIn(record) {
  // Codex wraps each item; its oldest files do not. Claude Code has the message in the record.
  const item = record.payload ?? record;
  const message = item.type === "message" ? item : record.message;
  if (record.isSidechain || record.isMeta || record.isCompactSummary || !message) return null;
  if (message.role !== "user" && message.role !== "assistant") return null;
  const { content } = message;
  const parts = Array.isArray(content) ? content : [{ type: "text", text: content }];
  const text = parts
    .filter((p) => ["text", "input_text", "output_text"].includes(p?.type))
    .map((p) => String(p.text ?? ""))
    .filter((t) => !PUT_IN.test(t))
    .join("\n\n")
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "")
    .trim();
  return text ? { role: message.role, text } : null;
}

const parsed = (line) => {
  try {
    return JSON.parse(line) ?? {};
  } catch {
    return {};
  }
};

/** Where the conversation was held, off its first lines; empty when they do not say. */
export function placeOf(raw) {
  for (const line of raw.slice(0, HEAD_BYTES).split("\n", 40)) {
    const record = parsed(line);
    const cwd = record.payload?.cwd ?? record.cwd;
    if (typeof cwd === "string") return cwd;
  }
  return "";
}

/**
 * The messages `{ n, at, role, text }`, secrets taken out; `n` is the line of the file, so it
 * stays the same as the conversation goes on. `only` picks lines by their raw text first, which
 * saves reading the rest.
 */
export function messagesIn(raw, only = () => true) {
  return raw.split("\n").flatMap((line, i) => {
    if (!line.includes('"role"') || !only(line)) return [];
    const record = parsed(line);
    const said = saidIn(record);
    if (!said) return [];
    const at = String(record.timestamp ?? record.payload?.timestamp ?? "");
    return [{ n: i + 1, at, role: said.role, text: withoutSecrets(said.text) }];
  });
}
