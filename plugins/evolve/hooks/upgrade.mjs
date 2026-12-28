// From a confirmed gain to a new version: what worked becomes a lesson, and the lesson has to do
// help on another task of the kind, where fresh subagents work four times with it and four times
// without. Before that somebody who has nothing but the lesson and that task says whether he can
// follow it.
import path from "node:path";
import fs from "node:fs";
import { isOwnSkill, lastRunOfSkill, stateDir } from "./agent-state.mjs";
import { lessonBrief, readerBrief, workBrief } from "./briefs.mjs";
import {
  isMeasured,
  openSets,
  openTrials,
  ruled,
  textOf,
  thawTrials,
  wishesFor,
} from "./cases.mjs";
import { canBeKept, cleaned, exampleOf, pageOf } from "./example.mjs";
import { keepBrief, keptReaderBrief } from "./example-briefs.mjs";
import {
  lengthOf,
  readJson,
  readText,
  sha256,
  visiblePath,
  writeJson,
  writeText,
} from "./files.mjs";
import { copyWork, roomFor } from "./jobs.mjs";
import { LONGEST_PAGE, skillFile } from "./lesson.mjs";
import { answerOf, judge } from "./judges.mjs";
import { lostByFirst } from "./open.mjs";
import { hasProgram } from "./lines.mjs";
import { workOf } from "./mend.mjs";
import { helpful } from "./score.mjs";
import { sound } from "./sound.mjs";
import { linesOfTries, roomOfTries } from "./try-lines.mjs";
import {
  activeJob,
  doneJob,
  frozenWork,
  givenUp,
  need,
  pending,
  resultOf,
  runDir,
  want,
  wantTask,
} from "./steps.mjs";
import { longestFirst, replaced } from "./private.mjs";
import { workspaceFor } from "./workspace.mjs";

export const skillPath = (run, name) =>
  path.join(stateDir(run.agent_dir), "skills", name, "SKILL.md");
/** The files of the Skill a lesson becomes, `[{ path, text }]`: its page, and the example it came with. */
export function skillFiles(run, lesson) {
  const page = (text) => skillFile({ ...lesson, text }, skillText(run, lesson.name));
  if (!lesson.example) return [{ path: "SKILL.md", text: page(lesson.text) }];
  const c = run.cases.find((k) => lesson.example_of === k.at);
  const own = c === run.cases[0];
  const list = privateFor(run, lesson);
  // What is private may stand where a long input is cut off on the page.
  const { text, tests } = JSON.parse(JSON.stringify(lesson), (_, v) =>
    typeof v === "string" ? replaced(v, list) : v,
  );
  return cleaned(
    [
      { path: "SKILL.md", text: page(pageOf(run.language, { text, own, tests, room: run.room })) },
      ...exampleFiles(run, c, lesson.example),
    ],
    list,
  );
}
/** What was put into the Agent, for whoever checks later that it is what was tried. */
export function keptOf(run, lesson) {
  const files = skillFiles(run, lesson).map((f) => [f.path, sha256(f.text)]);
  return { files: Object.fromEntries(files), private: privateFor(run, lesson) };
}
/** Laid down once: a trial can still be ruled on while the Skill is tried, and what is kept is what was tried. */
function exampleFiles(run, c, step) {
  const file = path.join(runDir(run), "example", `${step}.json`);
  if (!fs.existsSync(file)) writeJson(file, { files: laidDown(run, c, step) });
  return readJson(file).files;
}
const laidDown = (run, c, step) =>
  exampleOf({
    task: c.task,
    work: frozenWork(run, step),
    trials: openTrials(run, c),
    lost: lostByFirst(runDir(run), activeJob(run, (c.gain ?? c.best).step), c.ruled),
  });
/** Private whatever anybody says: where the user's Workspace lies; and what was named in an earlier text. */
const knownPrivate = (run) => [
  ...longestFirst(
    [...new Set([run.workspace, visiblePath(run.workspace), run.copy, run.agent_dir])]
      .filter(Boolean)
      .map((words) => ({ words, instead: "/workspace" })),
  ),
  ...(run.private ?? []),
];
/** All that was named in an example, in the order in which it was found. */
export const privateFor = (run, lesson) => [
  ...knownPrivate(run),
  ...lesson.private,
  ...(run.read?.private ?? []),
];
const skillText = (run, name) => readText(skillPath(run, name));

/** A try at a task, by the current version or with a lesson. */
export function wantWork(run, step, task, lesson) {
  wantTask(run, step, (dir, real) => {
    if (lesson?.kind === "skill")
      for (const f of skillFiles(run, lesson)) writeText(path.join(real, "skill", f.path), f.text);
    else if (lesson) writeText(path.join(real, "instruction.md"), `${lesson.text}\n`);
    return workBrief({ dir, workspace: workspaceFor(run), task, lesson });
  });
}

const descriptionOf = (text) => /^description:\s*(.*)$/m.exec(text)?.[1] ?? "";

/**
 * Has the lesson written from the baseline and the best result of a case; null until it is there.
 * It does not wait for the gain to be confirmed: until then it has the points of the last judge.
 *
 * What is kept of a program is the program, with a page beside it, and it is tried on the `next`
 * task. Where there is no other task it would be tried on the one it solves, which shows nothing;
 * then, and for everything that is no program, it is a page of advice. `{ unkept }` says why
 * nothing could be written down.
 */
export function lessonOf(run, c, next) {
  const step = `${c.at}lesson`;
  const skills = path.join(stateDir(run.agent_dir), "skills");
  const all = fs.existsSync(skills) ? fs.readdirSync(skills) : [];
  // What goes straight to the judges who confirm its gain has no score before they are through.
  const gain =
    c.gain ??
    (c.asked
      ? { step: c.asked, from: c.first.score }
      : { step: c.best.step, from: c.start_score, to: c.best.score });
  const withExample = (name) => fs.existsSync(path.join(skills, name, "example"));
  // Of a program the tests say what became better and why it lost points, not whoever learns from it.
  const better = workOf(gain);
  const made = [c.base, better].some((s) => hasProgram(path.join(frozenWork(run, s), "files")));
  const mayKeep = made && isMeasured(c) && canBeKept(path.join(frozenWork(run, better), "files"));
  if (mayKeep && !next && !activeJob(run, step)) return null;
  const keeps = mayKeep && next && !next.none;
  // What somebody objects to in a test of the example is decided first: a wrong value would be kept.
  const round = keeps && !activeJob(run, step) && c.rounds.find((r) => r.step === gain.step);
  if (round && ruled(run, c, round) === null) return null;
  // A page would leave the example of another task standing beside it.
  const own = all.filter(
    (name) =>
      isOwnSkill(run.agent_dir, name) && skillText(run, name) && (keeps || !withExample(name)),
  );
  const spec = {
    task_text: textOf(c),
    ...(made ? {} : { causes_known: c.first.causes }),
    checks: c.standard.flatMap((k) => [...k.checks, ...(k.levels ?? [])]),
    secrets: (c.key?.conclusions ?? []).flatMap((k) => (k.value ? [k.value] : [])),
    taken: all.filter((name) => !own.includes(name)),
    ...(keeps ? { example: triedBy(run, c, better), known_private: knownPrivate(run) } : {}),
  };
  if (keeps && givenUp(run, step) && !activeJob(run, step).offline) return { unkept: "unwritten" };
  need(run, step, "lesson", spec, (dir, check, real) => {
    copyWork(frozenWork(run, c.base), path.join(real, "before"));
    if (keeps)
      for (const f of cleaned(exampleFiles(run, c, better), knownPrivate(run)))
        writeText(path.join(real, f.path), f.text);
    else copyWork(frozenWork(run, better), path.join(real, "after"));
    const { from, to } = gain;
    writeJson(path.join(real, "gained.json"), {
      points: c.standard.map((k, i) => ({
        criterion: k.name,
        before: from.points[i],
        ...(to ? { after: to.points[i] } : {}),
        of: k.points,
      })),
      lost_at_first: c.first.missing.map(({ asked, why }) => ({ asked, why })),
      causes: c.first.causes,
    });
    for (const r of c.rounds.filter((k) => k.helped || k.step === gain.step))
      writeJson(path.join(real, "rounds", `round-${r.n}.json`), resultOf(run, r.step));
    if (gain.mended)
      writeJson(path.join(real, "rounds", "corrected.json"), resultOf(run, gain.mended));
    for (const name of own)
      writeText(path.join(real, "own", name, "SKILL.md"), skillText(run, name));
    const { longer, unclear } = run;
    const before = (longer ?? unclear)?.text;
    if (before) writeText(path.join(real, "text-before.md"), `${before}\n`);
    const known = own.map((name) => ({ name, description: descriptionOf(skillText(run, name)) }));
    const again = { dir, longer, unclear: unclear?.steps };
    if (keeps)
      return keepBrief({
        dir,
        check,
        task: c.task,
        lang: run.language,
        own: known,
        again,
        longest: LONGEST_PAGE,
      });
    return lessonBrief({
      dir,
      check,
      ...again,
      program: made,
      known: c.first.causes.length,
      length: {
        first: lengthOf(answerOf(run, c.base)),
        better: lengthOf(answerOf(run, better)),
      },
      task: c.task,
      lang: run.language,
      own: known,
    });
  });
  if (!doneJob(run, step)) return null;
  const lesson = resultOf(run, step);
  return lesson.example ? { ...lesson, example_of: c.at } : lesson;
}
/** What the check command of an example runs: every test there is of the task, on the program. */
const triedBy = (run, c, step) => ({
  step,
  sets: [
    ...openSets(c),
    ...(c.held?.set ? [`${c.at}${c.held.set}`] : []),
    ...(c.guard?.set ? [c.guard.set] : []),
  ],
  ruled: c.ruled,
});

/**
 * The task a lesson is tried on: the one kept from the run that last wrote this Skill, so that a
 * new lesson does not push the old one out; else the next case; else, where the task has no
 * second of its kind, the task itself, done again from nothing.
 */
export function trialCase(run, lesson, next, c) {
  const kept = lesson.kind === "skill" ? lastRunOfSkill(run.agent_dir, lesson.name) : null;
  if (kept?.exam?.standard) {
    const { trials, ...exam } = kept.exam;
    thawTrials(run, "kept-", trials);
    return { id: "kept", at: "kept-", kept_from: kept.run, ...exam };
  }
  return next?.none ? { ...c, at: `${c.at}again-`, sets_at: c.at, retest: true } : next;
}

/**
 * What a fresh reader, who has only a lesson and the task it will be tried on, says of it: `steps`
 * he cannot carry out, `[{ step, why }]`, and what is `private` in a worked example. Null while he
 * reads. A page nobody came back from counts as clear; an example nobody has looked through is not
 * kept, and neither is one that fails without what is private in it.
 */
export function readBy(run, lesson, c) {
  const step = `${c.at}read-1`;
  const { text } = lesson;
  const from = lesson.example && run.cases.find((k) => k.at === lesson.example_of);
  const spec = {
    text,
    task_text: textOf(c),
    ...(from
      ? {
          example: triedBy(run, from, lesson.example),
          known_private: privateFor(run, lesson),
        }
      : {}),
  };
  want(run, step, "read", spec, (dir, check, real) => {
    if (!from) return readerBrief({ dir, check, task: c.task, text, lang: run.language });
    for (const f of skillFiles(run, lesson)) writeText(path.join(real, "skill", f.path), f.text);
    return keptReaderBrief({ dir, check, task: c.task, text, lang: run.language });
  });
  if (pending(run, step)) return null;
  const found = resultOf(run, step);
  if (!from) return { steps: found?.cannot ?? [] };
  if (!found) return { steps: [], unkept: "unwritten" };
  if (found.cannot_replace) return { steps: [], unkept: "private" };
  return { steps: found.cannot, private: found.private };
}

/** How often a task is done with a lesson, and how often without it. */
export const TRIES = 4;
/** One judge reads so many of either kind: all of them at once are too many to read closely. */
const FOR_ONE = 2;
const tries = (c, name) => Array.from({ length: TRIES }, (_, i) => `${c.at}${name}-${i + 1}`);

/** Has a lesson tried at a case, beside the tries without it; returns the steps. */
export function withLesson(run, lesson, c) {
  const steps = tries(c, "with");
  for (const step of steps) wantWork(run, step, c.task, lesson);
  return steps;
}

/**
 * How long the answers of the tries are with a lesson and without it, and whether that is more
 * than an improved answer may grow: a lesson that only makes answers longer teaches padding. Null
 * until all are there.
 */
export function lengthsOf(run, lesson, c) {
  const of = (steps) =>
    steps.every((s) => doneJob(run, s)) &&
    Math.round(steps.reduce((n, s) => n + lengthOf(answerOf(run, s)), 0) / steps.length);
  const [from, to] = [of(withoutLesson(run, c)), of(withLesson(run, lesson, c))];
  return from === false || to === false ? null : { from, to, over: to > roomFor(from) };
}

/** Tries a lesson out; null until it is known, else `{ helps, from, to, name, kind }`. */
export function tryOut(run, lesson, c) {
  const without = withoutLesson(run, c);
  const with_ = withLesson(run, lesson, c);
  if (![...without, ...with_].every((s) => doneJob(run, s))) return null;
  const measured = sound(run, c, without);
  if (!measured) return null;
  const { over, ...length } = lengthsOf(run, lesson, c);
  const lines = linesOfTries(
    ...[without, with_].map((steps) => steps.map((s) => frozenWork(run, s))),
    {
      wishes: wishesFor(run, run.cases[0]),
      text: textOf(c),
    },
  );
  const about = {
    length,
    ...(lines ? { lines } : {}),
    kind: c.retest ? "retest" : "sibling",
    ...(c.title && !c.retest ? { name: c.title } : {}),
    ...(c.kept_from ? { kept_from: c.kept_from } : {}),
  };
  if (measured.few) return { helps: false, few: true, ...about };
  // Where a script counts most of the points, a second reader adds little.
  const count = isMeasured(c) ? 1 : 2;
  const groups = Array.from({ length: TRIES / FOR_ONE }, (_, i) =>
    [without, with_].map((steps) => steps.slice(i * FOR_ONE, (i + 1) * FOR_ONE)),
  );
  const sheets = groups.map((group, i) =>
    judge(run, measured, `${c.at}try-${i + 1}`, group.flat(), { count, lesson }),
  );
  if (!sheets.every(Boolean)) return null;
  const judges = groups.flatMap(([a, b], i) =>
    sheets[i].map(({ scores }) => ({
      without: a.map((step) => scores[step]),
      with: b.map((step) => scores[step]),
    })),
  );
  const found = helpful(judges);
  return {
    ...found,
    ...(found.helps && !over && lines?.over ? { helps: false, too_long: true } : {}),
    // It was sent back once for that and did not get better.
    ...(over ? { helps: false, longer: true } : {}),
    ...about,
    judges,
  };
}

/**
 * Notes how long a program for a task like `c` may get, which the page of an example says; false
 * until the tries without it are there.
 */
export function roomKnown(run, c) {
  if (run.room !== undefined) return true;
  const steps = tries(c, "without");
  if (!steps.every((s) => doneJob(run, s))) return false;
  const dirs = steps.map((s) => frozenWork(run, s));
  run.room = roomOfTries(dirs, wishesFor(run, run.cases[0]));
  return true;
}

/** The current version's tries at a case; they need nothing but its words, so they start as soon as it is written. */
export function withoutLesson(run, c) {
  const steps = tries(c, "without");
  for (const step of steps) wantWork(run, step, c.task);
  return steps;
}
