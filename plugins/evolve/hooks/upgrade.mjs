// From a confirmed gain to a new version: what worked becomes a lesson, and the lesson has to do
// no harm on another task of the kind, where fresh subagents work twice with it and twice without.
import path from "node:path";
import fs from "node:fs";
import { isOwnSkill, lastRunOfSkill, stateDir } from "./agent-state.mjs";
import { lessonBrief, workBrief } from "./briefs.mjs";
import { isMeasured, textOf, thawTrials } from "./cases.mjs";
import { readText, visiblePath, writeJson, writeText } from "./files.mjs";
import { copyWork } from "./jobs.mjs";
import { skillFile } from "./lesson.mjs";
import { judge } from "./judges.mjs";
import { harmless } from "./score.mjs";
import { doneJob, frozenWork, need, resultOf } from "./steps.mjs";

export const skillPath = (run, name) =>
  path.join(stateDir(run.agent_dir), "skills", name, "SKILL.md");
export const candidateFile = (run, lesson) =>
  skillFile(lesson, readText(skillPath(run, lesson.name)));
const skillText = (run, name) => readText(skillPath(run, name));

/** A try at a task, by the current version or with a lesson. */
export function wantWork(run, step, task, lesson) {
  need(run, step, "work", {}, (dir, _check, real) => {
    if (lesson?.kind === "skill")
      writeText(path.join(real, "skill", "SKILL.md"), candidateFile(run, lesson));
    else if (lesson) writeText(path.join(real, "instruction.md"), `${lesson.text}\n`);
    const closed = run.best && run.best !== "base" ? (run.delivered?.files ?? []) : [];
    return workBrief({ dir, workspace: visiblePath(run.workspace), task, lesson, closed });
  });
}

const descriptionOf = (text) => /^description:\s*(.*)$/m.exec(text)?.[1] ?? "";

/**
 * Has the lesson written from the baseline and the best result of a case; null until it is there.
 * It does not wait for the gain to be confirmed: until then it has the points of the last judge.
 */
export function lessonOf(run, c) {
  const step = `${c.at}lesson`;
  const skills = path.join(stateDir(run.agent_dir), "skills");
  const all = fs.existsSync(skills) ? fs.readdirSync(skills) : [];
  // A program has no score of its own before the judges who confirm its gain are through.
  const gain = c.gain ?? { step: c.best.step, from: c.start_score, to: c.best.score };
  const own = all.filter((name) => isOwnSkill(run.agent_dir, name) && skillText(run, name));
  const spec = {
    task_text: textOf(c),
    checks: c.standard.flatMap((k) => [...k.checks, ...(k.levels ?? [])]),
    secrets: (c.key?.conclusions ?? []).flatMap((k) => (k.value ? [k.value] : [])),
    taken: all.filter((name) => !own.includes(name)),
  };
  need(run, step, "lesson", spec, (dir, check, real) => {
    copyWork(frozenWork(run, c.base), path.join(real, "before"));
    copyWork(frozenWork(run, gain.step), path.join(real, "after"));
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
    for (const name of own)
      writeText(path.join(real, "own", name, "SKILL.md"), skillText(run, name));
    return lessonBrief({
      dir,
      check,
      task: c.task,
      lang: run.language,
      own: own.map((name) => ({ name, description: descriptionOf(skillText(run, name)) })),
    });
  });
  return doneJob(run, step) ? resultOf(run, step) : null;
}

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

/** Has a lesson tried twice at a case, beside the two tries without it; returns the steps. */
export function withLesson(run, lesson, c) {
  const steps = [1, 2].map((n) => `${c.at}with-${n}`);
  for (const step of steps) wantWork(run, step, c.task, lesson);
  return steps;
}

/** Tries a lesson out; null until it is known, else `{ harmless, from, to, name, kind }`. */
export function tryOut(run, lesson, c) {
  const without = withoutLesson(run, c);
  const with_ = withLesson(run, lesson, c);
  const steps = [...without, ...with_];
  if (!steps.every((s) => doneJob(run, s))) return null;
  // Where a script counts most of the points, a second reader adds little.
  const count = isMeasured(c) ? 1 : 2;
  const sheets = judge(run, c, `${c.at}try`, steps, { count, lesson });
  if (!sheets) return null;
  const of = (list) => (s) => list.map((step) => s.scores[step]);
  const judges = sheets.map((s) => ({ without: of(without)(s), with: of(with_)(s) }));
  return {
    ...harmless(judges),
    kind: c.retest ? "retest" : "sibling",
    ...(c.title && !c.retest ? { name: c.title } : {}),
    ...(c.kept_from ? { kept_from: c.kept_from } : {}),
    judges,
  };
}

/** The current version's two tries at a case; they need no lesson, so they start as soon as it is frozen. */
export function withoutLesson(run, c) {
  const steps = [1, 2].map((n) => `${c.at}without-${n}`);
  for (const step of steps) wantWork(run, step, c.task);
  return steps;
}
