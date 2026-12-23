/**
 * What a typed line answers to a yes/no question in the terminal.
 *
 * Only a clear yes runs a tool call, and only a clear no refuses it. Every other line is no
 * answer: the question is asked again and the call goes on waiting. What a bare Enter does is
 * one value, `BARE_ENTER`: the prompt's `[Y/n]` and the reading of an empty line both follow it.
 *
 * Behind a pipe or a file nobody reads the question, and a line may have been written for something
 * else: there each line answers one question, and any but a clear yes is a no.
 */
import type { ApprovalDecision } from "@prismshadow/penguin-core";

/** What a bare Enter does at an approval question: allow, deny, or ask again. */
export type BareEnter = ApprovalDecision | "ask";

/** What a bare Enter does at an approval question. */
export const BARE_ENTER: BareEnter = "allow";

/** The keys a question offers; the capital is what Enter alone means, and no capital means it is no answer. */
export function answerKeys(bareEnter: BareEnter): string {
  if (bareEnter === "allow") return "[Y/n]";
  return bareEnter === "deny" ? "[y/N]" : "[y/n]";
}

/** Clear answers in both languages, whatever language the prompt is in: the words the prompts offer. */
const YES = new Set(["y", "yes", "是", "批准"]);
const NO = new Set(["n", "no", "否", "不", "拒绝", "不批准"]);

/** Reads one line: a yes, a no, nothing typed, or none of these. */
export function readAnswer(line: string): "yes" | "no" | "empty" | "unclear" {
  // NFKC: a Chinese input method in full-width mode types `ｙ`, not `y`.
  const answer = line.normalize("NFKC").trim().toLowerCase();
  if (answer === "") return "empty";
  if (YES.has(answer)) return "yes";
  return NO.has(answer) ? "no" : "unclear";
}

/** The decision one line gives an approval question; null when it gives none and the question is asked again. */
export function approvalAnswer(
  line: string,
  bareEnter: BareEnter = BARE_ENTER,
): ApprovalDecision | null {
  const answer = readAnswer(line);
  if (answer === "yes") return "allow";
  if (answer === "no") return "deny";
  return answer === "empty" && bareEnter !== "ask" ? bareEnter : null;
}

/** Whether `input` is a terminal, where a person reads the question and can be asked again. */
export function isTerminal(input: NodeJS.ReadableStream): boolean {
  return (input as { isTTY?: boolean }).isTTY === true;
}

/** What Enter alone does at a question read from `input`. */
export function bareEnterOn(input: NodeJS.ReadableStream): BareEnter {
  return isTerminal(input) ? BARE_ENTER : "deny";
}

/** The decision a line from `input` gives; null, and the question is asked again, only on a terminal. */
export function answerFrom(
  input: NodeJS.ReadableStream,
  line: string,
  bareEnter: BareEnter = bareEnterOn(input),
): ApprovalDecision | null {
  return approvalAnswer(line, bareEnter) ?? (isTerminal(input) ? null : "deny");
}

/** Whether a `[y/N]` confirmation (leaving the chat, opening a new shell) was answered yes; every other line is a no. */
export function confirmed(line: string): boolean {
  return readAnswer(line) === "yes";
}
