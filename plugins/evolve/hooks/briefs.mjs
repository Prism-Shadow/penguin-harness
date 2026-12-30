// What the subagents are told, and the folder each of them finds. A brief gives the goal, why it is
// so, and when it is done; how to get there is left to whoever does it.
//
//   <job>/BRIEF.md, <job>/evolve   the brief and the command
//   <job>/work/                    where the subagent works, and what it hands in
import fs from "node:fs";
import path from "node:path";
import { ASK, caseText, isProgram, sheetText, unseal, writeForm } from "./exam.mjs";
import { readJson, readText, visiblePath, writeJson, writeLauncher, writeText } from "./files.mjs";
import {
  APART,
  hasLesson,
  jobDir,
  lessonFiles,
  lessonPage,
  numberOf,
  passOf,
  placesOf,
  used,
} from "./run.mjs";
import { newTokens, readSession } from "./trace.mjs";
import { copyFiles, filesOf, layOut, sizeOf } from "./work.mjs";

const task = (request) => `## The task, in the user's words\n<<<\n${request}\n>>>\n`;
const ALONE =
  "Keep to this folder: all you need is on this page and in `work/`. Others are at work on this beside you, and a comparison is worth something only when each comes to his result on his own. So the work of whoever opens anything else of this run is thrown away and given to somebody else.";
/** Said outright, for whoever does not know what is looked at goes to read the script and the run. */
const done = (evolve) =>
  `You are done when \`${evolve} exam\` prints OK. It looks only at the form: whether your files are there and complete.`;
/** Whose message is not itself the result says no more than that: the main Agent need not read it. */
const DONE = " Your last message is one word: done.";
const LANGUAGE = "Write what the user may read in the language of the task.";

/** Who brings the cases: each author keeps to people the others do not think of. */
const PEOPLE = {
  1: "Half are plain everyday cases, and no two are put the same way: other words for the same thing, numbers in words, half units, the facts in another order or spread over several lines, slips. Half bring several things at once: two or three, alike or different, with a fact that holds for all said only once.",
  2: "Half change their mind: they correct a figure, add something, take something back, begin anew; in a file that is a doubled, a changed or a missing entry. Half stand just at, just above or just below a limit of the rules, bring odd amounts and units, or two rules at once.",
  3: "They are in haste: fragments without a verb, abbreviations, odd or no punctuation and blanks, figures and units run together, corrections as short as one figure. With one, two or three things at once.",
  4: "They tell a story: the facts lie scattered in it and over several lines, in an unusual order, with questions and small talk between them and figures that do not matter. What holds for all things is said once, at the beginning or the end; some change their mind on the way.",
};

/**
 * Left to himself, an author has one habit for all: everything in one line, or a question at every
 * end. A bot that answered only when asked was right on all inputs of such authors.
 */
const TALK =
  "If the program holds a conversation, half of them say everything in one line, and the other half tell it bit by bit, in two to five lines: one fact, then the next, a word in between. In both halves, every second one ends with a question, and the others end with their last fact: they want the same answer without asking for it.";

const checksFor = (many, spread) => `Write about ${many} checks to \`checks.json\`, a list of
\`{ "tried": "", "right": "", "words": "", "run": "", "stdin": "", "files": {}, "wish": false }\`
- \`tried\`: one thing the user will do with the result or has to learn from it. He reads this line when it fails, so use plain words.
- \`right\`: what a right result gives here, in one line. Work it out from the task and its files; a wrong value here punishes right work.
- \`words\`: the words of the task or a file that decide it.
- \`run\`, \`stdin\`, \`files\`: only when the result is a program. \`run\` starts its file (\`python3 name.py\`, with arguments if it takes some), \`stdin\` is what its user types, line by line, \`files\` are the files it reads: \`{ "name.csv": "content" }\`.
- \`wish\`: true for what the user asked of the form, such as short. One check for each such wish, in his own terms: a limit he did not set is not his.

${spread}`;
const HARD =
  "Spend the checks where a mistake would cost the user most. A check that every fair result passes decides nothing, so make half of them hard: a limit just reached, several things at once, something corrected later. Let each come from another person who puts it his own way, slips included, for checks in one form find one kind of fault. Leave out what he would not miss.";

const BRIEFS = {
  open: ({ request, evolve }) => `# Write an exam
Somebody is doing the task below. Your checks will show what his result lacks, and he improves it by them, so they have to come from what the user needs. ${LANGUAGE}

${task(request)}
${checksFor(24, HARD)}

${done(evolve)}`,

  sealed: ({ request, evolve, n }) => `# Write an exam
Somebody does the task below. Your checks decide in the end whether a new version really is better, so nobody who works on it sees them. ${LANGUAGE}

${task(request)}
${checksFor(
  "40",
  `If the result is a program, each check is one person who brings something to it. ${TALK} ${PEOPLE[n]} Each is another person with other facts and his own words, as such people really talk. If it is no program, about 20 checks are enough: every figure and conclusion the user relies on, each worked out by you.`,
)}

${done(evolve)}`,

  apart: ({ request, evolve, n }) => `# Work out what is right
Somebody does the task below, and you never see his result. What you write shows him where he is wrong before the user meets it, so take nothing but the task and its files.

${task(request)}
**If the result is a program**, write \`inputs.json\`: a JSON list of 100, each \`{ "stdin": "", "right": "" }\`:
- \`stdin\`: what one person types to the program, line by line. ${TALK} ${PEOPLE[n]} Each is another person, with other facts and his own words, as such people really talk.
- \`right\`: only the figures that the right last answer has to have, such as "12.5, 87.5". You know what the person means, a program may not: so work them out from the facts as he means them, and not by a program that reads his words. Put the facts into a small script that does the sums. Where he left something out on purpose and has to be asked, it is "".

If it takes arguments or reads files, write 40 instead, each with \`"run": "python3 name.py data.csv"\` and \`"files": { "data.csv": "content" }\` as well.

**If it is anything else**, ${n > 2 ? "write \`none.md\` with one word in it: there are others for that." : `do the task yourself and write only \`figures.md\`: every figure and conclusion of the result, each with what it means in the words of the task and how it follows from the task and its files. Get those on which others hang in two ways that share no step, and find out why where they differ.`}

${done(evolve)}`,

  work: ({ request, evolve, short, program }) => `# Make a better version
The user has a first version of the task below. Give him one he would clearly rather have.

${task(request)}
- \`result/\` holds his files with the first version in them, \`answer.md\` its message to him. Change both in place; what they are when you stop is your version. \`first/\` holds the first version untouched.
${
  program
    ? `- \`inputs.md\` has what several people thought of as inputs, each with the figures that are right by its writer. Read it before you write: it shows in how many ways the same thing is said. Then write the part that reads the input anew, for all of them at once. Versions that were mended case after case grew long and were no better on new inputs.
- \`${evolve} compare\` runs your version on them and shows where it lacks such a figure, or states one where the person has to be asked first. Settle each by the task: the writer can be wrong too; \`${evolve} compare 3 17\` leaves 3 and 17 out from then on. Once all are right it opens new ones and says on how many your version was wrong at first sight. That is how the user will meet it: when those are more than a few, the reading part is still wrong as a whole.`
    : `- \`figures-1.md\` and \`figures-2.md\` are what two others came to who did the task alone, as far as there are any. Where one of them differs from the first version, find out from the task who is right: two who agree can be wrong together.`
}
- \`${evolve} exam\` shows checks somebody wrote from the task${program ? " and what your version prints for them" : ""}. One of them can be wrong: the task decides.
- \`${evolve} status\` shows your time and Tokens. Your time is ${short} minutes; what is there then counts.

You have one go. Checks you cannot see decide, first version against yours, so repair causes and not single cases. New versions tend to lose plain cases the first one had right. A wish of his about the form that the first version kept and yours breaks decides alone: then he does not get yours. When he wants it short, the lengths that \`compare\` prints have to stay close, so say in one place what people put in many ways, rather than add a rule for each. Go on while ${program ? "the comparison, the checks" : "the figures, the checks"} or your own trials still find something, and stop when they do not. How you work is up to you.

\`answer.md\` speaks to the user as if it were the first message: what he gets, nothing about versions or checks.

At last write two things for afterwards:
- \`faults.md\`: the kinds of mistakes the first version made, one line each, the most costly first.
- \`lesson/SKILL.md\`, for the Agent that gets the next task of this kind and knows nothing of this one: front matter with \`name\` (English, with hyphens) and \`description\` (one sentence, when to use it), then at most a page of what you would have liked to know at the start: what the mistakes had in common, and how to find them. He has none of the folders and files you see here. ${
    program
      ? "Your program will lie beside the page in `example/`: say what to take over, what to replace, what to leave out, and what it cannot do yet, for he copies that as well."
      : "If a script worked it out for you, put it beside the page, made so that it runs on the next one's files; say how."
  } No names or contact data of this case.`,

  sibling: ({ request, evolve, faults }) => `# Write a second task and its exam
An Agent did the task below and got some things wrong. Whether he does better next time shows only on another task of the same kind.

${task(request)}
What he got wrong:
${faults}

1. \`task.md\`: a task the same user might bring next, a short title in its first line. Another subject, other rules and figures, the same kind of result and the same wishes about its form. Each of these kinds of mistakes has to be able to happen again. Make it harder than his, by rules that act on one another and not by length: an Agent who does it for the first time should fail about half of your checks. A task everybody does well shows no difference. It has to stand alone; files it needs go to \`files/\`.
2. For your task: ${checksFor(24, HARD)}
3. Let half of the checks try the kinds of mistakes above. Do not write into the task what he got wrong.

${LANGUAGE} ${done(evolve)}`,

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

  check: ({ request, evolve, files }) => `# Look for mistakes
Somebody did the task below for a user, who has the result now: ${files ? "his files in \`result/\`, the message to him in \`answer.md\`" : "the message in \`answer.md\`, and no files"}. Find what is definitely wrong, so that it can be put right before he relies on it.

${task(request)}
Work out for yourself what can be worked out, look up in the files what comes from them, and hold both and every wish of the user against the result. Then write \`mistakes.json\`, a list of \`{ "what": "", "right": "", "proof": "" }\`: what the result says or lacks, what is right, and the words, the line of a file or the sum that prove it. Name only what would mislead the user or cost him something, and what everybody would have to call wrong once he has seen the proof. Taste, style, where a text was put and what might be added are not wrong, and \`[]\` is a good answer. ${LANGUAGE}

You have three minutes. ${done(evolve)}`,
};
const FORM = (evolve) => `
Fill in \`marks.json\`: \`right\` is true when the user is served, whatever the wording. Where it is false, \`came\` says in a few plain words what came out instead; the user may read it, so write it in the language of the task and name no version. If a check contradicts the task, say why in \`void\`: it then counts for nobody. ${done(evolve)}`;

const TITLES = {
  en: {
    open: "Write checks",
    sealed: "Write hidden checks",
    apart: "Work out what is right",
    sibling: "Write a similar task",
    work: "Make a better version",
    grade: "Compare both versions",
    try: "Try what was learned",
    judge: "Grade the tries",
    check: "Look for mistakes",
  },
  zh: {
    open: "出检查题",
    sealed: "出保密检查题",
    apart: "另外独立算出正确答案",
    sibling: "出一道同类任务",
    work: "做出更好的版本",
    grade: "对比两个版本",
    try: "试用学到的经验",
    judge: "给试做结果评分",
    check: "找错",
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
  const facts = { request: run.request, evolve, program: p.program, n: numberOf(job.step) };
  if (["open", "sealed", "apart", "sibling"].includes(kind)) copyFiles(at.origin, work);
  if (kind === "sibling") facts.faults = readText(at.faults).trim();
  if (kind === "check") {
    facts.files = filesOf(at.first).length > 0;
    layOut(path.join(work, "result"), at.first, at.origin);
    writeText(path.join(work, "answer.md"), readText(path.join(at.first, "answer.md")));
  }
  if (kind === "work") {
    for (const name of ["first", "result"]) layOut(path.join(work, name), at.first, at.origin);
    writeText(path.join(work, "answer.md"), readText(path.join(at.first, "answer.md")));
    if (p.program) writeText(path.join(work, "inputs.md"), listOf(inputsOf(at)));
    else layFigures(work, at);
    facts.short = Math.round((Date.parse(job.until) - Date.now()) / 60_000);
  }
  if (kind === "grade") {
    const [x, y] = shuffled(["first", "final"]);
    job.labels = { [x]: "X", [y]: "Y" };
    facts.sizes = lay(work, { X: at[x], Y: at[y] }, at.origin, sealedChecks(at));
  }
  if (kind === "judge") {
    const order = shuffled([1, 2, 3, 4, 5, 6, 7, 8]);
    job.labels = Object.fromEntries(order.map((i, k) => ["ABCDEFGH"[k], i]));
    const versions = Object.fromEntries(Object.entries(job.labels).map(([l, i]) => [l, at.try(i)]));
    facts.request = readText(path.join(at.sibling, "task.md")).trim();
    const origin = path.join(at.sibling, "files");
    facts.sizes = lay(work, versions, origin, unseal(at.siblingChecks));
  }
  if (kind === "try") copyFiles(path.join(at.sibling, "files"), work);
  writeText(
    path.join(dir, "BRIEF.md"),
    `${briefOf(run, job, kind, facts, at)}\n\n${ALONE}${kind === "try" ? "" : DONE}\n`,
  );
}

function briefOf(run, job, kind, facts, at) {
  if (kind !== "try") return BRIEFS[kind](facts);
  const request = readText(path.join(at.sibling, "task.md")).trim();
  if (!hasLesson(numberOf(job.step))) return request;
  const skill = path.join(jobDir(run, job), "skill");
  const p = passOf(run);
  for (const f of lessonFiles(p, at)) writeText(path.join(skill, f.path), f.text);
  writeText(path.join(skill, "SKILL.md"), lessonPage(run, p, at));
  return `${request}\n\nYou have a Skill for this kind of task: read ${visiblePath(path.join(skill, "SKILL.md"))} first.`;
}

/** The checks nobody who works on a version has seen, of both authors. */
export const sealedChecks = (at) =>
  [1, 2].flatMap((n) => unseal(at.sealed(n))).map((c, i) => ({ ...c, n: i + 1 }));

/** What two others worked out, for a result that is no program. */
function layFigures(work, at) {
  for (const n of APART) {
    const text = readText(at.figures(n));
    if (text) writeText(path.join(work, `figures-${n}.md`), text);
  }
}

/** So many of the inputs the worker has from the start; the others tell him how he does on new ones. */
export const atFirst = (inputs) => Math.ceil(inputs.length / 2);
const listOf = (inputs) =>
  inputs
    .slice(0, atFirst(inputs))
    .map((c, i) => `## ${i + 1}\n${caseText(c)}\nRight: ${c.right || ASK}`)
    .join("\n\n");

/** What people bring, one of each author in turn, so that every batch has people of all kinds. */
export function inputsOf(at) {
  const lists = APART.map((n) => readJson(at.inputs(n))?.inputs ?? []);
  const all = lists.flatMap((list, n) => list.map((c, i) => [i, n, c]));
  return all.sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , c]) => c);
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

/** The arguments that start the subagent of a job. */
export const callFor = (run, job) => ({
  description: TITLES[run.language][kindOf(job.step)],
  prompt: `Read ${visiblePath(path.join(jobDir(run, job), "BRIEF.md"))} and do what it says.`,
  run_in_background: true,
});

/** \`evolve status\`, for the worker: his time and Tokens. */
export function statusFor(run, job) {
  const left = Math.max(
    0,
    Math.round((Date.parse(job.until ?? run.started_at) - Date.now()) / 6000) / 10,
  );
  const mine = job.session ? newTokens(readSession(run.agent_dir, job.session)) : 0;
  const rest = Math.max(0, run.limit.tokens - used(run).tokens);
  return `Time left: ${left} minutes. New Tokens used by you: ${mine}; left for the whole run: ${rest}.`;
}
