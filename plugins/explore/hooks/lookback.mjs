// What the two stop hooks have in common: when a look is due, and what follows from one that is
// over. stop.mjs looks back with the web, stop-local.mjs looks on this machine; each keeps its own
// count in a home of its own, so neither waits for the other or sees what it found.
import fs from "node:fs";
import path from "node:path";
import { everyRounds } from "./changes.mjs";
import {
  asMarkdown,
  cutOff,
  messagesOf,
  metaOf,
  readTrace,
  segmentOf,
  traceFiles,
} from "./conversation.mjs";
import { readInput, readJson, visiblePath, writeJson, writeText } from "./files.mjs";
import {
  LOOK_SECONDS,
  LOOK_TOKENS,
  OUT,
  busy,
  loadState,
  lookDir,
  resultOf,
  saveState,
  underWay,
} from "./looks.mjs";
import { argumentRule, writeLauncher } from "./launcher.mjs";

/** How often the hook looks whether the background agent is done. */
const LOOK_AGAIN_S = 45;

/**
 * Runs one of the hooks: reads the hook input and prints the answer. `kind`:
 * - `name`: the command its agent works with (launcher.mjs), and the key of the look's number in
 *   the recorded answer;
 * - `homeOf(scratchpad)`: where it keeps its looks;
 * - `writes`: whether its agent writes what belongs to the Agent, so that two would collide;
 * - `atOnce`: whether the first look comes after the first Task and not only after a compaction;
 * - `may(input)`: whether one may start for this run;
 * - `reads(messages, fresh)`: the messages its agent is given, `fresh` being those since the last
 *   look: `{ shown, all, before? }`, what the conversation file has, what the command knows, and a
 *   line ahead of the first;
 * - `facts(meta, agentDir)`: what its command needs to know, kept in `look.json`;
 * - `prompt({ dir, command, rule, meta, today, told })`: what its agent is told; `rule` holds for
 *   its arguments, `told` are the notes of the looks before it;
 * - `folders(meta)`: folders it may read and write besides its own, and those closed to it;
 * - `changes(look, dir, agentDir, sessionId)`: what a finished look changed, for the line to the user.
 */
export function afterTask(kind) {
  const input = readInput();
  if (!input.modes?.includes("explore") || !input.session_id || !input.trace_path) return;
  const sessionId = String(input.session_id);
  const records = readTrace(input.trace_path);
  const meta = metaOf(records);
  if (typeof meta?.agent_state !== "string") return;
  const agentDir = path.dirname(meta.agent_state);
  const home = kind.homeOf(path.join(agentDir, "scratchpad", sessionId));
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
    const dir = lookDir(home, state.looks);
    const look = readJson(path.join(dir, "look.json"));
    const changed =
      look && kind.changes ? kind.changes(look, dir, agentDir, spawnedFor(state.looks)) : {};
    if (notice || Object.keys(changed).length > 0) {
      answer.output = { [kind.name]: state.looks, ...(notice ? { notice } : {}), ...changed };
    }
  }
  if (waiting) answer.wake_after_s = LOOK_AGAIN_S;
  else if (!input.wake && !cutOff(records) && kind.may(input)) startIfDue();

  if (JSON.stringify(state) !== before || loadState(home) === null) saveState(home, state);
  if (Object.keys(answer).length > 0) process.stdout.write(`${JSON.stringify(answer)}\n`);

  /** The Session of look `n`, off the event the harness recorded for this hook's answer. */
  function spawnedFor(n) {
    const event = traceFiles(agentDir, sessionId)
      .flatMap(readTrace)
      .findLast(
        ({ payload: p }) =>
          p?.type === "hook" && p.output?.[kind.name] === n && p.output.session_id,
      );
    return event?.payload.output.session_id ?? "";
  }

  function startIfDue() {
    const every = everyRounds(meta.agent_state);
    const now = segment > state.segment || (kind.atOnce && state.looks === 0);
    if (!now && !(every > 0)) return;
    const messages = messagesOf(agentDir, sessionId);
    const fresh = messages.filter((m) => m.at > state.since);
    const asked = fresh.filter((m) => m.role === "user").length;
    if (asked === 0 || (!now && asked < every)) return;
    if (kind.writes && busy(agentDir)) return;

    const n = state.looks + 1;
    const dir = lookDir(home, n);
    const { shown, all, before: ahead = "" } = kind.reads(messages, fresh);
    writeText(path.join(dir, "conversation.md"), `${ahead}${asMarkdown(shown)}`);
    writeJson(path.join(dir, "messages.json"), all);
    writeJson(path.join(dir, "look.json"), {
      n,
      started: new Date().toISOString(),
      session: sessionId,
      agentState: meta.agent_state,
      every,
      ...kind.facts(meta, agentDir),
    });
    fs.mkdirSync(path.join(dir, OUT), { recursive: true });
    const command = writeLauncher(dir, kind.name, input.shell);
    const { more = [], sealed } = kind.folders?.(meta) ?? {};
    Object.assign(state, { segment, looks: n, since: messages.at(-1).at });
    answer.output = { ...answer.output, [kind.name]: n };
    answer.wake_after_s = LOOK_AGAIN_S;
    answer.subagent = {
      prompt: kind.prompt({
        dir: visiblePath(dir),
        command,
        rule: argumentRule(input.shell),
        meta,
        today: new Date().toISOString().slice(0, 10),
        told: Array.from({ length: n - 1 }, (_, i) => resultOf(home, i + 1)?.note).filter(Boolean),
      }),
      max_seconds: LOOK_SECONDS,
      max_tokens: LOOK_TOKENS,
      // The harness refuses it every other command, tool and folder, so that what it sends out and
      // what it reads go through the checks in that command.
      only: {
        command,
        read_dirs: [dir, ...more],
        write_dirs: [path.join(dir, OUT), ...more],
        ...(sealed ? { sealed_dirs: sealed } : {}),
      },
    };
  }
}
