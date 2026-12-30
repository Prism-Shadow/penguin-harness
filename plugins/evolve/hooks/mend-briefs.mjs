// The written jobs around a false statement in an answer that is better on the whole: a third
// reader looks at what only one judge marked, somebody corrects what is wrong, and one more looks
// at those places again. None of them is told of versions, scores or rounds.
import { closing, languageRule, RULES, SOURCES, taskSection } from "./briefs.mjs";
import { REST } from "./places.mjs";

const quoted = (words) => `"${words.trim().replace(/\s+/g, " ")}"`;
const reasons = (whys) => whys.map((why) => `   - A reader: ${why}`).join("\n");
const placeList = (places) =>
  places
    .map(({ id, words, whys }) =>
      [`${id}. ${quoted(words)}`, reasons(whys)].filter(Boolean).join("\n"),
    )
    .join("\n");

const HOLDS = `- \`source\`: what you hold it against. ${SOURCES}; \`none\`, when you found nothing. Memory is \`none\`. \`ref\`: the address, the command or the file.`;

/** What one judge calls false and the other does not: a third one says which of them is right. */
export function lookBrief({ dir, check, workspace, task, lang, places }) {
  return `# Is this statement true?
Two readers went through an answer to the task below. One of them holds ${places.length === 1 ? "a statement" : "some statements"} in it for false, the other did not. Find out which it is. Nothing else in the answer is your business.

${taskSection(task)}
## The statements
${placeList(places)}

The answer they stand in is ${dir}/work/answer.md, its files lie beside it. Read what stands around each statement: it says what it means. The user's Workspace, if you need it: ${workspace}

## How to work
Find out what is true yourself, before you weigh what the reader says: open the source, work the figure out with a command, read the task's own words again. The reader is not right because he gives a reason, and the answer is not right because it sounds sure.

## How to hand it in
Fill in ${dir}/look.json for every number:
- \`stands\`: \`true\` when the statement is right as a user would take it: a source bears it out, it follows from the task, or the answer itself says that it is open. \`false\` when something speaks against it, and also when you find nothing that bears it out: the user would act on it.
- \`why\`: one sentence. ${languageRule(lang)}
${HOLDS}
${RULES}

${closing(check, "that everything is filled in")}`;
}

/** Corrects these places of an answer and leaves the rest as it is. */
export function mendBrief({ dir, check, workspace, task, lang, places }) {
  return `# Correct what is wrong in this answer
The answer to the task below is good and stays as it is, but for ${places.length === 1 ? "a statement" : `${places.length} statements`} in it that ${places.length === 1 ? "was" : "were"} found to be wrong. Put that right and nothing else.

${taskSection(task)}
## What is wrong
${placeList(places)}

## What you have
- ${dir}/before/: the answer as it is, \`answer.md\` and any files. A copy to work on lies in ${dir}/answer.md and ${dir}/files/.
- The user's Workspace, if you need it: ${workspace}

## How to work
1. Find out what is true: open the source, or work it out with a command. What the readers put in the place of the statement can be wrong, too.
2. Correct the statement and name its source beside it. Where you find none, or where the user can do without it, take it out. To soften it ("usually", "as a rule") does not make it true.
3. Look for every other place that says the same or rests on it: another sentence, a row of a table, a sum, a file, the conclusion. Put those right, too. The conclusion changes only if it rested on what was wrong.
4. Leave every other sentence word for word as it is, also where you would put it better. Nothing new comes in but what takes the place of what was wrong.

## How to hand it in
- ${dir}/answer.md: the whole answer as the user should read it. It does not mention that something was corrected. ${languageRule(lang)}
- ${dir}/files/: every file of the answer, those you left alone included.
- ${dir}/log.json:
\`\`\`json
{ "also": [{ "before": "another sentence you had to change or take out, copied as it was", "why": "what of it rested on the wrong statement" }],
  "added": [{ "claim": "its first words, copied exactly from answer.md", "source": "page", "ref": "the address you opened" }] }
\`\`\`
  \`added\`: every fact that stands in your answer, but neither in the task nor in the answer before. \`source\` is ${SOURCES}, or \`open\` when the answer itself says that it is not settled. Both lists may be empty.
${RULES}

${closing(check, "the answer and the log, and that nothing else was changed")}`;
}

/** Looks at the corrected places, and whether the answer still holds together. */
export function recheckBrief({ dir, check, workspace, task, lang, places, changes }) {
  const list = (sentences) => sentences.map((s) => `- ${quoted(s)}`).join("\n") || "- (nothing)";
  return `# Is the correction right?
${places.length === 1 ? "A statement" : "Some statements"} in an answer to the task below ${places.length === 1 ? "was" : "were"} found to be wrong, and somebody has corrected the answer. Look at what was changed. Nothing else in it is your business.

${taskSection(task)}
## What was wrong
${placeList(places)}

## What was changed
Taken out:
${list(changes.out)}
Put in:
${list(changes.in)}${changes.files.length > 0 ? `\nFiles that differ: ${changes.files.join(", ")}` : ""}

The answer as it is now is ${dir}/work/answer.md, its files lie beside it. As it was before: ${dir}/before/. The user's Workspace, if you need it: ${workspace}

## How to work
Find out what is true yourself: open the source, work the figure out with a command, read the task's own words again. Whoever corrected it may have put one mistake in the place of another, or left the same thing standing in other words in a second place.

## How to hand it in
Fill in ${dir}/look.json.
For every number:
- \`stands\`: \`true\` when the answer no longer says what was wrong, neither there nor in another place, and what came in its stead is right. \`false\` when it still does, when something new is wrong, and when you find nothing that bears out what came in.
- \`why\`: one sentence. ${languageRule(lang)}
${HOLDS} Where the statement is simply gone: \`file\`.
For \`${REST}\`:
- \`stands\`: \`true\` when the answer still holds together without what was taken out: its conclusion has what carries it, no sentence refers to something that is gone, and nothing was changed that had nothing to do with the mistake. \`why\` as above.
${RULES}

${closing(check, "that everything is filled in")}`;
}
