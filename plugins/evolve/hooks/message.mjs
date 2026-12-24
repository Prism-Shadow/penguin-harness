#!/usr/bin/env node
// The user_prompt hook that runs for every message, with Self-Evolution Mode on or off, because
// what the user says about a run counts either way: a run goes on after the mode was switched off,
// and a report's undo button works for as long as the report can be read, also after a compaction or
// in a conversation where the main Agent never heard of the command. So the message itself brings
// the command along; without a run and for any other message this says nothing.
//
// stdin:  { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "prompt" }
// stdout: { "context": "…" } for such a message, else nothing.
import path from "node:path";
import { readInput, writeLauncher } from "./files.mjs";
import { phaseOf, readRequest } from "./report.mjs";
import { loadRun } from "./run.mjs";

const input = readInput();
const scratchpad = String(input.scratchpad_dir || "");
const { undo } = readRequest(String(input.prompt || ""));
const running = scratchpad && loadRun(scratchpad);
const answer = (write) => {
  const command = writeLauncher(path.join(scratchpad, "evolve"), "evolve", ["run", scratchpad]);
  process.stdout.write(`${JSON.stringify({ context: write(command).join("\n") })}\n`);
};

if (scratchpad && undo !== undefined) {
  answer((command) => [
    "The user wants an upgrade of this Agent taken back that Self-Evolution Mode made.",
    `Run \`${`${command} undo ${undo}`.trim()}\` and do what it prints. Do not change any file yourself.`,
  ]);
} else if (running?.status === "running") {
  answer((command) => [
    "Self-Evolution Mode: a run is already in progress in the background and goes on by itself.",
    `Where it is: ${phaseOf(running)}`,
    `If the message above says, in whatever words, that this work shall stop or that no more improving is wanted, run \`${command} stop\` before you answer and do what it prints: it ends the run and has the best result so far. Do not stop its subagents yourself.`,
    "Otherwise answer the message now, directly and yourself. Do not start a second run for it, and do not wait for the first one.",
    `\`${command} status\` says where the run is, if the user asks.`,
  ]);
}
