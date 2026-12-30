// What this mode keeps of a conversation, in the Session's scratchpad: `explore/state.json`, and
// one folder per look with what the background agent was given and what came of it.
import fs from "node:fs";
import path from "node:path";
import { readJson, writeJson } from "./files.mjs";

/** What one look may use; the harness stops it there. */
export const LOOK_SECONDS = 600;
export const LOOK_TOKENS = 300_000;

export const homeOf = (scratchpad) => path.join(scratchpad, "explore");
export const lookDir = (home, n) => path.join(home, `look-${n}`);

/**
 * `{ segment, since, looks, shown, given }`: the Trace file the last look was in, when the last
 * message it read was sent, how many looks there were, the last one the user was told of, and the
 * last one the Agent was given the note of, or that was over without one. Null before the mode was
 * first on.
 */
export const loadState = (home) => readJson(path.join(home, "state.json"));
export const saveState = (home, state) => writeJson(path.join(home, "state.json"), state);

/** `{ at, headline, note? }` once a look is over, else null. */
export const resultOf = (home, n) =>
  n > 0 ? readJson(path.join(lookDir(home, n), "result.json")) : null;

/** Whether look `n` is still under way; one that never reported is over with its time. */
export function underWay(home, n) {
  const look = n > 0 ? readJson(path.join(lookDir(home, n), "look.json")) : null;
  if (look === null || resultOf(home, n) !== null) return false;
  return Date.now() - Date.parse(look.started) < (LOOK_SECONDS + 60) * 1000;
}

/** An evolution run writes its state file at every step: one untouched for so long is not running. */
const EVOLVE_QUIET_MS = 3 * 3600 * 1000;

/**
 * Why no look may start on this Agent now: another conversation's look is under way (they write
 * the same Memory), or an evolution run is (it compares versions of the Agent). Null when free.
 */
export function busy(agentDir) {
  const root = path.join(agentDir, "scratchpad");
  let sessions = [];
  try {
    sessions = fs.readdirSync(root);
  } catch {
    // No conversation has a scratchpad yet.
  }
  for (const id of sessions) {
    const evolve = path.join(root, id, "EVOLVE.json");
    if (readJson(evolve)?.status === "running") {
      if (Date.now() - fs.statSync(evolve).mtimeMs < EVOLVE_QUIET_MS) return "evolution";
    }
    const home = homeOf(path.join(root, id));
    if (underWay(home, loadState(home)?.looks ?? 0)) return "look";
  }
  return null;
}
