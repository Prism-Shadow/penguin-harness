// Which jobs go first when the harness has no room for all that are ready. Everything here is read
// off the name of a step and where the run stands, so the same state always gives the same order.
import { batchOf, GUARD } from "./cases.mjs";

/** `case-1-round-2` is the second `round` of the first further task: `{ k, name, n, guard, again }`. */
export function partsOfStep(step) {
  const author = /^case-(\d+)$/.exec(step);
  if (author) return { k: Number(author[1]), name: "case" };
  const [, k = "0", rest] = /^(?:case-(\d+)-)?(.*)$/.exec(step);
  const [, kept, again, guard, name, n] =
    /^(kept-)?(again-)?(guard-)?([a-z]+)(?:-(\d+))?/.exec(rest) ?? [];
  return { k: Number(k), name, n: Number(n), kept, again, guard: guard === GUARD };
}

/** What a lesson is and what is done with it. */
const OF_LESSON = new Set(["lesson", "read", "with", "recount", "rework", "try"]);

/** The later in this list, the longer a job can wait. */
const [FIRST, NOW, MORE, NEXT, BESIDE, AHEAD, LAST] = [0, 1, 2, 3, 4, 5, 6];

/** How far a step is from what the user waits for. */
function rankOf(run, step) {
  const at = run.at ?? 0;
  const c = run.cases[at];
  const { k, name, n, guard, kept, again } = partsOfStep(step);
  if (["base", "look", "mend", "recheck"].includes(name)) return FIRST;
  // A confirmed gain is worth nothing to the Agent until its lesson has been tried.
  const tried = Boolean(kept || again || k > at);
  if (OF_LESSON.has(name) || (tried && name === "without")) {
    if (c?.gain) return NOW;
    if (OF_LESSON.has(name)) return AHEAD;
    return LAST;
  }
  if (guard) return BESIDE;
  if (k > at) return name === "case" ? NEXT : AHEAD;
  // Sealed trials are needed when the round they are written beside is done.
  if (["trials", "solve"].includes(name) && batchOf(n) > 1) return BESIDE;
  if (name === "dispute" && n > 1) return BESIDE;
  if (name === "inputs") return BESIDE;
  return name === "more" ? MORE : NOW;
}
/** Whether the next score waits for a job of this step. */
export const isUrgent = (run, step) => rankOf(run, step) <= NOW;

/** Jobs in the order they are given out; those of one rank stay in the order they were issued. */
export const inOrder = (run, jobs) =>
  jobs
    .map((job, i) => ({ job, i, rank: rankOf(run, job.step) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ job }) => job);
