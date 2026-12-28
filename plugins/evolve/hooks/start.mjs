#!/usr/bin/env node
// Self-Evolution Mode's user_prompt hook, run by the host for every message sent with the mode on.
//
// stdin:  { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "prompt" }
// stdout: { "context": "…" }, which follows the user's message.
import path from "node:path";
import { readInput, visiblePath, writeJson, writeLauncher } from "./files.mjs";
import { undoIn } from "./report.mjs";
import { loadRun } from "./run.mjs";
import { readTrace } from "./trace.mjs";

const input = readInput();
const scratchpad = String(input.scratchpad_dir || "");
const prompt = String(input.prompt || "").trim();
if (!scratchpad || !prompt) {
  process.stderr.write("start.mjs: scratchpad_dir and a non-empty prompt are required\n");
  process.exit(1);
}
// `message.mjs` has a word on every message while a run is under way, and on an undo.
if (loadRun(scratchpad)?.status === "running" || undoIn(prompt) !== undefined) process.exit(0);

const dir = path.join(scratchpad, "evolve");
const command = writeLauncher(dir, "evolve", ["run", scratchpad]);
const meta = readTrace(String(input.trace_path || "")).find((r) => r.type === "session_meta");
const chinese =
  /\p{Script=Han}/u.test(prompt) && !/[\p{Script=Hiragana}\p{Script=Hangul}]/u.test(prompt);
writeJson(path.join(dir, "offer.json"), {
  at: new Date().toISOString(),
  session: String(input.session_id || ""),
  request: prompt,
  language: chinese ? "zh" : "en",
  workspace: meta?.payload?.workspace || process.cwd(),
  command,
});
const context = `Self-evolution mode is on for this message.

Does it ask for a piece of work whose result can be better or worse? Then run \`${command} begin\` first, and do the work and answer as you always do. Your answer is the first version; others will look for what it lacks and try to beat it in the background, so there is no need to mention that. They see only this message: if the work depends on something said earlier in the conversation, write those facts to ${visiblePath(path.join(dir, "context.md"))} before \`begin\`.

For anything else, such as a question or small talk, or when you have to ask back first, just answer.`;
process.stdout.write(`${JSON.stringify({ context })}\n`);
