/**
 * Thinking and tool calls in a row, as one group (step-group.tsx draws it). Its title, state and
 * clock are decided here. It is done once the model calls no more tools: while it is the last thing
 * in a running Task another step can come at any moment, and it stays open. A step that waits for
 * the person makes it say so and hold still. One in which nothing was done, as every call was
 * refused or failed, says that in place of "Done".
 */
import { memo } from "react";
import { S, useLastingWait } from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { itemState, sameList } from "./item-state";
import { MessageItem } from "./message-item";
import type { StreamRenderContext } from "./message-stream";
import { SessionStepGroup, stepActive, stepNeedsAction, type StepGroupHead } from "./step-group";
import { decisionText, toolAwaitsReader } from "./tool-activity";
import { summarizeWork, undoneWork } from "./work-summary";

/** What belongs in the group. A retry that gave up ended the run, and stands after it. */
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

/** The group's line. A step that waits for the person (`waiting`) outranks those that run. */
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
  // A group of thinking alone is not "Done": the reply under it may still be written.
  const thinkingOnly = items.every((it) => it.kind === "thinking");
  const { denied, failed, all, exited } = undoneWork(items);
  const deniedBy = new Set(denied.map(decisionText));
  const over = outcome ? outcome.state === "done" : !running;
  const undone = all && over;
  const refused = undone && failed.length === 0;
  // Without a tick where nothing but commands with an error code is in it.
  const settled = undone ? (refused ? "denied" : "failed") : over && exited ? "exited" : undefined;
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
    // As on its rows: what never ran has no time. Nor is there a figure
    // for a wait that came before anything took any.
    durationMs:
      refused || (waiting && outcome === undefined && (durationMs ?? 0) < 100)
        ? undefined
        : durationMs,
  };
}

interface WorkGroupProps {
  items: ChatItem[];
  ctx: StreamRenderContext;
  /** Whether this group is the last segment of the message stream (current turn still in progress): decides the default expanded/collapsed state. */
  isLast: boolean;
}

export function SessionWorkGroup(props: WorkGroupProps) {
  return <DrawnGroup {...props} states={props.items.map(itemState)} />;
}

const DrawnGroup = memo(
  function DrawnGroup({ items, ctx, isLast }: WorkGroupProps & { states: readonly ChatItem[] }) {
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
  // The group the run is at is always drawn: its clock and its last step go on.
  (prev, next) =>
    !next.isLast &&
    !prev.isLast &&
    prev.ctx === next.ctx &&
    sameList(prev.items, next.items) &&
    sameList(prev.states, next.states),
);
