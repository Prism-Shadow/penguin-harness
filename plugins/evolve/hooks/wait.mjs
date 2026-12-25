// What a subagent waits with. It runs in the background of a subagent whose turn is over, so the
// wait costs no request. All who wait look at the same signs; whoever sees a new one first takes
// the run a step further for all of them.
import { beat, handedIn, nextFor, signs, stillWaits } from "./crew.mjs";
import { enter } from "./lock.mjs";
import { loadRun, noteFault, saveRun, tick } from "./run.mjs";

const PAUSE_MS = 1000;
/** Also without a sign: the main Agent may have started somebody, or a subagent have gone silent. */
const AT_LEAST_MS = 15_000;
/** How often one that waits shows that it is there, and how long the others get for it after a sleep. */
const BEAT_MS = 10_000;

const NOTHING = "Nothing is left to do. End your turn with one short sentence.";
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, PAUSE_MS);

/** Takes the run further if there is a sign for it, and asks for this subagent's next job. */
function look(scratchpad, id, first) {
  const seen = loadRun(scratchpad);
  const still =
    seen &&
    !first &&
    stillWaits(seen, id) &&
    signs(seen) === seen.signs &&
    Date.now() - Date.parse(seen.updated_at) < AT_LEAST_MS;
  if (still) return null;
  const leave = enter(scratchpad);
  try {
    const run = loadRun(scratchpad);
    if (!run) return NOTHING;
    if (run.status === "running") {
      if (first) handedIn(run, id);
      const now = signs(run);
      tick(run, { mayEnd: false });
      run.signs = now;
    }
    const text = nextFor(run, id);
    saveRun(run);
    return text;
  } catch (err) {
    // A subagent can do nothing about a fault in the script but end, which gives the main Agent's
    // hook its turn: that one has a word for the user (`rescue`).
    const run = loadRun(scratchpad);
    noteFault(run, err);
    saveRun(run);
    return NOTHING;
  } finally {
    leave();
  }
}

/** Blocks until there is something to say to the subagent. `once` only looks and may say no. */
export function waitForNext(scratchpad, id, { once = false } = {}) {
  let shown = 0;
  let since = Date.now();
  for (let first = true; ; first = false) {
    const now = Date.now();
    // The machine was asleep: everybody looks lost until they have shown up again.
    if (now - since > BEAT_MS) shown = 0;
    const woken = !first && shown === 0;
    since = now;
    if (now - shown > BEAT_MS) {
      beat(loadRun(scratchpad), id, !once);
      shown = now;
    }
    const text = woken ? null : look(scratchpad, id, first);
    if (text !== null) return text;
    if (once) return "Not yet.";
    for (let i = 0; i < (woken ? 5 : 1); i += 1) pause();
    if (woken) since = Date.now();
  }
}
