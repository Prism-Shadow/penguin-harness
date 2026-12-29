// What the subagents are told, and the folder each of them finds. A brief gives the goal, why it is
// so, and when it is done; how to get there is left to whoever does it.
//
//   <job>/BRIEF.md, <job>/evolve   the brief and the command
//   <job>/work/                    where the subagent works, and what it hands in
import fs from "node:fs";
import path from "node:path";
import { disputed, isProgram, sheetText, sideBySide, tally, unseal, writeForm } from "./exam.mjs";
import { readJson, readText, visiblePath, writeJson, writeLauncher, writeText } from "./files.mjs";
import {
  examOf,
  jobDir,
  lessonFiles,
  lessonPage,
  numberOf,
  passOf,
  placesOf,
  tryOf,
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

/** What programs are compared on beyond the checks. */
const INPUTS =
  "`inputs.json`: a JSON list of about 40 texts, each what one user types to it, line by line. No two alike: every one another person with another wish and another way of saying it, plain ones and hard ones, several things in one line, corrections, slips. No answers are needed.";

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
Somebody is doing the task below. Your checks will show what his result lacks, and he improves it by them, so they have to come from what the user needs. ${LANGUAGE}

${task(request)}
${CHECKS}

If the result is a program, write ${INPUTS}

${done(evolve)}`,

  other: ({ request, evolve }) => `# Do it on your own
Somebody else does the task below at the same time. Where you come to something else than he does, one of you is wrong, and that is looked into before the user relies on it. So take nothing but the task and its files.

${task(request)}
If the result is a program, write it here under the name he asks for. It has to be right; how it looks does not matter. Then write ${INPUTS}

If it is anything else, write no result but \`figures.md\`: the three to six figures or conclusions on which everything else hangs. For each: what it means in the words of the task, what it is, and how it follows from the task and its files. Get each in two ways that share no step, and find out why where they differ.

${done(evolve)}`,

  settle: ({ request, evolve, program }) => `# Find out what the first version gets wrong
\`first/\` and \`first.md\` are the first version of the task below, its files and its message to the user. What you find is what it is improved by: a fault you miss stays in, and a right thing you call wrong gets broken. ${LANGUAGE}

${task(request)}
1. \`sheet.md\` has checks others wrote before they knew it${program ? ", with what it printed" : ""}. Fill in \`marks.json\`: \`right\` is true when the user is served, whatever the wording; where it is false, \`came\` says in a few words what came out instead. If a check itself contradicts the task, say why in \`void\`.
2. ${
    program
      ? "`disputed.md` has inputs on which it comes to other figures than two programs others wrote for the same task. Settle each by the task, not by who is in the majority. Fill in `cases.json`: `right` says in one line what is right, `first` whether the first version serves the user, `came` what it said instead where it does not. Leave `right` empty where the task leaves it open."
      : 'Two others worked out the main figures and conclusions on their own: `figures-1.md`, `figures-2.md`, as far as there are any. Compare them with the first version. Where any of the three differ, work it out yourself from the task and its files; two who agree can be wrong together. Write each of them to `cases.json`, a list of `{ "tried": "", "right": "", "first": true, "came": "" }`: what it is, what is right and why in one line, whether the first version has it right, and what it says instead where it does not.'
  }

${done(evolve)}`,

  sealed: ({ request, evolve }) => `# Write an exam
Somebody does the task below. Your checks decide in the end whether a new version really is better, so nobody who works on it sees them. ${LANGUAGE}

${task(request)}
${CHECKS}

${done(evolve)}`,

  sibling: ({ request, evolve, faults, taken }) => `# Write a second task and its exam
An Agent did the task below and got some things wrong. Whether he does better next time shows only on another task of the same kind.

${task(request)}
What he got wrong:
${faults}

1. \`task.md\`: a task the same user might bring next, a short title in its first line. Another subject${taken ? ` (not “${taken}”, that one is there already)` : ""}, other rules and figures, the same kind of result and the same wishes about its form. Make it at least as hard, and such that each of these kinds of faults can happen again: a task every Agent does well shows no difference. It has to stand alone; files it needs go to \`files/\`.
2. ${CHECKS.replace("Write about", "For your task write about")}
3. Let half of the checks try the kinds of faults above. Do not write into the task what he got wrong.

${LANGUAGE} ${done(evolve)}`,

  harder: ({ request, evolve }) => `# Write a harder task
An Agent did the task below well. To find out where it still fails, write one of the same kind that is harder to get right, not longer: more conditions that act on one another, or messier input. Everything it needs is in it, and each question has one right answer.

${task(request)}
Write it to \`task.md\`, a short title in its first line, with the same wishes about the form; files it needs go to \`files/\`. ${LANGUAGE} ${done(evolve)}`,

  work: ({
    request,
    evolve,
    good,
    again,
    short,
  }) => `# ${good ? "Correct this result" : "Make a better version"}
The user has a first version of the task below. ${
    good
      ? "It is good. Correct only what is proven wrong and leave the rest as it is."
      : "Give him one he would clearly rather have."
  }

${task(request)}${
    again
      ? `
A second version was refused: by an exam its maker could not see, it was no clear gain. \`refused.md\` has that exam, with what it lost and what it won. Get back what was lost and keep what was won. Another exam, which you cannot see, decides this time.
`
      : ""
  }
- \`result/\` holds his files with the ${again ? "refused version" : "first version"} in them, \`answer.md\` its message to him. Change both in place; what they are when you stop is your version.
- \`open.md\` has checks and cases others settled, and where the first version failed. One of them can be wrong: the task decides.
- \`${evolve} exam\` tries your version on them, \`${evolve} status\` shows your time and Tokens. Your time is ${short} minutes; what is there then counts.

You have one go. Checks you cannot see decide, first version against yours, so repair causes and not single cases. New versions tend to lose plain cases the first one had right: \`first/\` holds it untouched, so put cases of your own through both and look at every difference. His wishes about the form count as much: a longer version of something he wants short is no better. Go on while the checks or your own trials still find something, and stop when they do not. How you work is up to you.

\`answer.md\` speaks to the user as if it were the first message: what he gets, nothing about versions or checks.
${
  good
    ? ""
    : `
At last write \`lesson/SKILL.md\` for the Agent that gets the next task of this kind and knows nothing of this one: front matter with \`name\` (English, with hyphens) and \`description\` (one sentence, when to use it), then at most a page of what you would have liked to know at the start. He has none of the folders and files you see here. If the result is a program, yours will lie beside the page in \`example/\`: say what to take over, what to replace, what to leave out, and what it cannot do yet, for he copies that as well. No names or contact data of this case.${again ? " The page to the refused version is there already: bring it up to date." : ""}
`
}`,

  grade: ({ request, evolve, sizes, key }) => `# Grade two versions
X and Y are two results of the task below. Your marks decide which one the user gets, so judge each check for itself; which version is older is not known to you.

${task(request)}
\`sheet.md\` has the checks, with what each version printed where one runs. The versions are in \`X/\` and \`Y/\`, their messages in \`X.md\` and \`Y.md\`. Length in characters: ${sizes}.${
    key
      ? `

Row ${key} asks whether a version has right what everything in it hangs on. \`figures-1.md\` and \`figures-2.md\` are what two others worked out for the task alone, before there was any version. Where they, a version or the \`right\` of a check differ, work it out yourself; a check that rests on a wrong figure is void. In row ${key}, \`came\` gives the figure or conclusion of each version in a few words, also where it is right, and \`figure\` says in one plain sentence for the user what is right by your own working and, where there are such files, what the two others came to.`
      : ""
  }
${FORM(evolve)}`,

  judge: ({ request, evolve, sizes }) => `# Grade eight results
Eight Agents did the task below, each on its own. Your marks show whether one way of working is better than another, so hold all to the same measure.

${task(request)}
\`sheet.md\` has the checks, with what each result printed where one runs. The results are in the folders \`A/\` to \`H/\`, their messages in \`A.md\` to \`H.md\`. Length in characters: ${sizes}.
${FORM(evolve)}`,
};
const FORM = (evolve) => `
Fill in \`marks.json\`: \`right\` is true when the user is served, whatever the wording. Where it is false, \`came\` says in a few plain words what came out instead; the user may read it, so write it in the language of the task and name no version. If a check contradicts the task, say why in \`void\`: it then counts for nobody. ${done(evolve)}`;

const TITLES = {
  en: {
    open: "Write checks",
    sealed: "Write hidden checks",
    other: "Do the same task apart",
    settle: "Find what the first version lacks",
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
    other: "另外独立做一遍",
    settle: "找出初版的不足",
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
  const n = numberOf(job.step);
  if (["first", "open", "sealed", "other", "settle", "sibling", "harder"].includes(kind))
    copyFiles(at.origin, work);
  if (kind === "settle") facts.program = laySettle(dir, work, at);
  if (kind === "sibling") {
    facts.faults = faultsText(readJson(at.open));
    if (n > 1) facts.taken = readText(path.join(at.sibling(1), "task.md")).split("\n")[0];
  }
  if (kind === "work") {
    const from = p.refused ? at.refused : at.first;
    layOut(path.join(work, "first"), at.first, at.origin);
    layOut(path.join(work, "result"), from, at.origin);
    writeText(path.join(work, "answer.md"), readText(path.join(from, "answer.md")));
    writeText(path.join(work, "open.md"), openText(readJson(at.open)));
    if (p.refused) {
      writeText(path.join(work, "refused.md"), refusedText(p.refused));
      copyFiles(at.refusedLesson, path.join(work, "lesson"));
    }
    facts.again = Boolean(p.refused);
    facts.short = Math.round((Date.parse(job.until) - Date.now()) / 60_000);
  }
  if (kind === "grade") {
    const checks = examOf(run);
    const [x, y] = shuffled(["first", "final"]);
    job.labels = { [x]: "X", [y]: "Y" };
    facts.sizes = lay(work, { X: at[x], Y: at[y] }, at.origin, checks);
    facts.key = checks.find((c) => c.key)?.n;
    if (facts.key) layFigures(work, at);
  }
  if (kind === "judge") {
    const order = shuffled([1, 2, 3, 4, 5, 6, 7, 8].map((i) => i + (n - 1) * 8));
    job.labels = Object.fromEntries(order.map((i, k) => ["ABCDEFGH"[k], i]));
    const versions = Object.fromEntries(Object.entries(job.labels).map(([l, i]) => [l, at.try(i)]));
    facts.request = readText(path.join(at.sibling(n), "task.md")).trim();
    const origin = path.join(at.sibling(n), "files");
    facts.sizes = lay(work, versions, origin, unseal(at.siblingChecks(n)));
  }
  if (kind === "try") copyFiles(path.join(at.sibling(tryOf(n).task), "files"), work);
  writeText(
    path.join(dir, "BRIEF.md"),
    `${briefOf(run, job, kind, facts, at)}\n\n${ALONE}${kind === "first" || kind === "try" ? "" : DONE}\n`,
  );
}

function briefOf(run, job, kind, facts, at) {
  if (kind === "first") return facts.request;
  if (kind !== "try") return BRIEFS[kind](facts);
  const { task: nth, having } = tryOf(numberOf(job.step));
  const request = readText(path.join(at.sibling(nth), "task.md")).trim();
  if (!having) return request;
  const skill = path.join(jobDir(run, job), "skill");
  const p = passOf(run);
  for (const f of lessonFiles(p, at)) writeText(path.join(skill, f.path), f.text);
  writeText(path.join(skill, "SKILL.md"), lessonPage(run, p, at));
  return `${request}\n\nYou have a Skill for this kind of task: read ${visiblePath(path.join(skill, "SKILL.md"))} first.`;
}

/** What two others worked out, for a result that is no program. */
function layFigures(work, at) {
  for (const n of [1, 2]) {
    const files = filesOf(at.other(n)).map((f) => readText(path.join(at.other(n), "files", f)));
    if (files.length > 0) writeText(path.join(work, `figures-${n}.md`), files.join("\n\n"));
  }
}

/** The first version with the checks, and where others came to something else; whether it is a program. */
function laySettle(dir, work, at) {
  const { checks, inputs } = readJson(at.open);
  const program = isProgram(checks);
  const first = path.join(work, "first");
  layOut(first, at.first, at.origin);
  writeText(path.join(work, "first.md"), readText(path.join(at.first, "answer.md")));
  writeText(path.join(work, "sheet.md"), sheetText(checks, { first }));
  writeForm(path.join(work, "marks.json"), checks, ["first"]);
  if (!program) layFigures(work, at);
  const others = [1, 2].filter((n) => program && filesOf(at.other(n)).length > 0);
  const versions = others.map((n) => {
    const to = path.join(dir, `other-${n}`);
    layOut(to, at.other(n), at.origin);
    return ["AB"[n - 1], to];
  });
  const lists = [
    inputs,
    ...others.map((n) => readJson(path.join(at.other(n), "inputs.json")).inputs),
  ];
  const run = checks.find((c) => c.run)?.run;
  const { tried, found } =
    program && versions.length
      ? disputed(run, inTurn(lists), [["first", first], ...versions])
      : { tried: 0, found: [] };
  const rows = found.map((r, i) => ({ n: i + 1, stdin: r.stdin }));
  writeJson(path.join(dir, "disputed.json"), { tried, rows });
  const text = found.map(
    ({ stdin, outs }, i) =>
      `## ${i + 1}\nInput:\n    ${stdin.trim().split("\n").join("\n    ")}\n${sideBySide(outs)}`,
  );
  if (program) writeText(path.join(work, "disputed.md"), text.join("\n\n") || "(none)");
  writeJson(
    path.join(work, "cases.json"),
    rows.map(({ n, stdin }) => ({ n, input: stdin, right: "", first: null, came: "" })),
  );
  return program;
}
/** One of each list after the other: when the time is over, no author's inputs are missing. */
const inTurn = (lists) =>
  Array.from({ length: Math.max(...lists.map((l) => l.length)) }, (_, i) =>
    lists.map((l) => l[i]).filter((v) => v !== undefined),
  ).flat();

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

const openText = ({ checks, marks, cases }) => {
  const input = (stdin) => (stdin ? `\n   Input: ${JSON.stringify(stdin)}` : "");
  const rows = checks.map((c, i) => {
    const { right, came, void: none } = marks[i];
    const mark = none ? `does not count: ${none}` : right.first ? "right" : `WRONG: ${came.first}`;
    return `${c.n}. ${c.tried}${input(c.run && c.stdin)}\n   Right: ${c.right}\n   First version: ${mark}`;
  });
  const more = [...cases]
    .sort((a, b) => a.first - b.first)
    .map(
      (c) =>
        `- ${c.stdin ? `Input: ${JSON.stringify(c.stdin)}` : c.tried}\n   Right: ${c.right}\n   First version: ${c.first ? "right" : `WRONG: ${c.came}`}`,
    );
  return [
    "# Checks",
    ...rows,
    ...(more.length ? ["", "# Cases on which others came to something else", ...more] : []),
  ].join("\n");
};

/** What the first version got wrong, for the author of a task on which that can happen again. */
const faultsText = ({ checks, marks, cases }) =>
  [
    ...checks.flatMap((c, i) =>
      marks[i].void || marks[i].right.first
        ? []
        : [`- ${c.tried} Came out: ${marks[i].came.first}`],
    ),
    ...cases
      .filter((c) => !c.first)
      .map((c) => `- ${c.stdin ? `“${c.tried}”.` : c.tried} Came out: ${c.came}`),
  ].join("\n");

/** The exam that refused a version, for his second go. */
const refusedText = ({ rows, won, lost }) => {
  const show = (title, wanted) =>
    `# ${title}\n${
      rows
        .filter(wanted)
        .map(
          (r) =>
            `- ${r.tried}${r.stdin ? `\n   Input: ${JSON.stringify(r.stdin)}` : ""}\n   Right: ${r.right}${r.final.right ? "" : `\n   Refused version: ${r.final.came}`}`,
        )
        .join("\n") || "(none)"
    }`;
  return [
    show("Lost: the first version has it right, the refused one not", (r) => lost.includes(r.n)),
    show("Wrong in both", (r) => !r.void && !r.first.right && !r.final.right),
    show("Won", (r) => won.includes(r.n)),
  ].join("\n\n");
};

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
  const first = marks ? tally(marks, "first") : null;
  return [
    `Time left: ${left} minutes. New Tokens used by you: ${mine}; left for the whole run: ${rest}.`,
    ...(first ? [`Open checks the first version passed: ${first.passed} of ${first.of}.`] : []),
  ].join("\n");
}
