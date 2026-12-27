// The written job of whoever improves a program. Unlike everybody else he sees trials: the open
// part of the set, in full. What decides about his work is the sealed part, which he hears of.
import { closing, languageRule, RULES, SOURCES, taskSection } from "./briefs.mjs";
import { wishPart } from "./wishes.mjs";

export function programBrief({
  dir,
  check,
  workspace,
  task,
  lang,
  again,
  own,
  length,
  lines,
  guard,
  wishes,
}) {
  return `# Make this program better
Several people did the task below, each on his own. The result that got most right when it was run is the one to mend. It lies here${own ? "" : ", and so does the first of all, which the user knows"}. Hand in a better one. It will then be run on many more inputs, which nobody has seen, beside the first result. It takes that one's place only if it gets clearly more of them right.

${taskSection(task)}${wishPart(wishes.asked, wishes.room)}
## What you have
- ${dir}/best/: the result to start from, \`answer.md\` and its files. A copy to work on lies in ${dir}/answer.md and ${dir}/files/.${own ? "" : `\n- ${dir}/first/: the first result. What it gets right, yours has to get right, too.`}
- ${dir}/trials.json: inputs with what must come out and the words of the task that decide it. Many of them are there because the several results did not agree on them. The ones you do not see are of the same kinds, in other words and with other figures.
- ${dir}/faults.json: what readers of the first result missed in it beyond that, with the points to be won. They can be wrong: look at the place first.${
    again
      ? `\n- ${dir}/notes/: what earlier rounds found and changed. They did not bring a gain that could be confirmed.`
      : ""
  }
${
  guard
    ? `- ${dir}/guard.json, once you have run the check: how many of ${guard} further inputs, which nobody shows you, your program gets right, and how many the one you started from. Work that gets fewer goes back. Those of them that the first result gets right and yours does not are added to trials.json by the check; they have to come out right again.\n`
    : ""
}- The user's Workspace, if you need it: ${workspace}

## How to work
1. Run \`${check}\` before you change anything. It runs every trial on ${dir}/files/ and writes the ones that fail, with what was printed, to ${dir}/failing.json. Do this again whenever you like.
2. Sort the failing ones by cause, not by wording: which assumption in the program is wrong, and what other input does it get wrong as well? Write the causes into ${dir}/plan.md, the most frequent first.
3. For every cause write at least five inputs of your own into ${dir}/checks/, as different from the listed one as real people would put it, and the values that must come out, worked out from the task and not with the program. A change that makes only the listed input right is worth nothing: the ones that count are others.
4. Mend this program, cause by cause, one small change at a time: change the place that is wrong, and leave everything that works as it is. Do not write the program anew. One written anew gets right what you see and loses what you do not. Where a change needs room, shorten the place you are changing.${again ? ` What earlier rounds tried stands in ${dir}/notes/; look for causes they left.` : ""}
5. After every change run your own checks and \`${check}\`${guard ? ", and look at guard.json" : ""}. When fewer come out right than before the change, take it back and mend that cause in another way; ${dir}/last-good/ holds your files as they were when a check last found nothing lost. Then give ${dir}/${own ? "best" : "first"}/ and yours the same plain, ordinary input, at least forty of them in many wordings, and look at every place where they differ: each has to be better. Something plain that no longer works costs more than something difficult that now does.
6. Go on until every listed trial passes; the check sends back work with which one still fails. Where the task's words show that what a trial expects is wrong, object to it in log.json, with your reason. Somebody else then decides, who has both values before him and does not know whose they are. The user's limits on form and length still hold, and packing does not meet them: whoever changes this program next has to be able to read it. One statement to a line; no line longer than ${lines.longest} characters and no more than ${lines.long} above ${lines.readable}, as in what you started from, or the check sends it back. When a limit of the user's cannot be met with readable work, keep the readable work inside the limit and leave the rest undone.
7. Only then look at faults.json, and take from it what does not make ordinary input harder.

## How to hand it in
- ${dir}/files/: every file of the result, those you left alone included.
- ${dir}/answer.md: the whole answer as the user should read it: where the program is, how to start it, and what it does not do. How it behaves, what it copes with or that it was tested is not yours to say; he is told that in numbers, from tests. No account of what was changed, not a word about an earlier result, these trials, this file, folders or what was left unchanged. The first result has ${length.first} characters; above ${length.most} the check asks what each passage is good for. ${languageRule(lang)}
- ${dir}/log.json: what you found and did, for whoever learns from it, the most important first, at most 6:
\`\`\`json
{ "faults": [{ "fault": "what was wrong", "cause": "why it came to that", "change": "what you did", "found_by": "the check that showed it" }],
  "added": [{ "claim": "its first words, copied exactly from answer.md", "source": "command" }],
  "wrong_trials": [{ "id": "t0", "right": ["the value that is right"], "words": "the words of the task that decide it, copied exactly", "why": "one sentence" }] }
\`\`\`
  \`added\`: every fact that stands in your answer, but neither in the task nor in the first result. \`source\` is ${SOURCES}. An empty list when nothing came in.
  \`wrong_trials\`: only trials that fail because what they expect is wrong. \`right\` has one value for each expected one, or is \`null\` when the task leaves it open. An empty list as a rule.
${RULES}

${closing(check, "the trials, the answer and the log")}`;
}
