#!/usr/bin/env node
// Exploration mode's stop hook for what this machine has: the user's other projects, and what they
// said to Claude Code and Codex. It starts a background agent as stop.mjs does, at the same times
// and once after the first Task, since what lies here does not wait for a compaction. Its agent has
// no way to the web, and writes nothing but its note.
//
// It starts one only when the harness says that the files of this machine are those of the person
// the run is for (`own_machine`): a server others sign in to as well runs under one account of the
// system, whose files are not theirs to read. This script reads none of them itself: every look at
// them is a command of the background agent, which the approval mode decides on.
//
// stdin and stdout are those of stop.mjs, with "own_machine" on stdin.
import path from "node:path";
import { afterTask } from "./lookback.mjs";
import { localBrief } from "./local-brief.mjs";
import { localHomeOf } from "./looks.mjs";

afterTask({
  name: "dig",
  homeOf: localHomeOf,
  writes: false,
  atOnce: true,
  may: (input) => input.own_machine === true,
  reads: (messages, fresh) => ({ shown: fresh, all: messages }),
  facts: (meta, agentDir) => ({
    workspace: meta.workspace,
    // <data root>/projects/<project>/agents/<agent>
    dataRoot: path.resolve(agentDir, "..", "..", "..", ".."),
  }),
  prompt: localBrief,
});
