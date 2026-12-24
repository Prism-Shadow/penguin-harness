// What a result has lost: trials that an earlier one passes and it does not. A new version that
// does the difficult things better and fails at a plain one is a step back for whoever uses it, so
// it is not taken. Its author learns how many it is and never which; the rest he has to find with
// tests of his own.
import fs from "node:fs";
import path from "node:path";
import { hashTree, readJson, writeJson } from "./files.mjs";
import { runTrials } from "./trials.mjs";

/** The trials with a fixed value: a script alone says how they end. */
export const valued = (trials) => trials.filter((t) => t.expect);

/** How many trials the files in `now` fail that one of the `earlier` ones passes. */
export async function countLosses(now, earlier, trials, scratch) {
  const run = (files, some) => runTrials(files, some, scratch);
  const results = await run(now, valued(trials));
  let failed = valued(trials).filter((t) => !results[t.id].pass);
  const tried = failed.length;
  for (const files of earlier) {
    if (failed.length === 0) break;
    const before = await run(files, failed);
    failed = failed.filter((t) => !before[t.id].pass);
  }
  return tried - failed.length;
}

/** The count is kept with the files it was taken of: a hook reads it and never runs a program. */
const print = (files) => (fs.existsSync(files) ? hashTree(files) : "");
export const keepLosses = (file, files, count) => writeJson(file, { of: print(files), count });
/** How many there are, or null when these files have not been tried. */
export const knownLosses = (file, files) => {
  const kept = readJson(file);
  return kept?.of === print(files) ? kept.count : null;
};

/** The ids of a set that `was` passes and `is` does not. */
export const lostBetween = (ids, was, is) => ids.filter((id) => was[id] === true && !is[id]);
