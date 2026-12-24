// The open trials in the hands of whoever improves a program: he has them in full, and each time
// he runs his check command they run on his files, too. How they end is read off the program and
// never off his log: what the first result gets right has to stay right, and whatever still fails
// goes back to him, unless he says what is wrong with the trial. Somebody else decides about that.
import fs from "node:fs";
import path from "node:path";
import { hashTree, readJson, writeJson } from "./files.mjs";
import { packed } from "./lines.mjs";
import { asRuled, runTrials, trialsFile, valued } from "./trials.mjs";

/** The trials that fail with his files, written anew by every check. */
export const FAILING = "failing.json";
/** How many of the inputs he is never shown come out right, with his files and with what he began with. */
export const COUNT = "guard.json";
/** His program as it was when a check last found that nothing was lost. */
export const LAST_GOOD = "last-good";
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
  asRuled(valued(job.open.flatMap((name) => readJson(trialsFile(runDir, name)).trials)), job.ruled);
const guardOf = (runDir, job) =>
  job.guard ? valued(readJson(trialsFile(runDir, job.guard)).trials) : [];
const print = (files) => (fs.existsSync(files) ? hashTree(files) : "");

/** Runs them once for every state of the files. */
export async function tryOpen(dir, runDir, job) {
  const trials = trialsOf(runDir, job);
  const files = filesOf(dir);
  const guard = guardOf(runDir, job);
  const kept = readJson(keptIn(runDir, job)) ?? {};
  const outputs = {};
  for (const [name, at] of Object.entries(files)) {
    const of = print(at);
    if (kept[name]?.of === of) continue;
    const results = await runTrials(at, trials, path.join(dir, `.trials-${name}`));
    kept[name] = { of, passed: trials.flatMap((t) => (results[t.id].pass ? [t.id] : [])) };
    if (name === "now") for (const t of trials) outputs[t.id] = results[t.id].output;
    if (name === "first" || guard.length === 0) continue;
    const more = await runTrials(at, guard, path.join(dir, `.trials-${name}`));
    kept[name].guard = guard.filter((t) => more[t.id].pass).length;
  }
  const { now, best, first } = kept;
  const lost = first.passed.some((id) => !now.passed.includes(id));
  if (
    !lost &&
    !(now.guard < best.guard) &&
    !packed(files.now, files.best) &&
    now.passed.length >= (kept.good ?? best.passed.length)
  ) {
    kept.good = now.passed.length;
    fs.rmSync(path.join(dir, LAST_GOOD), { recursive: true, force: true });
    if (fs.existsSync(files.now))
      fs.cpSync(files.now, path.join(dir, LAST_GOOD), { recursive: true });
  }
  writeJson(keptIn(runDir, job), kept);
  if (guard.length > 0)
    writeJson(path.join(dir, COUNT), {
      more_inputs: guard.length,
      yours_gets_right: kept.now.guard,
      the_one_you_started_from: kept.best.guard,
    });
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

const plain = (text) => String(text).normalize("NFKC").replace(/\s+/g, "");
const isText = (v) => typeof v === "string" && v.trim() !== "";

/** What is missing from an objection to a trial, or null. */
function wrongObjection(o, trial, job) {
  if (job.ruled?.[trial.id])
    return "somebody else has looked into this trial already, and it stands";
  if (!isText(o.why)) return "`why` is empty";
  if (!isText(o.words) || !plain(job.task_text).includes(plain(o.words)))
    return "`words` must be words of the task, copied exactly";
  const values = Array.isArray(o.right) ? o.right : [];
  if (
    o.right !== null &&
    (values.length !== trial.expect.length || !values.every((v) => `${v ?? ""}`.trim()))
  )
    return `\`right\` needs ${trial.expect.length} value${trial.expect.length === 1 ? "" : "s"}, or null when the task leaves it open`;
  return null;
}

/**
 * What is against handing the work in, how many trials pass, and which of those that fail he holds
 * to be wrong. `ended`: he has stopped. Work that lost nothing and gets more right than the result
 * it began with, without a loss on the guard set and without packed lines, is taken as far as it came; the rest is no result.
 */
export function openRun(dir, runDir, job, { ended = false } = {}) {
  const kept = readJson(keptIn(runDir, job));
  if (!kept || kept.now.of !== print(filesOf(dir).now))
    return { errors: ["the files were changed after the last check; run it again"] };
  const { now, best, first } = kept;
  if (now.of === best.of)
    return {
      errors: [
        "the files are those of the result you started from. That one is there already; hand in a better one",
      ],
    };
  const trials = trialsOf(runDir, job);
  const lost = first.passed.filter((id) => !now.passed.includes(id));
  const failing = trials.filter((t) => !now.passed.includes(t.id) && !lost.includes(t.id));
  const { wrong_trials } = readJson(path.join(dir, "log.json")) ?? {};
  const listed = Array.isArray(wrong_trials) ? wrong_trials.filter((o) => isText(o?.id)) : [];
  const errors = [];
  const [bare, objections] = [[], []];
  for (const trial of failing) {
    const objection = listed.find((o) => o.id === trial.id);
    const wrong = objection && wrongObjection(objection, trial, job);
    if (wrong) errors.push(`log.json, wrong_trials, ${trial.id}: ${wrong}`);
    else if (objection) {
      const { id, right, words, why } = objection;
      objections.push({ id, right: right?.map(String) ?? null, words, why });
    } else bare.push(trial.id);
  }
  if (lost.length > 0)
    errors.push(
      `${lost.join(", ")}: the first result gets ${lost.length === 1 ? "this one" : "these"} right and yours does not. ${FAILING} shows what yours prints. Mend it for the whole kind of input, not for these words`,
    );
  if (bare.length > 0)
    errors.push(
      `${bare.join(", ")}: ${bare.length === 1 ? "this one still fails" : "these still fail"}. ${FAILING} shows what comes out. Mend the cause; or, where the task's words show that the trial itself is wrong, say so in \`wrong_trials\``,
    );
  const guard = guardOf(runDir, job).length;
  const fewer = guard > 0 && now.guard < best.guard;
  if (fewer)
    errors.push(
      `of ${guard} more inputs that nobody shows you, yours gets ${now.guard} right and the one you started from ${best.guard}, so a change has broken something that worked. Your files as they were before it lie in ${LAST_GOOD}/. Take back what you changed last, or make the same change in a smaller way, and run this again. Do not look for these inputs`,
    );
  const long = packed(filesOf(dir).now, filesOf(dir).best);
  if (long) errors.push(long);
  // The ones picked because the versions part on them say nothing about how it does on others.
  const counted = new Set(
    job.open.filter((name) => !name.includes(FOUND)).flatMap((name) => idsIn(runDir, name)),
  );
  const count = (ids) => ids.filter((id) => counted.has(id)).length;
  const counts = {
    of: count(trials.map((t) => t.id)),
    first: count(first.passed),
    now: count(now.passed),
  };
  const further = lost.length === 0 && !fewer && !long && now.passed.length > best.passed.length;
  return {
    errors: ended && further ? [] : errors,
    counts,
    objections,
    ...(guard > 0 ? { guard: { of: guard, from: best.guard, now: now.guard } } : {}),
    ...(bare.length > 0 ? { left: bare } : {}),
  };
}

/** Marks the name of a set that was found where the first versions part. */
export const FOUND = "found-";
const idsIn = (runDir, name) => readJson(trialsFile(runDir, name)).trials.map((t) => t.id);
