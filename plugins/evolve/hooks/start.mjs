#!/usr/bin/env node
// Self-Evolution Mode's user_prompt hook, run by the host for every message sent with the mode on.
//
// stdin:  { "hook": "user_prompt", "session_id", "trace_path", "scratchpad_dir", "prompt" }
// stdout: { "context": "…" }, which follows the user's message.
//
// Whether the message is a task is the model's call; everything after that is `evolve.mjs`'s. So
// this text is short: how to tell, what to write down, and the one command that begins the run.
import path from "node:path";
import { readInput, visiblePath, writeLauncher } from "./files.mjs";
import { readRequest } from "./report.mjs";
import { standardExample, standardRules } from "./standard.mjs";
import { WISHES_EXAMPLE, WISHES_RULES } from "./wishes.mjs";
import { canGoOn, loadRun, offerRun, saveRun } from "./run.mjs";

const input = readInput();
const scratchpad = String(input.scratchpad_dir || "");
const prompt = String(input.prompt || "").trim();
if (!scratchpad || !prompt) {
  process.stderr.write("start.mjs: scratchpad_dir and a non-empty prompt are required\n");
  process.exit(1);
}

const command = writeLauncher(path.join(scratchpad, "evolve"), "evolve", ["run", scratchpad]);
const last = loadRun(scratchpad);
const { undo, missed, named, on } = readRequest(prompt);
const answer = (lines) =>
  process.stdout.write(`${JSON.stringify({ context: lines.join("\n") })}\n`);

// `message.mjs` has a word on every message while a run is in progress, with the mode on or off.
if (last?.status === "running") process.exit(0);
if (undo !== undefined) {
  // `message.mjs` says how.
  answer([
    "RSI Loop: this message is no task, so no run starts for it. Do only what the note about the upgrade says that comes with this message.",
  ]);
} else if (on && canGoOn(last)) {
  answer([
    `RSI Loop: the user wants the last run to go on. Run \`${command} more\` and do what it prints. Do not do the task yourself.`,
  ]);
} else {
  // "The standard missed: …" is the last task again, with the user's rule added to the standard, and
  // "A situation is missing: …" the same with a situation in which the result will be tried.
  const again = missed && last?.rubric ? last : null;
  const run = offerRun({
    scratchpad,
    session: String(input.session_id || ""),
    request: again ? `${again.request}\n\n${prompt}` : prompt,
    follows: again?.run,
    named: Boolean(again && (named || again.named)),
    language: again?.language,
    command,
  });
  const setup = visiblePath(path.join(scratchpad, "evolve", run.run, "setup.json"));
  // A run that ended with nobody there to read its report (the server went down) is told of once.
  const unseen =
    last &&
    !last.reported &&
    (last.status === "done" || (["stopped", "failed"].includes(last.status) && !last.explained));
  if (unseen) saveRun({ ...last, reported: true });
  answer([
    "RSI Loop is on for this message.",
    ...(unseen
      ? [
          `An earlier run ended without its report being shown (${last.agent ? `${last.outcome}, version ${last.agent.from} to ${last.agent.to}` : last.reason}). Mention that in one sentence.${last.handover?.shown || !last.delivered ? "" : ` Its result is in ${visiblePath(last.delivered.answer)}; show the user that as well, before anything else.`}`,
        ]
      : []),
    "",
    "First decide: does the user ask for a piece of work whose result can be right or wrong, better or worse? If not (a greeting, a question about this conversation, small talk, or a request you must ask back about first), answer normally and ignore the rest.",
    "",
    "If it does, do NOT do the work and do not look anything up for it. Background subagents do it, and a script scores and decides. Your part now is two steps:",
    `1. Write ${setup}, before anyone has seen an answer:`,
    "```json",
    "{",
    '  "context": "what the user said or decided EARLIER in this conversation and the task depends on. Empty for a first message. Only facts: no rule, interpretation or conclusion of yours.",',
    '  "criteria": [',
    standardExample("    "),
    "  ],",
    `  "wishes": [${WISHES_EXAMPLE}]`,
    "}",
    "```",
    `   \`criteria\` is the scoring standard. ${standardRules()}`,
    `   ${WISHES_RULES}`,
    ...(again
      ? [
          named
            ? `   - This is the last task again. The user has named a situation in which the result has to help; others will try it in that one, too. Take the last standard as it is: ${JSON.stringify(again.rubric.criteria)}`
            : `   - This is the last task again, because its standard missed something. Start from the last standard, keep it, and add the user's rule as a criterion with "mandatory": true, taking its points from the others. The last standard: ${JSON.stringify(again.rubric.criteria)}`,
        ]
      : []),
    `2. Run \`${command} begin ${run.run}\` and do what it prints.`,
  ]);
}
