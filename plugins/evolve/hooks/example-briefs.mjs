// What the two are told who have a hand in a kept example: the author of its page, and somebody
// who sees it for the first time.
import { closing, languageRule, quote, RULES, secondText, taskSection } from "./briefs.mjs";

const PRIVATE = `- Private is what belongs to this user or to somebody else and what the next task does not need: names of persons, contact data, passwords and keys, numbers of accounts, customers and orders, names of private companies and places, addresses inside a network, paths of a computer.
- Not private are the rules, rates, limits and figures of the task and the ordinary words of its messages. The tests make no sense without them, so they stay.
- For each one \`words\` is what stands there, copied exactly, and \`instead\` something neutral of the same kind and form, so that program and tests still work: another name, \`name@example.com\`. The script puts it in everywhere at once and runs the tests again.`;

/** Write the page that goes with a confirmed program. */
export function keepBrief({ dir, check, task, lang, own, again, longest }) {
  const existing =
    own.length === 0
      ? ""
      : `
## Skills of this kind the Agent already has
${own.map((s) => `- \`${s.name}\`: ${s.description} (${dir}/own/${s.name}/SKILL.md)`).join("\n")}
If this result belongs to one of them, use its name. It is then replaced as a whole, so keep what still holds.
`;
  return `# Keep a result that was proven
An Agent did the task below, and its result was improved until tests by other people confirmed the gain. Make a Skill of it, so that the next time a task of this kind comes the Agent starts from this result and not from nothing.

${taskSection(task)}
## What you have
- ${dir}/example/: the worked example that goes with the Skill. \`request.md\` is the task, \`answer.md\` and \`files/\` the confirmed result, \`tests.json\` some of the inputs it was held against, by kind, with what must come out and which of them the first attempt got wrong. Change nothing in it.
- ${dir}/before/: the first attempt. ${dir}/gained.json: why it lost points. ${dir}/rounds/: what was changed.
${existing}${secondText(again)}
## What to write
1. ${dir}/lesson.md: the page of the Skill, without front matter, at most ${longest} characters, in this order:
   1. When to start from \`example/\`, and when not. Name what a task must have in common with it. Where it has not, the example is to be left alone and the task done as usual.
   2. How to start: copy what is in \`example/files/\` and nothing else, then go through what belongs to this one task and has to be replaced. Read the whole result and name every such place, one by one: the rule, number, table, name, text or assumption, and where it stands. Whoever overlooks one hands in the rules of the old task. Say as well which parts can stay as they are, and which ones only serve what this task asked for and are to be deleted where the new one does not ask for it. The new task gets only what it needs; where its user wants it short, the result is no longer than the task needs, whatever the length of the example.
   3. How to check it: which kinds of input in \`example/tests.json\` to write again for the new task. The values in there follow the old rules.
   4. The mistakes that cost the first attempt points, at most five: what was put in, what came out wrong, and where the example deals with it.
   Nothing else: no general advice on how to work, test or write. The script adds where the Skill comes from and which test inputs the result still gets wrong; leave both out. ${languageRule(lang)}
2. ${dir}/lesson.json:
\`\`\`json
{
  "kind": "skill",
  "name": "two-to-five-words",
  "description": "Use when … (one sentence: the kind of task, not only this one's subject)",
  "summary": "Do this, in this way, before that.",
  "private": [{ "words": "", "instead": "" }]
}
\`\`\`
   \`summary\` stands in the report under "What it learned": one sentence for the user in his language, an instruction that begins with what to do.
   \`private\`: what is private in ${dir}/example/ or in your page; an empty list when there is nothing.

## What must not be kept
${PRIVATE}
${RULES}

${closing(check, "both files and runs the tests of the task on the result")}`;
}

/** Have somebody who knows nothing of the case say whether it can be followed, and what is private in it. */
export const keptReaderBrief = ({
  dir,
  check,
  task,
  text,
  lang,
}) => `# Can this be followed, and can it be kept?
An Agent wants to keep the Skill in ${dir}/skill/, made from a task it did for its user, for the next task of the kind. You see it for the first time. Below are its page and one such task. Do not do the task.

## The page
${quote(text)}

${taskSection(task)}
## 1. Can it be followed?
Whoever does the task has its words, the Skill and his own tools: files, commands, the web. Nothing else: no command that checks his work, no score, nobody who answers. Go through the page step by step. In the list \`cannot\` belongs only what he cannot do: it needs something he does not have, names a place in \`example/\` that is not there, or does not say what to do. A step that is hard, or that this task has no use for, does not belong there.
\`step\`: its first words, copied exactly from the page. \`why\`: one sentence about the page, without a word or a figure of the task. ${languageRule(lang)}

## 2. Is anything private in it?
Read every file in ${dir}/skill/ to the end.
${PRIVATE}

## How to hand it in
Write ${dir}/read.json:
\`\`\`json
{ "cannot": [{ "step": "", "why": "" }], "private": [{ "words": "", "instead": "" }], "cannot_replace": false }
\`\`\`
Either list is empty when there is nothing to name; that is an honest answer. If the check says that tests fail with what you put in, choose something else. Set \`cannot_replace\` to true only when nothing works; the Skill is then not kept.
${RULES}

${closing(check, "the file and runs the tests with your replacements")}`;
