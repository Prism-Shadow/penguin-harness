#!/usr/bin/env node
// Self-Evolution Mode's user_prompt hook, run by the host for every message sent with the mode on.
//
// stdin:  { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "prompt" }
// stdout: { "context": "…" }, which follows the user's message.
import path from "node:path";
import { readInput, visiblePath, writeJson, writeLauncher } from "./files.mjs";
import { undoIn } from "./report.mjs";
import { loadRun } from "./run.mjs";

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
const chinese =
  /\p{Script=Han}/u.test(prompt) && !/[\p{Script=Hiragana}\p{Script=Hangul}]/u.test(prompt);
writeJson(path.join(dir, "offer.json"), {
  at: new Date().toISOString(),
  session: String(input.session_id || ""),
  request: prompt,
  language: chinese ? "zh" : "en",
  command,
});
const context = `Self-evolution mode is on for this message.

If it asks for a piece of work, run one of two commands first and do nothing else yet:
- \`${command} begin\` for work with many rules or cases to get right, where anybody can check whether they came out right, and that the user will need again and again: a support bot, a small tool, a settlement he makes every month. Better versions are then tried in the background, and you learn from it.
- \`${command} check\` for any other work, such as a text, a plan, a question to look into once, and when in doubt. Somebody else then looks through your result for mistakes.

Then do what the command prints. The others see only this message: if the work depends on something said earlier in the conversation, write those facts to ${visiblePath(path.join(dir, "context.md"))} before.

For anything else, such as a question or small talk, or when you have to ask back first, just answer.`;
process.stdout.write(`${JSON.stringify({ context })}\n`);
