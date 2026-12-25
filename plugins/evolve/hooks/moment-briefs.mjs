// The written jobs of those who measure a text, an analysis or a plan by moments of its use, and of
// whoever works it over. Kept from whom: the authors of the moments see the task and the Workspace,
// never a result; a reader sees one result and nothing of the task, of what is right or of another
// version; a marker sees sentences under letters; whoever works the result over sees the open
// moments and never a sealed one.
import { closing, languageRule, LOOK_UP, RULES, SOURCES, taskSection } from "./briefs.mjs";
import { gradePart, wishPart } from "./wishes.mjs";

const list = (dir, files) => files.map((file) => `${dir}/${file}`).join(", ");

/** Files of a result that lie in the Workspace by now, for whoever reads it as what the user gave. */
const notHis = (closed) =>
  closed.length > 0
    ? ` The user gave no file of the name ${closed.join(", ")}: where you find one there, it is somebody's result for this very task. Do not open it, and take nothing from it.`
    : "";

/** Where each author begins, so that they do not all think of the same moments. */
const STARTS = {
  1: "Go through the material place by place: what holds only under a condition, what was changed later or contradicts something else, which figure is easily taken for another. Make a moment of each such place that matters.",
  2: "Go by people: everybody who will ask him something, want something from him or depend on what he does because of the result. What do they come with, and what does he have to tell them or do?",
  3: "Go through it by weight: first the few things that everything hangs on, then what comes up most often, then what happens when something does not go to plan.",
  4: "Start from what goes wrong: where would a wrong or unclear result cost him most?",
  5: "Go through the use from beginning to end, moment by moment, as the day or the matter runs, and spread your moments over all of it.",
  6: "Start from his first minutes with it: what does he look for at once, what does he decide first, what does he hand on to others? Then go on from there.",
  7: "Think of what turns out otherwise than planned or expected: somebody asks why, doubts a figure, comes late, refuses, or something has changed. What must he then know or do?",
};

/** Write moments in which somebody turns to a result nobody has seen yet. */
export function momentsBrief({ dir, check, workspace, task, author, asked, closed, named }) {
  return `# Write moments in which the result is used
Somebody else is doing the task below, and you will not see what he hands in. Whoever is going to use it will have nothing but that. Write down, before anybody has seen a result, the moments in which this person turns to it, and what he has to do or know then. A reader who has only the result will later be put into each moment, and somebody else will look whether the result got him to do the right thing.

${taskSection(task)}
What he gave with it lies in the user's Workspace: ${workspace}. Read all of it first.${notHis(closed)}

## How to work
1. Ask yourself who will use the result, where, at what moment and for what. That can be the user or somebody he hands it to.
2. Write ${asked} moments. ${STARTS[author]}
   - \`situation\`: what happens to him, in one or two sentences, with every fact it depends on, and the one thing he now has to do, decide, say or know. Exactly ONE: where you need an "and" or a second sentence to say what is right, make two moments of it or take the part that costs more. It must not hint at what is right, nor say where it stands.
   - Where the result is a table, a plan or a calculation, he turns to one place in it: what stands there for this row, this day, this sum. Take the places somebody in a hurry gets wrong.
   - \`right\`: that one thing, in at most 15 words, with the figure, name, place or time it hangs on. Whoever does this has done right, whatever else he leaves out. Nothing in it that he does not need for it: no reasons, no further rules, no background. Work it out from what the user gave, with a command wherever there is something to calculate. Where people may rightly come to different figures, because something has to be estimated or can be arranged in several ways, give the range or the condition that every right answer meets.
   - It must be beyond doubt. Where the material leaves it open, drop the moment, or make it right that he asks, and whom.
   - In proportion: most are what will surely or probably come up, or what costs him dearly when he gets it wrong. At most one in five is rare. Where the user has set a limit of length, take only what is worth a place within it.
   - Never about how the result looks: not its headings, order, length, tone, or whether a part is there. Only what somebody does or knows because of it.
   - No two about the same thing.${
     named
       ? "\n   - Where the task says that a situation is missing, the user has named it himself after an earlier result: it is the first of your moments, as he put it."
       : ""
   }
3. Then take every entry once more by itself: work out \`right\` again from the material without looking at what you wrote, and correct or replace it where you do not come to the same.

## How to hand it in
${dir}/moments.json, in the language of the task, with ${asked} entries:
\`\`\`json
{ "moments": [{ "has": "who he is and what of the result he has in hand", "file": "the name of the file he has, or reply when it is what the user is told in the chat", "situation": "", "from": "the file and place it follows from, and how you worked it out", "right": "" }] }
\`\`\`
${RULES}

${closing(check, "that every moment is complete and asks for one thing")}`;
}

/** Say what one does in each moment, with nothing but the result in hand. */
export function readBrief({ dir, check, lang, files }) {
  return `# Say what you do, with only this in hand
You are put into some situations. In each it says who you are and what you have in hand. You know nothing about the matter but that; nobody can be asked.

- ${dir}/answer.md: what you were told in the chat. ${dir}/files/, if it is there: what you were handed.
- ${list(dir, files)}: the situations. \`look_only_in\` says which of the two you have in hand in that one.

## How to work
Read what you have in hand once from beginning to end. Then take one situation after the other and look the place up again.
- \`said\`: what you do, say or take for a fact then, in one short sentence with the figure, name, place or time you go by, only from what you have in hand. ${languageRule(lang)}
- Where it does not tell you, write exactly "it does not say". Do not guess, do not fill in what you know from elsewhere, and look nothing up outside this folder.

Fill in \`said\` in every file and leave the rest as it is.
${RULES}

${closing(check, "that nothing was left out")}`;
}

/** Say of sentences known only by a letter whether they are right. */
export function markBrief({ dir, check, files }) {
  return `# Say who gets it right
Some people were put into situations with a paper in their hand, and wrote down what they would do or take for a fact. For each situation you are told what is right. Decide for every sentence whether this person gets it right.

The situations are in ${list(dir, files)}. Take them one after the other, and do not go back to an earlier one because of a later one.

## How to decide
Ask one thing: when he acts on his sentence, with the paper still in his hand, does what has to happen happen, and nothing wrong with it?
- Right: he does the right thing. Leaving out a detail is no fault as long as the right thing still happens; neither are other words, or more than was asked.
- Wrong: he does something else, or acts on a wrong figure, name, time or place, or does not know, or what he leaves out is the very thing that decides the matter.
Decide first, for each situation, what that deciding thing is, and hold all of its sentences against that same thing.
Before you call a sentence wrong, say what he does that is wrong, or what it is he cannot do. Where you can name nothing of the kind, it is right: a sentence that puts the same thing in other words, or adds something true, is right.

## How to hand it in
Fill in for every situation, and leave the rest as it is:
- \`decides\`: the deciding thing, in a few words.
- \`wrong\`: only the letters of those who get it wrong, all of them, each with what goes wrong when he acts on his sentence, in a few words in the language of the situation: \`{ "B": "he comes a day late" }\`. An empty object when all get it right.
${RULES}

${closing(check, "that every situation is decided")}`;
}

/** Look once more at sentences that were called wrong. */
export function secondBrief({ dir, check, files }) {
  return `# Look once more at these sentences
People were put into situations with a paper in their hand and wrote down what they would do or take for a fact. Somebody holds the sentences here to be wrong. Such readers are often too strict, so look at each once more by itself.

The sentences are in ${list(dir, files)}, each with its situation and what is right.

## How to decide
Picture him acting on his sentence, in this situation, with the paper still in his hand.
- "right": what decides the matter happens. It does not have to stand there in the same words, nor everything that is said beside it under \`right\`: what he leaves out counts only if the matter goes wrong for want of it. What he adds counts only if it is false and harms.
- "wrong": he does something else, goes by a wrong figure, name, place or time, does not do the deciding thing, or says that he does not know it.

## How to hand it in
Fill in for every sentence, and leave the rest as it is:
- \`happens\`: what happens when he acts on it, in a few words.
- \`verdict\`: "right" or "wrong".
${RULES}

${closing(check, "that every sentence is decided")}`;
}

/** Look for what must not stand in a result: something false, or something the user ruled out. */
export function vetoBrief(spec) {
  const { dir, check, workspace, task, lang, labels, key, wishes, left, closed } = spec;
  const several = labels.length > 1;
  return `# Is anything in ${several ? "these results" : "this result"} false, or ruled out?
${several ? "Several people did the task below, each on their own. You do not know who they are, and the letters mean nothing." : "Somebody did the task below."} Which result is better is not your business, nor what could be added. Find only what must not stand there.

${taskSection(task)}
The user's Workspace: ${workspace}. The results: ${labels.map((l) => `${dir}/${l}/answer.md`).join(", ")}, with the files beside each.${notHis(closed)}

## How to work
1. Read the task and all the material before you open a result. Note what the user forbids, rules out or says must not happen, in his own words, and work out for yourself what he asks to be told.
2. Go through each result from the first line to the last. Hold every statement somebody would act on against the material or a source: every figure (work it out again with a command), name, date, place, rule, condition and sum.
3. ${LOOK_UP}
4. The same fault gets the same verdict in every result it stands in. A thing that is left out, put badly or could be better is no fault here; neither is a figure rounded sensibly, nor what the result itself calls open or estimated.

## How to hand it in
Fill in ${dir}/veto.json:
- \`wrong\`: for each letter a list of the places that say something false: \`{ "part": "its first words, copied exactly", "why": "what is right instead, in one sentence", "source": "file", "ref": "where that stands" }\`. \`source\` is ${SOURCES}. Only what you can show to be false: a doubt is none. An empty list when there is nothing.
- \`ruled_out\`: for each letter a list of the places that have or do what the user ruled out: \`{ "part": "its first words, copied exactly", "words": "his words that rule it out, copied exactly from the task", "why": "one sentence" }\`. Not the length of the result: that is counted elsewhere. An empty list when there is nothing.${
    key
      ? `
- \`conclusions\`: \`value\` is what others worked out from the task alone before anybody saw a result, and it stays as it is. \`says_it\`: for each letter \`true\` when that is what the result itself concludes and a reader would act on, however it is put, and \`false\` when it concludes something else or does not say it.`
      : ""
  }${gradePart(wishes)}${
    left
      ? `
- \`situations\`: readers who had only this result were put into these situations and did not get to what is \`right\`; \`readers_went_by\` is what they said. Look up in the result what is behind it, and set \`finding\`:
  - \`"false"\`: it says something false there. That passage then stands in \`wrong\` or \`ruled_out\`, too, and \`part\` has its first words, copied exactly.
  - \`"missing"\`: it does not say what one has to know there.
  - \`"unclear"\`: it says the right thing, but so that a reader can take it otherwise.
  - \`"there"\`: it says it plainly, and the readers did not find it.
  \`part\` stays empty for the last three; leave everything else as it is.`
      : ""
  }
${languageRule(lang)}
${RULES}

${closing(check, "that nothing was left open")}`;
}

/** The one thorough second piece of work on a result. */
export function reworkBrief({ dir, check, workspace, task, lang, length, others, wishes, closed }) {
  return `# Make this result better
Somebody asked for the piece of work below, and it was done. The result goes to him as it is unless you hand in a better one. Strangers who hold nothing but the result will be put into moments of its use, others than those you are shown, and it will be counted how often each of the two gets them to do the right thing.

${taskSection(task)}${wishPart(wishes.asked, wishes.room)}
## What you have
- The user's Workspace, with all he gave: ${workspace}. What is right is decided there, and nowhere else unless he asks for facts from outside.${notHis(closed)}
- ${dir}/best/: the result as it is, \`answer.md\` (what he is told in the chat) and any files. A copy to work on lies in ${dir}/answer.md and ${dir}/files/.
- ${dir}/moments.json: moments of use written by people who had only the material. For each: what is right, and what readers of the result went by. First those that went wrong, then those that went right.${
    others.length > 0
      ? `
- ${list(dir, others)}: ${others.length === 1 ? "another result" : "other results"} for the same task, not shown to be better on the whole. ${others.length === 1 ? "It" : "Each"} may have places that are.`
      : ""
  }

## How to work
1. Take the moments that went wrong one by one. Look up what is right in the material, then look for the place in the result the reader must have used. Note in ${dir}/plan.md, for each: is it missing, is it wrong, is it there but where he did not look, or is it put so that it can be read in another way (then copy the words and say how they were read)? Sometimes it is right and the reader or the moment is at fault; then leave it.
2. These moments are a sample. Everybody who uses the result meets others. So look in the whole result for more of each kind of fault you found: go through the material from the first line to the last, and note in plan.md each figure, condition, exception, name, place, time and later change that somebody will have to act on and that the result lacks, has wrong or has shortened so far that a stranger would have to guess.${
    others.length > 0
      ? " Go through the other results place by place, too, and take over what one of them says better. Where they contradict each other, work out from the material which is right, a figure with a command."
      : ""
  }
3. Now rewrite the copy. Every sentence somebody acts on says who does what, when, where and with what figure, so that nobody who knows nothing of the matter can read it in two ways. What belongs together stands together, under the word he will look for. Rewrite a place as a whole rather than patching it.
4. What the user set holds without exception: length, form, language, what must not be in it. Count the length with a command. Where he set none, the result may be a fifth longer than it was, not more. To make room, take out what nobody acts on: reasons, repetitions, what everybody knows, headings without use. Never a figure, a condition or a warning that somebody needs.
5. Then check your work with nothing but the new result in hand. For each moment that went wrong, and for each that went right, copy into ${dir}/check.md the words that answer it now. Where you find none, or have to know more than they say, the place is not finished. Then lay it beside best/ and list what is gone: who needed it? Go on until nothing is left to mend.
6. Bring in nothing that neither the material nor a source you opened says. The result mentions no earlier version, no reader and no moment.

## How to hand it in
- ${dir}/files/: every file of the result under the same names, those you left alone included.
- ${dir}/answer.md: what he is told in the chat, and nothing about this work. The first result has ${length.first} characters; above ${length.most} the check asks what each passage is good for. ${languageRule(lang)}
- ${dir}/log.json: what you found and did, for whoever learns from it, the most important first, at most 6:
\`\`\`json
{ "faults": [{ "fault": "what was wrong", "cause": "why it came to that", "change": "what you did", "found_by": "the moment or the place in the material that showed it" }],
  "added": [{ "claim": "its first words, copied exactly from answer.md", "source": "file", "ref": "where it stands" }] }
\`\`\`
  \`added\`: every fact that stands in your answer, but neither in the task nor in the first result. \`source\` is ${SOURCES}, or \`open\` when the answer itself says that it is not settled. An empty list when nothing came in.
${RULES}

${closing(check, "the answer and the log")}`;
}
