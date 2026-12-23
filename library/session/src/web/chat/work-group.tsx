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
 * - Waiting: a step asks for an approval, its own or its subagent's. Nothing goes on until the
 *   person answers, so the line says that it waits, with the hourglass, and nothing in it moves.
 * - The group clock runs only while thinking, generating tool arguments or executing a tool.
 * - The last step of a settled Task carries how the Task ended, which the title reports.
 * - A run whose every call was refused or failed did nothing: it says so in place of "Done",
 *   naming who refused when one answer covers them all. One with some such calls counts them
 *   beside its steps (step-group.tsx).
 */
import { memo } from "react";
import { S, useLastingWait } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { MessageItem } from "./message-item";
import type { StreamRenderContext } from "./message-stream";
import { SessionStepGroup, stepActive, stepNeedsAction, type StepGroupHead } from "./step-group";
import { decisionText, toolAwaitsReader } from "./tool-activity";
import { summarizeWork, undoneWork } from "./work-summary";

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

/** Where a run stands: how it ended, whether it goes on, and whether a step waits for the person. */
function runStanding(items: ChatItem[], ctx: StreamRenderContext, isLast: boolean) {
  const stepRunning = items.some((it) => stepActive(it, ctx));
  // Last segment + Task running = the model might still call another tool → Running, even with
  // no active item right now.
  const running = (isLast && ctx.taskRunning) || stepRunning || hasWaitingRetry(items);
  const last = items.at(-1);
  const work =
    last && (last.kind === "thinking" || last.kind === "tool_call" || last.kind === "reconnect")
      ? last
      : undefined;
  const outcome = work?.workOutcome;
  const waiting =
    running &&
    outcome === undefined &&
    items.some((it) => it.kind === "tool_call" && toolAwaitsReader(it, ctx));
  return { stepRunning, running, outcome, waiting };
}

/**
 * The run's head: its title as status, its state and its activity clock. One step that waits for
 * the person (`waiting`) outranks those that run: the line says so and holds still.
 */
function runHead(
  items: ChatItem[],
  ctx: StreamRenderContext,
  isLast: boolean,
  { stepRunning, running, outcome, waiting }: ReturnType<typeof runStanding>,
): StepGroupHead {
  const { durationMs, startMs } = summarizeWork(
    items,
    isLast && ctx.taskRunning && !outcome ? (item) => stepNeedsAction(item, ctx) : undefined,
  );
  // A group of thinking alone names what it is: "Thinking" while it may still go on, "Thought"
  // once the reply has moved past it. "Done" would be read as the run's state, and the run may
  // still be writing its reply under this very group.
  const thinkingOnly = items.every((it) => it.kind === "thinking");
  const { denied, failed, all } = undoneWork(items);
  const deniedBy = new Set(denied.map(decisionText));
  const undone = all && (outcome ? outcome.state === "done" : !running);
  const refused = undone && failed.length === 0;
  const settled = undone ? (refused ? "denied" : "failed") : undefined;
  const title =
    outcome?.state === "failed"
      ? S.chat.workFailed
      : outcome?.state === "stopped"
        ? S.chat.workStopped
        : waiting
          ? S.chat.runWaiting
          : !outcome && running
            ? thinkingOnly
              ? S.chat.workThinking
              : S.chat.workRunning
            : refused
              ? ((deniedBy.size === 1 ? [...deniedBy][0] : undefined) ?? S.chat.denied)
              : undone
                ? S.chat.workStepsFailed
                : thinkingOnly
                  ? S.chat.workThought
                  : S.chat.workDone;
  return {
    terminal: outcome && { state: settled ?? outcome.state, label: title },
    state: settled ?? outcome?.state ?? (waiting ? "waiting" : running ? "running" : "done"),
    stepRunning,
    // A group of thinking only is thinking; anything with a tool call in it is tool work.
    kind: thinkingOnly ? "thinking" : "tool",
    // The title doubles as status: "Running", "Waiting for you", then "Done".
    title,
    ...(startMs !== undefined ? { startMs } : {}),
    // As on its rows: what never ran has no time.
    durationMs: refused ? undefined : durationMs,
  };
}

export const SessionWorkGroup = memo(
  function SessionWorkGroup({
    items,
    ctx,
    isLast,
  }: {
    items: ChatItem[];
    ctx: StreamRenderContext;
    /** Whether this group is the last segment of the message stream (current turn still in progress): decides the default expanded/collapsed state. */
    isLast: boolean;
  }) {
    const originPrefix = ctx.origin.length > 0 ? `${ctx.origin.join("/")}:` : "";
    const standing = runStanding(items, ctx, isLast);
    // An answer followed by the next question does not make it run in between.
    const waiting = useLastingWait(
      standing.waiting,
      standing.running && standing.outcome === undefined,
    );
    return (
      <SessionStepGroup
        head={runHead(items, ctx, isLast, { ...standing, waiting })}
        steps={items}
        ctx={ctx}
        live={isLast && ctx.taskRunning}
        renderStep={(item, last) => <MessageItem item={item} ctx={ctx} last={last} />}
        persistKey={items[0] ? `${originPrefix}wg-${items[0].id}` : undefined}
      />
    );
  },
  (prev, next) => {
    if (
      prev.isLast !== next.isLast ||
      prev.ctx !== next.ctx ||
      prev.items.length !== next.items.length
    ) {
      return false;
    }
    if (next.isLast || next.ctx.taskRunning) return false;
    for (let i = 0; i < next.items.length; i++) {
      const a = prev.items[i];
      const b = next.items[i]!;
      if (a !== b) return false;
      if (b.kind === "thinking" && (b.streaming || b.elided || b.bodyLoad)) return false;
      if (
        b.kind === "tool_call" &&
        (b.callStreaming ||
          b.outputStreaming ||
          !b.outputComplete ||
          b.elidedCall ||
          b.elidedOutput ||
          b.bodyLoad)
      ) {
        return false;
      }
      if (b.kind === "reconnect") return false;
    }
    return true;
  },
);
