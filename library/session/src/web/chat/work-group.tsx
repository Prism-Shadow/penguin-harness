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
 */
import { S, elidedPreview, stripAnsi } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { MessageItem } from "./message-item";
import type { StreamRenderContext } from "./message-stream";
import { SessionStepGroup, stepActive, type StepGroupHead } from "./step-group";
import { getToolInlineCard, WorkGroupInlineCardsContext } from "./tool-inline-cards";
import { summarizeWork } from "./work-summary";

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
  const title =
    outcome?.state === "failed"
      ? S.chat.workFailed
      : outcome?.state === "stopped"
        ? S.chat.workStopped
        : !outcome && running
          ? S.chat.workRunning
          : S.chat.workDone;
  return {
    terminal: outcome && { ...outcome, label: title },
    state: outcome?.state ?? (running ? "running" : "done"),
    stepRunning,
    // A group of thinking only is thinking; anything with a tool call in it is tool work.
    kind: items.some((it) => it.kind === "tool_call") ? "tool" : "thinking",
    // The title doubles as status: "Running" while in progress, "Done" when finished.
    title,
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
  const inlineCards = items.flatMap((item) => {
    if (item.kind !== "tool_call" || !item.outputComplete) return [];
    const renderer = getToolInlineCard(item.name);
    if (!renderer) return [];
    const output = stripAnsi(
      elidedPreview(item.output, item.elidedOutput, "payload.output", "\n…\n"),
    );
    const node = renderer({
      toolCallId: item.toolCallId,
      toolName: item.name,
      argumentsText: item.argumentsText,
      output,
      outputComplete: item.outputComplete,
    });
    return node ? [{ key: item.id, node }] : [];
  });

  const group = (
    <SessionStepGroup
      head={runHead(items, ctx, isLast)}
      steps={items}
      ctx={ctx}
      renderStep={(item) => <MessageItem item={item} ctx={ctx} />}
    />
  );

  if (inlineCards.length === 0) return group;

  return (
    <div>
      <WorkGroupInlineCardsContext.Provider value={true}>
        {group}
      </WorkGroupInlineCardsContext.Provider>
      <div className="mt-2 space-y-2">
        {inlineCards.map((entry) => (
          <div key={entry.key}>{entry.node}</div>
        ))}
      </div>
    </div>
  );
}
