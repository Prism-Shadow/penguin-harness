#!/usr/bin/env node
// Exploration mode's stop hook. After a Task it starts a background agent when a look is due, and
// while one is under way it asks to be asked again, so that the user is told what was found even
// when they write nothing more. It never continues the conversation itself.
//
// A look is due when the conversation was compacted since the last one (its Trace is in a later
// file), or after `every_rounds` messages of the user when the Agent State's explore.json has that
// (changes.mjs). It waits while another
// look, or an evolution run, is under way on the Agent, and after a Task that was cut off.
//
// stdin:  { "hook": "stop", "session_id", "trace_path", "modes",
//           "wake": true when asked because the time is over }
// stdout: nothing, or one JSON object with
//         "subagent": the background agent, "max_seconds", "max_tokens" and "only" its limits;
//         "wake_after_s": when to ask again;
//         "output": { "notice", "hooks_changed", "every_rounds", "every_rounds_before" }: for a line
//         to the user on what a look found, and one on what it changed (changesOf), each once.
import fs from "node:fs";
import path from "node:path";
import { brief } from "./brief.mjs";
import { changesOf, everyRounds, hooksDir, hooksNow } from "./changes.mjs";
import {
  asMarkdown,
  cutOff,
  messagesOf,
  metaOf,
  readTrace,
  segmentOf,
  traceFiles,
} from "./conversation.mjs";
import { readInput, readJson, writeJson, writeText } from "./files.mjs";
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
// Asked once: a look that ends while this runs is told of the next time, before another starts.
const waiting = underWay(home, state.looks);
if (state.shown < state.looks && !waiting) {
  state.shown = state.looks;
  const notice = resultOf(home, state.looks)?.headline;
  const look = readJson(path.join(lookDir(home, state.looks), "look.json"));
  const changed = look === null ? {} : changesOf(look, agentDir, spawnedFor(state.looks));
  if (notice || Object.keys(changed).length > 0) {
    answer.output = { look: state.looks, ...(notice ? { notice } : {}), ...changed };
  }
}
if (waiting) answer.wake_after_s = LOOK_AGAIN_S;
else if (!input.wake && !cutOff(records)) startIfDue();

if (JSON.stringify(state) !== before || loadState(home) === null) saveState(home, state);
if (Object.keys(answer).length > 0) process.stdout.write(`${JSON.stringify(answer)}\n`);

/** The Session of look `n`, off the event the harness recorded for this hook's answer. */
function spawnedFor(n) {
  const event = traceFiles(agentDir, sessionId)
    .flatMap(readTrace)
    .findLast(
      (r) =>
        r.payload?.type === "hook" && r.payload.output?.look === n && r.payload.output.session_id,
    );
  return event?.payload.output.session_id ?? "";
}

function startIfDue() {
  const every = everyRounds(meta.agent_state);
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
    hooks: hooksNow(meta.agent_state),
    every,
    private: privateWords(meta.workspace),
  });
  fs.mkdirSync(path.join(dir, "out"), { recursive: true });
  const command = writeLauncher(dir);
  const hooks = hooksDir(meta.agent_state);
  Object.assign(state, { segment, looks: n, since: messages.at(-1).at });
  answer.output = { ...answer.output, look: n };
  answer.wake_after_s = LOOK_AGAIN_S;
  answer.subagent = {
    prompt: brief({
      dir,
      command,
      hooks,
      today: new Date().toISOString().slice(0, 10),
    }),
    max_seconds: LOOK_SECONDS,
    max_tokens: LOOK_TOKENS,
    // The harness refuses it every other command, tool and folder, so that a search goes through
    // the check in look.mjs. The scripts of this package, that check among them, stay closed.
    only: {
      command,
      read_dirs: [dir, hooks],
      write_dirs: [path.join(dir, "out"), hooks],
      sealed_dirs: [import.meta.dirname],
    },
  };
}
