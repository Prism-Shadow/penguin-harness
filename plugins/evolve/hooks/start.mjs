#!/usr/bin/env node
// Self-Evolution Mode's user_prompt hook, run by the host for every message sent with the mode on.
//
// stdin:  { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "prompt" }
// stdout: { "context": "…" }, which follows the user's message.
//
// Whether the message is a task is the model's call; everything after that is `evolve.mjs`'s. So
// this text is short: how to tell, what to write down, and the one command that says what is next.
import path from "node:path";
import { readInput, visiblePath, writeLauncher } from "./files.mjs";
import { phaseOf, readRequest } from "./report.mjs";
import { loadRun, offerRun, saveRun } from "./run.mjs";

const input = readInput();
const scratchpad = String(input.scratchpad_dir || "");
const prompt = String(input.prompt || "").trim();
if (!scratchpad || !prompt) {
  process.stderr.write("start.mjs: scratchpad_dir and a non-empty prompt are required\n");
  process.exit(1);
}

const command = writeLauncher(path.join(scratchpad, "evolve"), "evolve", ["run", scratchpad]);
const last = loadRun(scratchpad);
const { undo, missed } = readRequest(prompt);
const answer = (lines) =>
  process.stdout.write(`${JSON.stringify({ context: lines.join("\n") })}\n`);

if (last?.status === "running") {
  answer([
    "Self-Evolution Mode: a run is already in progress in the background and goes on by itself.",
    `Where it is: ${phaseOf(last).text}`,
    "Answer the user's message above now, directly and yourself. Do not start a second run for it, and do not wait for the first one.",
    `Only if the message is about the run: \`${command} status\` says where it is, \`${command} stop\` ends it when the user wants that.`,
    `If no subagent of the run is at work any more (after a restart, for example), run \`${command} next\` once you have answered.`,
  ]);
} else if (undo !== undefined) {
  // `undo.mjs` says how, with the mode on or off.
  answer([
    "Self-Evolution Mode: this message is no task, so no run starts for it. Do only what the note about the upgrade says that comes with this message.",
  ]);
} else {
  // "The standard missed: …" is the last task again, with the user's rule added to the standard.
  const again = missed && last?.rubric ? last : null;
  const run = offerRun({
    scratchpad,
    session: String(input.session_id || ""),
    request: again ? `${again.request}\n\n${prompt}` : prompt,
    follows: again?.run,
    language: again?.language,
    command,
  });
  const setup = visiblePath(path.join(scratchpad, "evolve", run.run, "setup.json"));
  // A run that ended with nobody there to read its report (the server went down) is told of once.
  const unseen = last?.status === "done" && !last.reported;
  if (unseen) saveRun({ ...last, reported: true });
  answer([
    "Self-Evolution Mode is on for this message.",
    ...(unseen
      ? [
          `An earlier run ended without its report being shown (${last.outcome}, version ${last.agent.from} to ${last.agent.to}). Mention that in one sentence.`,
        ]
      : []),
    "",
    "First decide: does the user ask for a piece of work whose result can be right or wrong, better or worse? If not (a greeting, a question about this conversation, small talk, or a request you must ask back about first), answer normally and ignore the rest.",
    "",
    "If it does, do NOT do the work and do not look anything up for it. Background subagents do it, a script decides, and you only pass things on:",
    `1. Write ${setup}, before anyone has seen an answer:`,
    "```json",
    "{",
    '  "context": "what the user said or decided EARLIER in this conversation and the task depends on. Empty for a first message. Only facts: no rule, interpretation or conclusion of yours.",',
    '  "criteria": [',
    '    { "name": "short name", "points": 40, "checks": ["a yes/no statement about the result"], "judged": false, "run": false, "mandatory": false }',
    "  ]",
    "}",
    "```",
    "   This is the scoring standard: 3 to 6 criteria, 100 points in total, each with 1 to 5 checks. Names and checks in the user's language.",
    "   - Scoring rules the user gave come first, with their points, word for word.",
    "   - Derive the rest from what the user needs from the result. Prefer facts anybody can check (a figure, a deadline, code that runs, a source that says so) over style.",
    '   - A check says WHAT must be right, never the value you expect: "the total payable is correct", not "the total is 1,500". Nor how to get there: which rule, rate or base applies is for the reviewers to find. You have not looked into the task, so you do not know the answer. What the user only mentions (a plan, an estimate, a draft) may be wrong; do not make it a check that the result agrees with it.',
    "   - Where the result rests on something outside the task, a rule or a published figure, one check asks whether it rests on the one that applies here and names its source.",
    '   - "run": true when the result can be executed or computed (a program, a function, a query, a formula) and the criterion shows in what it gives back for some input. Most of the points of such a result belong there: a script measures them on trials written by others, so describe the behaviour in the checks and leave the trials out. Never for how the thing is written or explained.',
    '   - "judged": true for what only an opinion can settle, like tone. "mandatory": true only for what the user said must be so.',
    ...(again
      ? [
          `   - This is the last task again, because its standard missed something. Start from the last standard, keep it, and add the user's rule as a criterion with "mandatory": true, taking its points from the others. The last standard: ${JSON.stringify(again.rubric.criteria)}`,
        ]
      : []),
    `2. Run \`${command} begin ${run.run}\` and do exactly what it prints. Every later step is told to you the same way.`,
  ]);
}
