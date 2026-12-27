#!/usr/bin/env node
// Runs with each message a person or a command sends to a Session of this Agent. In a worker it
// notes when the message came, so an earlier report no longer counts, and tells how to report.
// In any other Session it does nothing.
//
// stdin:  { session_id, scratchpad_dir, prompt }
// stdout: nothing, or { "context": "…" }
import { emit, readInput, readJson, recordOf, writeJson } from "./lib.mjs";

const { scratchpad_dir: scratchpad } = readInput();
if (typeof scratchpad !== "string" || !readJson(recordOf(scratchpad, "worker.json")))
  process.exit(0);
writeJson(recordOf(scratchpad, "turn.json"), { at: new Date().toISOString() });

emit({
  context: `[worker]
The user handed you the message above from another conversation and sees how you stand on a board there. When the work is over, and only then, say what came of it in one line, in the language of the message above, in plain words (the shell reads backticks and $), then give your reply:

penguin worker report done "<what is there now>"
penguin worker report failed "<what stopped you, and what would help>"
penguin worker report question "<what the user has to decide>"

failed: the work is not done because something is missing, broken or not allowed, even if the user could put it right. question: nothing is in the way but a choice between ways to do the work, and the choice is the user's; ask it in your reply and end your turn.`,
});
