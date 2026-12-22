#!/usr/bin/env node
// The user_prompt hook that runs for every message, with Self-Evolution Mode on or off. A report's
// undo button works for as long as the report can be read: after the mode was switched off, after a
// compaction, in a conversation where the main Agent never heard of the command. So the message
// itself brings the command along; for any other message this says nothing.
//
// stdin:  { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "prompt" }
// stdout: { "context": "…" } for such a message, else nothing.
import path from "node:path";
import { readInput, writeLauncher } from "./files.mjs";
import { readRequest } from "./report.mjs";

const input = readInput();
const { undo } = readRequest(String(input.prompt || ""));
if (undo !== undefined && input.scratchpad_dir) {
  const scratchpad = String(input.scratchpad_dir);
  const command = writeLauncher(path.join(scratchpad, "evolve"), "evolve", ["run", scratchpad]);
  const context = [
    "The user wants an upgrade of this Agent taken back that Self-Evolution Mode made.",
    `Run \`${`${command} undo ${undo}`.trim()}\` and do what it prints. Do not change any file yourself.`,
  ].join("\n");
  process.stdout.write(`${JSON.stringify({ context })}\n`);
}
