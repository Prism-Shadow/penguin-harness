// The scoring standard as its authors are asked for it: the main Agent for the user's task, a
// subagent for every other task of the same kind. It is written before anybody has done the
// task. Half of it says what must be right, the other half what separates a good result from a
// quick one, in levels, so that 100 points mean that an expert would change nothing.
import { FULL, LEVELS, WITH_LEVELS } from "./score.mjs";

/** One criterion of each kind, as JSON to copy. */
const EXAMPLE = [
  '{ "name": "short name", "points": 50, "checks": ["a yes/no statement about the result"] }',
  '{ "name": "short name", "points": 17, "levels": ["first step", "a clear step up", "what only an expert\'s result has"] }',
];

export const standardExample = (indent) => EXAMPLE.map((line) => `${indent}${line}`).join(",\n");

/** How to write one. `solved`: the author knows the right result and names it in the checks. */
export const standardRules = ({
  solved = false,
} = {}) => `The standard has two halves, ${FULL} points in all. A result that is right but was done quickly should end up between 50 and 80. ${FULL} means that an expert in the field would change nothing.

First half, what must be right: 1 to 3 criteria with \`checks\`, ${FULL / 2} points together. Each has 1 to 5 yes/no statements.
- Ask for exactly what the task's words ask for, no less and no more: where they want everything or the whole, so does the check.
${
  solved
    ? "- Name the expected fact in the check."
    : `- A check says WHAT must be right, never the value you expect: "the total payable is correct", not "the total is 1,500". Nor how to get there: which rule, rate or base applies is for others to find. You have not looked into the task, so you do not know the answer. What the user only mentions (a plan, an estimate, a draft) may be wrong; do not make it a check that the result agrees with it.`
}
- \`"run": true\` when the result can be executed or computed (a program, a function, a query, a formula) and the criterion shows in what it gives back for some input. Then nearly all of this half belongs there: a script measures it on trials, so describe the behaviour. Never for how the thing is written or explained.
- For work without a right answer, such as a text, this half holds the facts and the conditions the user set.

Second half, what an expert hands over and a quick result leaves out: exactly ${WITH_LEVELS} criteria with \`levels\`, the other ${FULL / 2} points. Each has exactly ${LEVELS} statements that build on one another. The first is what a decent quick result already has, the second what a careful professional adds, the last what perhaps one good result in ten has.
- This half never asks again for what the first half or a trial already shows. A result can be right in everything and still have none of it.
- Ask first what this user will do with the result, and what goes wrong for him when it is merely correct. Every level has to pass one test: would he do or decide something differently with it? If not, leave it out. Take the ${WITH_LEVELS} things from here that matter most to him:
  - Awkward cases, for a result that is used more than once or a plan that can still go wrong: input or facts that turn out differently, a limit nearly reached, and what then becomes of it. For a case that is over, only what the other side can dispute, never how it would be with other facts.
  - Proof: he, or somebody he has to convince, can check it: sources named to the exact place, figures that can be worked out again step by step, tests that come with it and were run; for what changes by the hour, such as prices or seats, when it was looked up.
  - What comes next: what to do, in which order, by when, and what can go wrong or is still open.
  - Ready to use: the answer comes first, the form fits its purpose, and nothing could be cut without a loss.
  - For a program these three: what its user meets when the input is wrong or incomplete, and whether the message tells him what to do; whether somebody else can check it; whether he can change it later. Nothing that would make ordinary input harder.
  - For a text or a design: it fits this reader and this occasion and no other.
- Every level names something a reader can point at in the result, so that two people decide alike: "answers the objection the other side will raise, with the source", not "is thorough".
- Never ask for anything the user would not miss, and never for length: a short result can reach the last level.
- Where the user limited the form or the length, the levels fit into that limit.

Scoring rules the user gave himself replace all of this: take them over with his points, word for word, as criteria with \`checks\` and \`"given": true\`; then the two halves do not apply.
\`"judged": true\` marks a criterion with \`checks\` that only an opinion can settle. \`"mandatory": true\` only for what the user said must be so.
Names are headings of a few words. Names and statements in the language of the task.`;
