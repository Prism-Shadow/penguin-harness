// The open trials in the hands of whoever improves a program: he has them in full, and each time
// he runs his check command they run on his files, too. What the first result gets right has to
// stay right, and no fewer may pass than with the result he started from.
import fs from "node:fs";
import path from "node:path";
import { hashTree, readJson, writeJson } from "./files.mjs";
import { runTrials, trialsFile, valued } from "./trials.mjs";

/** The trials that fail with his files, written anew by every check. */
export const FAILING = "failing.json";
/** The trials as he reads them. */
export const layOpen = (dir, trials) =>
  writeJson(
    path.join(dir, "trials.json"),
    valued(trials).map(({ id, command, stdin, last_line_only, expect, because }) => ({
      id,
      command,
      ...(stdin.length > 0 ? { stdin } : {}),
      ...(last_line_only ? { last_line_only } : {}),
      expected: expect,
      because,
    })),
  );

const keptIn = (runDir, job) => path.join(runDir, "open", `${job.id}.json`);
/** The work of a job, and the results it is held against: the first one lies there where it is another. */
const filesOf = (dir) => ({
  now: path.join(dir, "files"),
  best: path.join(dir, "best", "files"),
  first: path.join(dir, fs.existsSync(path.join(dir, "first")) ? "first" : "best", "files"),
});
const trialsOf = (runDir, job) =>
  valued(job.open.flatMap((name) => readJson(trialsFile(runDir, name)).trials));
const print = (files) => (fs.existsSync(files) ? hashTree(files) : "");

/** Runs them once for every state of the files. */
export async function tryOpen(dir, runDir, job) {
  const trials = trialsOf(runDir, job);
  const files = filesOf(dir);
  const kept = readJson(keptIn(runDir, job)) ?? {};
  const outputs = {};
  for (const [name, at] of Object.entries(files)) {
    const of = print(at);
    if (kept[name]?.of === of) continue;
    const results = await runTrials(at, trials, path.join(dir, `.trials-${name}`));
    kept[name] = { of, passed: trials.flatMap((t) => (results[t.id].pass ? [t.id] : [])) };
    if (name === "now") for (const t of trials) outputs[t.id] = results[t.id].output;
  }
  writeJson(keptIn(runDir, job), kept);
  if (Object.keys(outputs).length === 0) return;
  const right = (name, t) => kept[name].passed.includes(t.id);
  writeJson(
    path.join(dir, FAILING),
    trials
      .filter((t) => !right("now", t))
      .map((t) => ({
        id: t.id,
        input: t.stdin.length > 0 ? t.stdin : t.command,
        expected: t.expect,
        because: t.because,
        printed: outputs[t.id],
        ...(right("first", t) ? { the_first_result_gets_it_right: true } : {}),
      })),
  );
}

/** How many pass, and what is against handing the work in. */
export function openRun(dir, runDir, job) {
  const kept = readJson(keptIn(runDir, job));
  if (!kept || kept.now.of !== print(filesOf(dir).now))
    return { errors: ["the files were changed after the last check; run it again"] };
  const { now, best, first } = kept;
  const lost = first.passed.filter((id) => !now.passed.includes(id));
  const errors = [];
  if (lost.length > 0)
    errors.push(
      `${lost.join(", ")}: the first result gets ${lost.length === 1 ? "this one" : "these"} right and yours does not. ${FAILING} shows what yours prints. Mend it for the whole kind of input, not for these words`,
    );
  else if (now.passed.length < best.passed.length)
    errors.push(
      `${now.passed.length} trials pass with yours, ${best.passed.length} with the result you started from; ${FAILING} has the ones that fail`,
    );
  const of = trialsOf(runDir, job).length;
  return { errors, counts: { of, first: first.passed.length, now: now.passed.length } };
}
