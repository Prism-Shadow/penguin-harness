// What this mode keeps of a conversation, in the Session's scratchpad: `explore/state.json`, and
// one folder per look with what the background agent was given and what came of it.
import fs from "node:fs";
import path from "node:path";
import { readJson, readText, writeJson } from "./files.mjs";

/** What one look may use; the harness stops it there. */
export const LOOK_SECONDS = 600;
export const LOOK_TOKENS = 300_000;

export const homeOf = (scratchpad) => path.join(scratchpad, "explore");
/** The same for the looks on this machine, which are counted by themselves. */
export const localHomeOf = (scratchpad) => path.join(homeOf(scratchpad), "local");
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

const HEADLINE_CHARS = 120;
const NOTE_CHARS = 2000;
/** Where the background agent writes its note. */
export const OUT = "out";

/** Ends the look in `dir` with its headline and note, when they pass `check(note, headline)`. */
export function finish(dir, values, check) {
  const headline = (values.headline ?? "").replace(/\s+/g, " ").trim();
  let note = "";
  if (values.note) {
    const file = path.resolve(dir, OUT, values.note);
    if (!file.startsWith(path.join(dir, OUT) + path.sep)) throw new Error(`write it into ${OUT}/`);
    note = (readText(file) ?? "").trim();
    if (!note) throw new Error(`there is nothing in ${values.note}`);
  }
  if (note && !headline) throw new Error("a note needs a --headline: the one line the user reads");
  for (const [what, { length }, max] of [
    ["headline", headline, HEADLINE_CHARS],
    ["note", note, NOTE_CHARS],
  ]) {
    if (length > max) throw new Error(`the ${what} has ${length} characters, ${max} are the most`);
  }
  check(note, headline);
  const at = new Date().toISOString();
  writeJson(path.join(dir, "result.json"), { at, headline, ...(note ? { note } : {}) });
  return "Done. Stop here.";
}

/** An evolution run writes its state file at every step: one untouched for so long is not running. */
const EVOLVE_QUIET_MS = 3 * 3600 * 1000;

/**
 * Why no look may start on this Agent now: an evolution run is under way (it compares versions of
 * the Agent), or another conversation's look is (they write the same Memory; one on this machine
 * writes none, and need not wait for it). Null when free.
 */
export function busy(agentDir, { writes }) {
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
    if (writes && underWay(home, loadState(home)?.looks ?? 0)) return "look";
  }
  return null;
}
