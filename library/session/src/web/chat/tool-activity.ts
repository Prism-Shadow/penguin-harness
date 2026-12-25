import {
  S,
  approvalKey,
  hasPendingWithinOrigin,
  localWorkTime,
} from "@prismshadow/penguin-web/internal";
import type { ToolCallItem } from "@prismshadow/penguin-web/internal";

import type { RunState } from "./body/transcript-parts";

/**
 * How long a call took: a settled span, or a live clock counting from `sinceMs` on top of an earlier
 * settled segment (`offsetMs`); a live clock with no known start shows an ellipsis.
 */
type ToolCallDuration =
  { live: false; ms: number } | { live: true; sinceMs?: number; offsetMs?: number };

/**
 * Whether the call was refused and never ran. The refusal feeds the model an `aborted` output, so
 * the status alone reads like a call cut short.
 */
export function isDenied(item: ToolCallItem): boolean {
  return (
    (item.decision === "deny" || item.decision === "forbidden") && item.outputStatus === "aborted"
  );
}

/** Whether the call ran, or was to run, and did not do it: an error, a time limit. */
export function isFailed({ outputStatus }: ToolCallItem): boolean {
  return outputStatus !== undefined && outputStatus !== "completed" && outputStatus !== "aborted";
}

/** The tools whose output ends with the code their command ended with. */
const COMMAND_TOOLS = new Set(["exec_command", "input_command"]);

/**
 * How a command ended that did not end well, in words, from the note core puts on its output's
 * last line (`resultForExit`). The call itself did its work, and `grep` ends with 1 when nothing
 * matches, so this is no failure; it is no success either, so its row has no tick ("exited").
 */
export function exitText({ name, output, outputComplete }: ToolCallItem): string | undefined {
  if (!outputComplete || !COMMAND_TOOLS.has(name)) return undefined;
  const [, code, signal] =
    /\[(?:exit code: (\w+)|terminated by signal (\w+))\]\s*$/.exec(output.slice(-80)) ?? [];
  return code === undefined ? signal : S.chat.exitCode(code);
}

/**
 * Who decided, in words, as far as it is known. A command-policy rule has a decision of its own,
 * and an answer given in this browser is remembered while the page is open. Every other decision
 * says only what it was: the record does not tell a person's answer from the approval mode's.
 */
export function decisionText(item: ToolCallItem): string | undefined {
  const byYou = item.decisionSource === "manual";
  switch (item.decision) {
    case "allow":
      return byYou ? S.chat.approvedByYou : S.chat.approved;
    case "deny":
      return byYou ? S.chat.deniedByYou : S.chat.denied;
    case "forbidden":
      return S.chat.deniedByRule;
    default:
      return undefined;
  }
}

/**
 * Whether a call waits for the person: its own approval is asked, or one anywhere under the
 * subagent it runs. Nothing goes on until they answer, so what stands for the call (its row, its
 * group's line, the child's node) says so and holds still.
 */
export function toolAwaitsReader(
  item: ToolCallItem,
  {
    origin,
    pendingApprovals,
  }: { origin: readonly string[]; pendingApprovals: ReadonlyMap<string, unknown> },
): boolean {
  if (pendingApprovals.has(approvalKey(origin, item.toolCallId))) return true;
  const child = item.subagentSessionId ?? item.subagentPointer;
  return (
    child !== undefined &&
    !item.outputComplete &&
    hasPendingWithinOrigin(pendingApprovals.keys(), [...origin, child])
  );
}

/**
 * State and clock shared by the tool's detail card and its compact step header. `pending`: this
 * call's own approval is asked, which stops its clock; `awaits`: it waits for the person, for
 * itself or for its subagent, whose wait is part of the time the call takes.
 */
export function toolActivity(item: ToolCallItem, pending: boolean, awaits = pending) {
  const executing = item.callComplete && !item.outputComplete && !pending;
  // Argument-generation segment (settled): the live execution timer accumulates on top of this as a baseline, so the displayed duration doesn't shrink back once output arrives.
  const genMs =
    item.argStartedAtMs !== undefined && item.callStartedAtMs !== undefined
      ? Math.max(0, item.callStartedAtMs - item.argStartedAtMs)
      : 0;
  const failed = item.outputStatus !== undefined && item.outputStatus !== "completed";
  const denied = isDenied(item);
  const state: RunState = awaits
    ? "waiting"
    : executing || item.callStreaming
      ? "running"
      : denied
        ? "denied"
        : failed
          ? "failed"
          : exitText(item) !== undefined
            ? "exited"
            : "done";
  const stateLabel = awaits
    ? S.chat.approvalWaiting
    : state === "running"
      ? S.chat.workRunning
      : state === "done" || state === "exited"
        ? (exitText(item) ?? decisionText(item) ?? S.chat.workDone)
        : denied
          ? decisionText(item)
          : isFailed(item)
            ? S.chat.workStepsFailed
            : S.chat.workStopped;
  // Total duration = argument generation + execution, excluding the approval wait: settled once
  // known; while executing, a live segment from the approval grant (or from call completion when
  // no approval was needed) on top of the generation baseline; while waiting on approval, frozen
  // at the settled generation segment; while the arguments stream, a live clock from their start
  // (an ellipsis when no start time is known). A refused call never ran: it has none.
  const duration: ToolCallDuration | undefined = denied
    ? undefined
    : item.durationMs !== undefined
      ? { live: false, ms: item.durationMs }
      : executing
        ? {
            live: true,
            sinceMs: localWorkTime(item, item.approvalAtMs ?? item.callStartedAtMs),
            offsetMs: genMs,
          }
        : pending
          ? genMs > 0
            ? { live: false, ms: genMs }
            : undefined
          : item.callStreaming
            ? { live: true, sinceMs: localWorkTime(item, item.argStartedAtMs) }
            : undefined;
  return { state, stateLabel, duration };
}
