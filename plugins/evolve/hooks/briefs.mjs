// What the subagents are told, and the folder each of them finds. A brief gives the goal, why it is
// so, and when it is done; how to get there is left to whoever does it.
//
//   <job>/BRIEF.md, <job>/evolve   the brief and the command
//   <job>/work/                    where the subagent works, and what it hands in
import fs from "node:fs";
import path from "node:path";
import { sheetText, tally, unseal, writeForm } from "./exam.mjs";
import { readJson, readText, visiblePath, writeJson, writeLauncher, writeText } from "./files.mjs";
import { jobDir, lessonFiles, passOf, placesOf, used } from "./run.mjs";
import { newTokens, readSession } from "./trace.mjs";
import { copyFiles, layOut, sizeOf } from "./work.mjs";

const task = (request) => `## The task, in the user's words\n<<<\n${request}\n>>>\n`;
const ALONE =
  "Keep to this folder: all you need is in `work/`. Others are at work on this beside you, and a comparison is worth something only when each comes to his result on his own.";
const LANGUAGE = "Write what the user may read in the language of the task.";

const CHECKS = `Write about 24 checks to \`checks.json\`, a list of
\`{ "tried": "", "right": "", "words": "", "run": "", "stdin": "", "wish": false }\`
- \`tried\`: one thing the user will do with the result or has to learn from it. He reads this line when it fails, so use plain words.
- \`right\`: what a right result gives here, in one line. Work it out from the task and its files; a wrong value here punishes right work.
- \`words\`: the words of the task or a file that decide it.
- \`run\`, \`stdin\`: only when the result is a program. \`run\` starts its file (\`python3 name.py\`), \`stdin\` is what its user types, line by line.
- \`wish\`: true for what the user asked of the form, such as short. One check for each such wish, in his own terms: a limit he did not set is not his.

Spend the checks where a mistake would cost the user most. A check that every fair result passes decides nothing, so make half of them hard: a limit just reached, several things at once, something corrected later. Let each come from another person who puts it his own way, slips included, for checks in one form find one kind of fault. Leave out what he would not miss.`;

const BRIEFS = {
  open: ({ request, evolve }) => `# Write an exam
Somebody has done the task below. Your checks show what his result lacks, and he improves it by them. Write them before you see the result: they have to come from what the user needs, not from what is there. ${LANGUAGE}

${task(request)}
${CHECKS}

Then run \`${evolve} exam\`. It freezes the checks and shows you the result. Fill in \`marks.json\`: \`right\` is true when the user is served, whatever the wording; where it is false, \`came\` says in a few words what came out instead. If a check itself contradicts the task, say why in \`void\`. Run the command again; you are done when it prints OK.`,

  sealed: ({ request, evolve }) => `# Write an exam
Somebody does the task below. Your checks decide in the end whether a new version really is better, so nobody who works on it sees them. ${LANGUAGE}

${task(request)}
${CHECKS}

You are done when \`${evolve} exam\` prints OK.`,

  sibling: ({ request, evolve }) => `# Write a second task and its exam
An Agent has learned something from the task below. Whether that helps shows only on another task of the same kind.

${task(request)}
1. \`task.md\`: a task the same user might bring next, a short title in its first line. Another subject, other rules and figures, the same kind of result and the same wishes about its form. It has to stand alone; files it needs go to \`files/\`.
2. ${CHECKS.replace("Write about", "For your task write about")}

${LANGUAGE} You are done when \`${evolve} exam\` prints OK.`,

  harder: ({ request, evolve }) => `# Write a harder task
An Agent did the task below well. To find out where it still fails, write one of the same kind that is harder to get right, not longer: more conditions that act on one another, or messier input. Everything it needs is in it, and each question has one right answer.

${task(request)}
Write it to \`task.md\`, a short title in its first line, with the same wishes about the form; files it needs go to \`files/\`. ${LANGUAGE} You are done when \`${evolve} exam\` prints OK.`,

  work: ({
    request,
    evolve,
    good,
    short,
  }) => `# ${good ? "Correct this result" : "Make a better version"}
The user has a first version of the task below. ${
    good
      ? "It is good. Correct only what is proven wrong and leave the rest as it is."
      : "Give him one he would clearly rather have."
  }

${task(request)}
- \`result/\` holds his files with the first version in them, \`answer.md\` its message to him. Change both in place; what they are when you stop is your version.
- \`open.md\` has checks others wrote, and where the first version failed. A check can be wrong: the task decides.
- \`${evolve} exam\` tries your version on them, \`${evolve} status\` shows your time and Tokens. Your time is ${short} minutes; what is there then counts.

You have one go. Checks you cannot see decide, first version against yours, so repair causes and not single cases. New versions tend to lose plain cases the first one had right: \`first/\` holds it untouched, so put cases of your own through both and look at every difference. His wishes about the form count as much: a longer version of something he wants short is no better. Go on while the checks or your own trials still find something, and stop when they do not. How you work is up to you.

\`answer.md\` speaks to the user as if it were the first message: what he gets, nothing about versions or checks.
${
  good
    ? ""
    : `
At last write \`lesson/SKILL.md\` for the Agent that gets the next task of this kind and knows nothing of this one: front matter with \`name\` (English, with hyphens) and \`description\` (one sentence, when to use it), then at most a page of what you would have liked to know at the start. If the result is a program, yours will lie beside the page in \`example/\`: say what to take over, what to replace and what to leave out. No names or contact data of this case.
`
}`,

  grade: ({ request, evolve, sizes }) => `# Grade two versions
X and Y are two results of the task below. Your marks decide which one the user gets, so judge each check for itself; which version is older is not known to you.

${task(request)}
\`sheet.md\` has the checks, with what each version printed where one runs. The versions are in \`X/\` and \`Y/\`, their messages in \`X.md\` and \`Y.md\`. Length in characters: ${sizes}.
${FORM(evolve)}`,

  judge: ({ request, evolve, sizes }) => `# Grade eight results
Eight Agents did the task below, each on its own. Your marks show whether one way of working is better than another, so hold all to the same measure.

${task(request)}
\`sheet.md\` has the checks, with what each result printed where one runs. The results are in the folders \`A/\` to \`H/\`, their messages in \`A.md\` to \`H.md\`. Length in characters: ${sizes}.
${FORM(evolve)}`,
};
const FORM = (evolve) => `
Fill in \`marks.json\`: \`right\` is true when the user is served, whatever the wording. Where it is false, \`came\` says in a few plain words what came out instead; the user may read it, so write it in the language of the task and name no version. If a check contradicts the task, say why in \`void\`: it then counts for nobody. You are done when \`${evolve} exam\` prints OK.`;

const TITLES = {
  en: {
    open: "Write checks",
    sealed: "Write hidden checks",
    sibling: "Write a similar task",
    harder: "Write a harder task",
    first: "Do the harder task",
    work: "Make a better version",
    grade: "Compare both versions",
    try: "Try what was learned",
    judge: "Grade the tries",
  },
  zh: {
    open: "出检查题",
    sealed: "出保密检查题",
    sibling: "出一道同类任务",
    harder: "出一道更难的任务",
    first: "做更难的任务",
    work: "做出更好的版本",
    grade: "对比两个版本",
    try: "试用学到的经验",
    judge: "给试做结果评分",
  },
};
const kindOf = (step) => step.replace(/-\d+$/, "");
const shuffled = (list) =>
  list
    .map((x) => [Math.random(), x])
    .sort((a, b) => a[0] - b[0])
    .map(([, x]) => x);

/** Lays out what a job needs. */
export function layJob(run, job) {
  const dir = jobDir(run, job);
  const work = path.join(dir, "work");
  const p = passOf(run);
  const at = placesOf(run, p);
  const kind = kindOf(job.step);
  fs.mkdirSync(work, { recursive: true });
  const evolve = writeLauncher(dir, "evolve", ["job", run.scratchpad, job.id]);
  const facts = { request: p.request, evolve, good: p.good };
  if (["first", "open", "sealed", "sibling", "harder"].includes(kind)) copyFiles(at.origin, work);
  if (kind === "work") {
    for (const name of ["result", "first"]) layOut(path.join(work, name), at.first, at.origin);
    writeText(path.join(work, "answer.md"), readText(path.join(at.first, "answer.md")));
    const { checks, marks } = readJson(at.open);
    writeText(path.join(work, "open.md"), openText(checks, marks));
    facts.short = Math.round((Date.parse(job.until) - Date.now()) / 60_000);
  }
  if (kind === "grade") {
    const [x, y] = shuffled(["first", "final"]);
    job.labels = { [x]: "X", [y]: "Y" };
    facts.sizes = lay(work, { X: at[x], Y: at[y] }, at.origin, unseal(at.sealed));
  }
  if (kind === "judge") {
    const order = shuffled([1, 2, 3, 4, 5, 6, 7, 8]);
    job.labels = Object.fromEntries(order.map((n, i) => ["ABCDEFGH"[i], n]));
    const versions = Object.fromEntries(Object.entries(job.labels).map(([l, n]) => [l, at.try(n)]));
    facts.request = readText(path.join(at.sibling, "task.md")).trim();
    facts.sizes = lay(work, versions, path.join(at.sibling, "files"), unseal(at.siblingChecks));
  }
  if (kind === "try") copyFiles(path.join(at.sibling, "files"), work);
  writeText(path.join(dir, "BRIEF.md"), `${briefOf(run, job, kind, facts, at)}\n\n${ALONE}\n`);
}

function briefOf(run, job, kind, facts, at) {
  if (kind === "first") return facts.request;
  if (kind !== "try") return BRIEFS[kind](facts);
  const request = readText(path.join(at.sibling, "task.md")).trim();
  if (Number(job.step.slice(4)) <= 4) return request;
  const skill = path.join(jobDir(run, job), "skill");
  for (const f of lessonFiles(passOf(run), at)) writeText(path.join(skill, f.path), f.text);
  writeText(path.join(skill, "SKILL.md"), readText(path.join(at.lesson, "SKILL.md")));
  return `${request}\n\nYou have a Skill for this kind of task: read ${visiblePath(path.join(skill, "SKILL.md"))} first.`;
}

/** The versions side by side under their labels, the sheet and the form; returns their lengths. */
function lay(work, versions, origin, checks) {
  const folders = {};
  for (const [label, version] of Object.entries(versions)) {
    folders[label] = path.join(work, label);
    layOut(folders[label], version, origin);
    writeText(path.join(work, `${label}.md`), readText(path.join(version, "answer.md")));
  }
  writeJson(path.join(work, "checks-frozen.json"), checks);
  const sorted = Object.fromEntries(Object.entries(folders).sort());
  writeText(path.join(work, "sheet.md"), sheetText(checks, sorted));
  writeForm(path.join(work, "marks.json"), checks, Object.keys(sorted));
  return Object.entries(versions)
    .sort()
    .map(([label, version]) => `${label} ${sizeOf(version)}`)
    .join(", ");
}

const openText = (checks, marks) =>
  checks
    .map((c, i) => {
      const { right, came, void: none } = marks[i];
      const mark = none
        ? `does not count: ${none}`
        : right.result
          ? "right"
          : `WRONG: ${came.result}`;
      const input = c.run ? `\n   Input: ${JSON.stringify(c.stdin)}` : "";
      return `${c.n}. ${c.tried}${input}\n   Right: ${c.right}\n   First version: ${mark}`;
    })
    .join("\n");

/** The arguments that start the subagent of a job. */
export const callFor = (run, job) => ({
  description: TITLES[run.language][kindOf(job.step)],
  prompt: `Read ${visiblePath(path.join(jobDir(run, job), "BRIEF.md"))} and do what it says.`,
  run_in_background: true,
});

/** \`evolve status\`, for the worker: his time and Tokens, and how the first version did. */
export function statusFor(run, job) {
  const left = Math.max(
    0,
    Math.round((Date.parse(job.until ?? run.started_at) - Date.now()) / 6000) / 10,
  );
  const mine = job.session ? newTokens(readSession(run.agent_dir, job.session)) : 0;
  const rest = Math.max(0, run.limit.tokens - used(run).tokens);
  const { marks } = readJson(placesOf(run, passOf(run)).open) ?? {};
  const first = marks ? tally(marks, "result") : null;
  return [
    `Time left: ${left} minutes. New Tokens used by you: ${mine}; left for the whole run: ${rest}.`,
    ...(first ? [`Open checks the first version passed: ${first.passed} of ${first.of}.`] : []),
  ].join("\n");
}
