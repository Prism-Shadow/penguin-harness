#!/usr/bin/env node
// Exploration mode's stop hook. After a Task it starts a background agent when a look is due, and
// while one is under way it asks to be asked again, so that the user is told what was found even
// when they write nothing more. It never continues the conversation itself.
//
// A look is due when the conversation was compacted since the last one (its Trace is in a later
// file), or after `every_rounds` messages of the user when they set that. It waits while another
// look, or an evolution run, is under way on the Agent, and after a Task that was cut off.
//
// stdin:  { "hook": "stop", "session_id", "trace_path", "modes", "settings": { "every_rounds" },
//           "wake": true when asked because the time is over }
// stdout: nothing, or one JSON object with
//         "subagent": the background agent, "max_seconds", "max_tokens" and "only" its limits;
//         "wake_after_s": when to ask again;
//         "output": { "notice" }: one line for the user, once per look that found something.
import fs from "node:fs";
import path from "node:path";
import { brief } from "./brief.mjs";
import { asMarkdown, cutOff, messagesOf, metaOf, readTrace, segmentOf } from "./conversation.mjs";
import { readInput, writeJson, writeText } from "./files.mjs";
import {
  LOOK_SECONDS,
  LOOK_TOKENS,
  busy,
  homeOf,
  loadState,
  lookDir,
  resultOf,
  saveState,
  underWay,
} from "./looks.mjs";
import { writeLauncher } from "./launcher.mjs";
import { privateWords } from "./private.mjs";

/** How often the hook looks whether the background agent is done. */
const LOOK_AGAIN_S = 45;

const input = readInput();
if (!input.modes?.includes("explore") || !input.session_id || !input.trace_path) process.exit(0);
if (input.notices) process.exit(0);
const sessionId = String(input.session_id);
const records = readTrace(input.trace_path);
const meta = metaOf(records);
if (typeof meta?.agent_state !== "string") process.exit(0);
const agentDir = path.dirname(meta.agent_state);
const home = homeOf(path.join(agentDir, "scratchpad", sessionId));
const segment = segmentOf(input.trace_path);
// A conversation that was compacted before the mode was switched on is looked at from here on.
const state = loadState(home) ?? { segment, since: "", looks: 0, shown: 0, given: 0 };
const before = JSON.stringify(state);

const answer = {};
const found = resultOf(home, state.looks);
if (found?.headline && state.shown < state.looks) {
  state.shown = state.looks;
  answer.output = { look: state.looks, notice: found.headline };
}
if (underWay(home, state.looks)) answer.wake_after_s = LOOK_AGAIN_S;
else if (!input.wake && !cutOff(records)) startIfDue();

if (JSON.stringify(state) !== before || loadState(home) === null) saveState(home, state);
if (Object.keys(answer).length > 0) process.stdout.write(`${JSON.stringify(answer)}\n`);

function startIfDue() {
  const every = Number(input.settings?.every_rounds ?? 0);
  if (segment <= state.segment && !(every > 0)) return;
  const messages = messagesOf(agentDir, sessionId);
  const fresh = messages.filter((m) => m.at > state.since);
  const asked = fresh.filter((m) => m.role === "user").length;
  if (asked === 0 || (segment <= state.segment && asked < every)) return;
  if (busy(agentDir) !== null) return;

  const n = state.looks + 1;
  const dir = lookDir(home, n);
  writeText(path.join(dir, "conversation.md"), asMarkdown(fresh));
  writeJson(path.join(dir, "messages.json"), messages);
  writeJson(path.join(dir, "look.json"), {
    n,
    started: new Date().toISOString(),
    session: sessionId,
    agentState: meta.agent_state,
    private: privateWords(meta.workspace),
  });
  fs.mkdirSync(path.join(dir, "out"), { recursive: true });
  const command = writeLauncher(dir);
  Object.assign(state, { segment, looks: n, since: messages.at(-1).at });
  answer.output = { ...answer.output, look: n };
  answer.wake_after_s = LOOK_AGAIN_S;
  answer.subagent = {
    prompt: brief({
      dir,
      command,
      agentState: meta.agent_state,
      today: new Date().toISOString().slice(0, 10),
    }),
    max_seconds: LOOK_SECONDS,
    max_tokens: LOOK_TOKENS,
    // The harness refuses it every other command, tool and folder.
    only: { command, read_dir: dir, write_dir: path.join(dir, "out") },
  };
}
