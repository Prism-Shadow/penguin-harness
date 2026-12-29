import {
  S,
  approvalKey,
  hasPendingWithinOrigin,
  localWorkTime,
} from "@prismshadow/penguin-web/internal";
import type { ToolCallItem } from "@prismshadow/penguin-web/internal";

import type { RunState } from "./body/transcript-parts";

/**
 * A settled span, or a clock from `sinceMs` on, on top of `offsetMs`; without a start, an ellipsis.
 */
type ToolCallDuration =
  { live: false; ms: number } | { live: true; sinceMs?: number; offsetMs?: number };

/** Refused, and never run. To the model it is an `aborted` output, as a call cut short is. */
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
 * How a command ended that did not end well, from the note core puts at its output's end. The call
 * did its work, and `grep` ends with 1 when nothing matches: no failure, and no success either.
 */
export function exitText({ name, output, outputComplete }: ToolCallItem): string | undefined {
  if (!outputComplete || !COMMAND_TOOLS.has(name)) return undefined;
  const [, code, signal] =
    /\[(?:exit code: (\w+)|terminated by signal (\w+))\]\s*$/.exec(output.slice(-80)) ?? [];
  return code === undefined ? signal : S.chat.exitCode(code);
}

/**
 * Who decided, as far as it is known: a rule, or an answer given in this browser. The record of any
 * other does not tell a person's answer from the approval mode's.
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

/** It waits for the person, for its own approval or for one under the subagent it runs. */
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
 * `pending`: its own approval is asked, which stops its clock. `awaits`: it waits for the person,
 * for itself or for its subagent, whose wait is part of its time.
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
  // Writing the arguments and running, without the wait for the person. A refused call has none.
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
