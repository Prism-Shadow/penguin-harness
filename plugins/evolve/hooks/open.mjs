// The open trials in the hands of whoever improves a program: he has them in full, and each time
// he runs his check command they run on his files, too. How they end is read off the program and
// never off his log: what the first result gets right has to stay right, and whatever still fails
// goes back to him, unless he says what is wrong with the trial. Somebody else decides about that.
// Further trials, the guard set, are only counted for him, except where he loses by them what the
// first result had.
import fs from "node:fs";
import path from "node:path";
import { hashTree, readJson, writeJson } from "./files.mjs";
import { packed } from "./lines.mjs";
import { asRuled, runTrials, trialsFile, valued } from "./trials.mjs";
import { keepsCount } from "./wishes.mjs";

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
const opened = (runDir, job) =>
  asRuled(valued(job.open.flatMap((name) => readJson(trialsFile(runDir, name)).trials)), job.ruled);
const guardOf = (runDir, job) =>
  job.guard ? asRuled(valued(readJson(trialsFile(runDir, job.guard)).trials), job.ruled) : [];
/**
 * The open trials the first result fails, by the count the author of a round had made: `ids`. One
 * that was ruled on since has another value now, so nobody knows it of that one.
 */
export function lostByFirst(runDir, job, ruled = {}) {
  const spec = readJson(path.join(job.dir, "job.json"));
  const passed = readJson(keptIn(runDir, job))?.first?.passed;
  if (!passed || !spec) return [];
  const since = (id) => JSON.stringify(ruled[id]) !== JSON.stringify(spec.ruled?.[id]);
  return opened(runDir, spec)
    .map((t) => t.id)
    .filter((id) => !passed.includes(id) && !since(id));
}
const print = (files) => (fs.existsSync(files) ? hashTree(files) : "");

/**
 * The trials he reads and the ones he only has counted. One of the guard set that the first result
 * gets right and his does not is his to read from then on: the user would lose by it, and nobody
 * can mend what he is not told of.
 */
function split(runDir, job, shown = []) {
  const guard = guardOf(runDir, job);
  return {
    trials: [...opened(runDir, job), ...guard.filter((t) => shown.includes(t.id))],
    hidden: guard.filter((t) => !shown.includes(t.id)),
  };
}
const among = (trials, { passed }) => trials.filter((t) => passed.includes(t.id));

/** Runs them once for every state of the files. */
export async function tryOpen(dir, runDir, job) {
  const files = filesOf(dir);
  const kept = readJson(keptIn(runDir, job)) ?? {};
  const all = [...opened(runDir, job), ...guardOf(runDir, job)];
  let outputs;
  for (const [name, at] of Object.entries(files)) {
    const of = print(at);
    if (kept[name]?.of === of) continue;
    const same = Object.values(kept).find((state) => state?.of === of);
    if (same && name !== "now") {
      kept[name] = same;
      continue;
    }
    const results = await runTrials(at, all, path.join(dir, `.trials-${name}`));
    kept[name] = { of, passed: all.flatMap((t) => (results[t.id].pass ? [t.id] : [])) };
    if (name === "now") outputs = results;
  }
  const { now, best, first } = kept;
  const lost = (by) => (t) => first.passed.includes(t.id) && !by.passed.includes(t.id);
  const before = kept.shown?.length ?? 0;
  kept.shown = guardOf(runDir, job)
    .filter((t) => kept.shown?.includes(t.id) || lost(best)(t) || lost(now)(t))
    .map((t) => t.id);
  const { trials, hidden } = split(runDir, job, kept.shown);
  if (kept.shown.length > before) layOpen(dir, trials);
  const [right, start] = [now, best].map((of) => among(trials, of).length);
  const [counted, counted_before] = [now, best].map((of) => among(hidden, of).length);
  if (
    // Nothing is lost that he had: what the first result gets right and the one he began with does not is still to come.
    !trials.some((t) => lost(now)(t) && !lost(best)(t)) &&
    counted >= counted_before &&
    !packed(files.now, files.best) &&
    keepsCount(dir, job.room) &&
    right >= (kept.good ?? start)
  ) {
    kept.good = right;
    fs.rmSync(path.join(dir, LAST_GOOD), { recursive: true, force: true });
    if (fs.existsSync(files.now))
      fs.cpSync(files.now, path.join(dir, LAST_GOOD), { recursive: true });
  }
  writeJson(keptIn(runDir, job), kept);
  if (hidden.length > 0)
    writeJson(path.join(dir, COUNT), {
      more_inputs: hidden.length,
      yours_gets_right: counted,
      the_one_you_started_from: counted_before,
    });
  if (!outputs) return;
  writeJson(
    path.join(dir, FAILING),
    trials
      .filter((t) => !now.passed.includes(t.id))
      .map((t) => ({
        id: t.id,
        input: t.stdin.length > 0 ? t.stdin : t.command,
        expected: t.expect,
        because: t.because,
        printed: outputs[t.id].output,
        ...(first.passed.includes(t.id) ? { the_first_result_gets_it_right: true } : {}),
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
 * it began with, without a loss on the guard set and without packed lines, is taken as far as it
 * came; the rest is no result.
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
  const { trials, hidden } = split(runDir, job, kept.shown);
  const lost = among(trials, first)
    .map((t) => t.id)
    .filter((id) => !now.passed.includes(id));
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
      `${lost.join(", ")}: the first result gets ${lost.length === 1 ? "this one" : "these"} right and yours does not. ${FAILING} shows what yours prints. Mend it for the whole kind of input, not for these words${fs.existsSync(path.join(dir, LAST_GOOD)) ? `, or take back what you changed last: your files as they were before it lie in ${LAST_GOOD}/` : ""}`,
    );
  if (bare.length > 0)
    errors.push(
      `${bare.join(", ")}: ${bare.length === 1 ? "this one still fails" : "these still fail"}. ${FAILING} shows what comes out. Mend the cause; or, where the task's words show that the trial itself is wrong, say so in \`wrong_trials\``,
    );
  const [counted, counted_before] = [now, best].map((of) => among(hidden, of).length);
  const fewer = counted < counted_before;
  if (fewer)
    errors.push(
      `of ${hidden.length} more inputs that nobody shows you, yours gets ${counted} right and the one you started from ${counted_before}, so a change has broken something that worked. Your files as they were before it lie in ${LAST_GOOD}/. Take back what you changed last, or make the same change in a smaller way, and run this again. Do not look for these inputs`,
    );
  const long = packed(filesOf(dir).now, filesOf(dir).best);
  if (long) errors.push(long);
  // The ones picked because the versions part on them say nothing about how it does on others.
  const own = new Set(
    job.open.filter((name) => !name.includes(FOUND)).flatMap((name) => idsIn(runDir, name)),
  );
  const count = (ids) => ids.filter((id) => own.has(id)).length;
  const counts = {
    of: count(trials.map((t) => t.id)),
    first: count(first.passed),
    now: count(now.passed),
  };
  const further =
    lost.length === 0 && !fewer && !long && among(trials, now).length > among(trials, best).length;
  return {
    errors: ended && further ? [] : errors,
    counts,
    passed: among(trials, now).map((t) => t.id),
    objections,
    ...(hidden.length > 0
      ? { guard: { of: hidden.length, from: counted_before, now: counted } }
      : {}),
    ...(kept.shown.length > 0 ? { shown: kept.shown } : {}),
    ...(bare.length > 0 ? { left: bare } : {}),
  };
}

/** Marks the name of a set that was found where the first versions part. */
export const FOUND = "found-";
const idsIn = (runDir, name) => readJson(trialsFile(runDir, name)).trials.map((t) => t.id);
