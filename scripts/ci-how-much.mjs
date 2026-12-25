#!/usr/bin/env node
/**
 * Decides how much of Kit Checks a push gets. Its first job asks here, before any other starts.
 *
 * - Everything: the line (`ui-rewrite`, `kit/next`); a commit that asks for it, with `Final: yes` or
 *   `Check: yes` on a line of its own message; a run started by hand.
 * - Any other push: only what one machine ends in a minute or two, the rules and the limits, and
 *   the first job says how to ask for the rest. A branch is pushed far more often than somebody
 *   looks at its checks, and each whole run holds eight machines, three of them for 20 minutes.
 *
 * Only the last commit of the push counts: a mark further back was for that commit.
 */
import { appendFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The branches that are always checked in full. */
export const LINE = ["ui-rewrite", "kit/next"];

/** Whether a commit's message asks for everything: the mark stands on a line of its own. */
export const asks = (message) => /^[ \t]*(?:final|check):[ \t]*yes[ \t]*$/im.test(message ?? "");

/** Whether everything runs, for a run of `event` on `branch` whose last commit has `message`. */
export const everything = ({ event, branch, message }) =>
  event !== "push" || LINE.includes(branch) || asks(message);

/** What the first job says when it leaves the rest out. */
export const HOW_TO_ASK =
  "Only the rules and the limits ran: no types, no tests, no browser. For all of it put `Check: yes` " +
  "on a line of the last commit's message (`Final: yes` for the hash you hand over), or use Run " +
  "workflow on this branch.";

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { GITHUB_EVENT_NAME, GITHUB_REF_NAME, GITHUB_EVENT_PATH, GITHUB_OUTPUT } = process.env;
  const { head_commit: commit } = JSON.parse(readFileSync(GITHUB_EVENT_PATH, "utf8"));
  const all = everything({
    event: GITHUB_EVENT_NAME,
    branch: GITHUB_REF_NAME,
    message: commit?.message,
  });
  appendFileSync(GITHUB_OUTPUT, `everything=${all}\n`);
  if (all) console.log("Everything runs.");
  else {
    console.log(`::notice title=Not everything ran::${HOW_TO_ASK}`);
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${HOW_TO_ASK}\n`);
  }
}
