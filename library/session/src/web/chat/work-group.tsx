/**
 * The session's "Reasoning & Tools" group: a run of consecutive thinking and tool-call items,
 * drawn by the work group the compaction row shares (step-group.tsx), which owns the head, the
 * rows and the expand policy.
 *
 * What is decided here is the run's title, state and clock, from the stream model:
 *
 * - Running vs Done: the group only counts as done once the model stops calling tools. While it
 *   is the last segment and the Task runs, the model could add another step at any moment (with
 *   a brief gap between two steps where no item is active), so it shows "Running"; it flips to
 *   "Done" once a later message pushes it away from the end, or the Task finishes. Following this
 *   rather than the per-item activity is what keeps the group from collapsing between steps.
 * - The group clock runs only while thinking, generating tool arguments or executing a tool.
 * - The last step of a settled Task carries how the Task ended, which the title reports.
 * - A run whose every call was refused did nothing: it says so in place of "Done", with who
 *   refused when that is one and the same for all. One with some calls refused counts them after
 *   its steps (step-group.tsx).
 */
import { S } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { MessageItem } from "./message-item";
import type { StreamRenderContext } from "./message-stream";
import { SessionStepGroup, stepActive, type StepGroupHead } from "./step-group";
import { decisionText } from "./tool-activity";
import { deniedWork, summarizeWork } from "./work-summary";

/**
 * Item kinds that belong in the group: thinking, tool calls, and retry notices whose ladder did
 * not give up (keeping an in-turn retry inside the work group instead of splitting it in two; a
 * ladder that gave up ended the run and stays outside at the end of the turn).
 */
export function isWorkItem(item: ChatItem): boolean {
  return (
    item.kind === "thinking" ||
    item.kind === "tool_call" ||
    (item.kind === "reconnect" && !item.gaveUp)
  );
}

/** Whether a retry notice inside the group is waiting or sending its next attempt. */
function hasWaitingRetry(items: ChatItem[]): boolean {
  return items.some((it) => it.kind === "reconnect" && !it.gaveUp && !it.retrying);
}

/** The run's head: its title as status, its state and its activity clock. */
function runHead(items: ChatItem[], ctx: StreamRenderContext, isLast: boolean): StepGroupHead {
  // A pending approval still needs the activity indicator, even though its clock is paused.
  const stepRunning = items.some((it) => stepActive(it, ctx));
  // Last segment + Task running = the model might still call another tool → Running, even with
  // no active item right now.
  const running = (isLast && ctx.taskRunning) || stepRunning || hasWaitingRetry(items);
  const { durationMs, startMs } = summarizeWork(items);
  const last = items.at(-1);
  const work =
    last && (last.kind === "thinking" || last.kind === "tool_call" || last.kind === "reconnect")
      ? last
      : undefined;
  const outcome = work?.workOutcome;
  const { denied, all } = deniedWork(items);
  const refused = all && (outcome ? outcome.state === "done" : !running);
  const refusedAs = new Set(denied.map(decisionText));
  const title =
    outcome?.state === "failed"
      ? S.chat.workFailed
      : outcome?.state === "stopped"
        ? S.chat.workStopped
        : !outcome && running
          ? S.chat.workRunning
          : refused
            ? ((refusedAs.size === 1 ? [...refusedAs][0] : undefined) ?? S.chat.decisionDeny)
            : S.chat.workDone;
  return {
    terminal: outcome && { state: refused ? "stopped" : outcome.state, label: title },
    state: refused ? "stopped" : (outcome?.state ?? (running ? "running" : "done")),
    stepRunning,
    // A group of thinking only is thinking; anything with a tool call in it is tool work.
    kind: items.some((it) => it.kind === "tool_call") ? "tool" : "thinking",
    // The title doubles as status: "Running" while in progress, "Done" when finished.
    title,
    refused,
    ...(startMs !== undefined ? { startMs } : {}),
    durationMs,
  };
}

export function SessionWorkGroup({
  items,
  ctx,
  isLast,
}: {
  items: ChatItem[];
  ctx: StreamRenderContext;
  /** Whether this group is the last segment of the message stream (current turn still in progress): decides the default expanded/collapsed state. */
  isLast: boolean;
}) {
  return (
    <SessionStepGroup
      head={runHead(items, ctx, isLast)}
      steps={items}
      ctx={ctx}
      live={isLast && ctx.taskRunning}
      renderStep={(item, last) => <MessageItem item={item} ctx={ctx} last={last} />}
    />
  );
}
