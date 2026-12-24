// The input a good program still gets wrong. One that passes nearly all open trials shows whoever
// improves it only the few kinds of fault those happen to meet. So two people try to break it: their
// check command runs what they found on it, and a trial it passes is none. What must come out is
// worked out again by somebody who has not seen the program (cases.mjs), since a wrong value looks
// just like a fault.
import path from "node:path";
import { readJson, readText, sha256, writeJson } from "./files.mjs";
import { least, readTrials, runTrials } from "./trials.mjs";

const HANDED = "trials.json";
/** The program they try to break, in their own folder. */
export const BROKEN = "work";
const keptIn = (runDir, job) => path.join(runDir, "open", `${job.id}.json`);
const print = (dir) => sha256(readText(path.join(dir, HANDED)) ?? "");
const inputs = (list) => list.map((i) => `trials[${i}]`).join(", ");

/** What an author has written down, whether it fails or not. */
function read(dir, job) {
  const value = readJson(path.join(dir, HANDED));
  if (!value) return { errors: [`${HANDED} is missing or is not valid JSON`] };
  const few = typeof value.tried === "string" && value.tried.trim() !== "";
  const { trials, errors } = readTrials(value, job.criteria, job.asked, { chosen: true, few });
  if (errors) return { errors };
  const bare = trials.flatMap((t, i) => (t.expect ? [] : [i]));
  if (bare.length > 0) return { errors: [`${inputs(bare)}: give \`expect\`, not a \`statement\``] };
  return { trials, few };
}

/** Runs what is written down on the program, once for every state of the file. */
export async function tryBreak(dir, runDir, job) {
  const { trials } = read(dir, job);
  const of = print(dir);
  if (!trials || readJson(keptIn(runDir, job))?.of === of) return;
  const named = trials.map((t, i) => ({ ...t, id: `${i}` }));
  const files = path.join(dir, BROKEN, "files");
  const results = await runTrials(files, named, path.join(dir, ".trials-now"));
  const passed = named.flatMap((t, i) => (results[t.id].pass ? [i] : []));
  writeJson(keptIn(runDir, job), { of, passed });
}

/**
 * The trials the program fails, or what is missing. Whoever stops with some that it passes has
 * found the others all the same.
 */
export function readBroken(dir, runDir, job, ended) {
  const { trials, few, errors } = read(dir, job);
  if (errors) return { errors };
  const kept = readJson(keptIn(runDir, job));
  if (kept?.of !== print(dir))
    return { errors: [`${HANDED} was changed after the last check; run it again`] };
  const found = trials.filter((_, i) => !kept.passed.includes(i));
  if (!ended && kept.passed.length > 0)
    return {
      errors: [
        `${inputs(kept.passed)}: the program prints what you expect here, so ${kept.passed.length === 1 ? "this one shows" : "these show"} no fault. Put others in their place, or take them out`,
      ],
    };
  if (!ended && !few && found.length < least(job.asked))
    return { errors: [`${found.length} trials fail, ${least(job.asked)} at least are needed`] };
  return { result: { trials: found } };
}
