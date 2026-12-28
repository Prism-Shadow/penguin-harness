#!/usr/bin/env node
// The user_prompt hook that runs for every message, with Self-Evolution Mode on or off: a run goes
// on after the mode was switched off, and a report's undo button works for as long as it is there.
//
// stdin:  { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "prompt" }
// stdout: { "context": "…" } for such a message, else nothing.
import path from "node:path";
import { readInput, writeLauncher } from "./files.mjs";
import { undoIn } from "./report.mjs";
import { loadRun } from "./run.mjs";

const input = readInput();
const scratchpad = String(input.scratchpad_dir || "");
const undo = undoIn(String(input.prompt || ""));
const running = scratchpad && loadRun(scratchpad)?.status === "running";
if (!scratchpad || (undo === undefined && !running)) process.exit(0);

const command = writeLauncher(path.join(scratchpad, "evolve"), "evolve", ["run", scratchpad]);
const context =
  undo !== undefined
    ? `The user wants an upgrade of this Agent taken back. Run \`${`${command} undo ${undo}`.trim()}\` and tell him what it prints, in his language.`
    : `A self-evolution run works in the background and needs nothing from you. If the user wants it to stop, in whatever words, run \`${command} stop\` and do what it prints. If he asks how far it is, \`${command} status\` says so. Otherwise just answer him.`;
process.stdout.write(`${JSON.stringify({ context })}\n`);
