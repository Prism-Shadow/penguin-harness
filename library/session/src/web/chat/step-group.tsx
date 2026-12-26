/**
 * The work group's one head and body, shared by both groups the transcript draws: the agent's run
 * (运行中 / 运行完毕, work-group.tsx) and a compaction (压缩中 / 压缩完毕, compaction-banner.tsx).
 * Both are the transcript's `ActivityGroup` (body/activity-card.tsx, on the kit's Trace) given step navigation, so they share one
 * header (title as status, step count, duration, chevron, the running mark, the failed state),
 * one body (the steps one tree level down, each the transcript's own thinking or tool row) and
 * one expand policy (open while running, folded once settled, the reader's toggles kept, the
 * display mode honoured, forced open while a step waits on the reader or a search needs the
 * rows). What differs is what the caller decides: the title words, the run state and the clock,
 * and the rows a compaction adds after its steps (its summary or its hand-over).
 *
 * The count is the run group's: the tool calls started in the group, omitted at zero. Thinking
 * and retry rows are steps on screen but add nothing to it. Refused calls are counted beside it, so
 * a folded group never passes one off as done.
 */
import { Fragment, useContext } from "react";
import type { ReactNode } from "react";
import {
  ActivityGroup,
  DEFAULT_ACTIVITY_DISPLAY_MODE,
  type ActivityGroupProps,
  type ActivityGroupRow,
  type ActivityStepSummary,
} from "./body/activity-card";

import {
  FindRevealContext,
  S,
  approvalKey,
  hasPendingWithinOrigin,
  toolDisplayName,
  useActivityAppearance,
} from "@prismshadow/penguin-web/internal";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { ToolApproval } from "./tool-approval";
import { toolRowDetails } from "./tool-call-card";
import { toolActivity, toolAwaitsReader } from "./tool-activity";
import type { StreamRenderContext } from "./message-stream";
import { ladderGoesOn } from "./request-notice";
import { summarizeWork, undoneWork } from "./work-summary";

/** Whether a step is still in progress (drives spinner display): streaming, executing, or has a pending approval. */
export function stepActive(item: ChatItem, ctx: StreamRenderContext): boolean {
  if (item.kind === "thinking") return item.streaming;
  if (item.kind === "tool_call") {
    if (item.callStreaming || item.outputStreaming) return true;
    if (item.callComplete && !item.outputComplete) return true;
    return ctx.pendingApprovals.has(approvalKey(ctx.origin, item.toolCallId));
  }
  return false;
}

/**
 * Which steps have an action the reader may need to reach from a different page. `last`: the step
 * the run is at, where a retry goes on for as long as its attempt runs.
 */
export function stepNeedsAction(item: ChatItem, ctx: StreamRenderContext, last = false): boolean {
  if (item.kind === "reconnect") return ladderGoesOn(item, last);
  return (
    item.kind === "tool_call" && ctx.pendingApprovals.has(approvalKey(ctx.origin, item.toolCallId))
  );
}

/** Show the child's approval badge without changing the parent tool's own execution state. */
function hasChildApproval(item: ChatItem, ctx: StreamRenderContext): boolean {
  if (item.kind !== "tool_call" || ctx.pendingApprovals.size === 0) return false;
  const child = item.subagentSessionId ?? item.subagentPointer;
  return (
    child !== undefined &&
    hasPendingWithinOrigin(ctx.pendingApprovals.keys(), [...ctx.origin, child])
  );
}

/** What the compact display mode's head says about a step while it is the current one. */
function stepSummary(
  item: ChatItem,
  ctx: StreamRenderContext,
  toolAliases: boolean,
  last: boolean,
): ActivityStepSummary | undefined {
  if (item.kind === "thinking") {
    return {
      kind: "thinking",
      label: S.chat.thinking,
      state: item.streaming ? "running" : "done",
    };
  }
  if (item.kind === "tool_call") {
    const { state, stateLabel } = toolActivity(
      item,
      stepNeedsAction(item, ctx),
      toolAwaitsReader(item, ctx),
    );
    const { description, target } = toolRowDetails(
      item.name,
      item.argumentsText,
      !item.callStreaming,
    ).shown;
    return {
      kind: "tool",
      label: toolDisplayName(item.name, toolAliases) || S.chat.unknownTool,
      description,
      target,
      state,
      stateLabel,
    };
  }
  if (item.kind === "reconnect") {
    return {
      kind: "event",
      label: S.chat.workRetryStep(item.attempt),
      state: ladderGoesOn(item, last) ? "waiting" : "done",
    };
  }
}

/** What a group's caller decides; the steps, the count, the rows and the expand policy are shared. */
export type StepGroupHead = Pick<
  ActivityGroupProps,
  | "kind"
  | "state"
  | "stepRunning"
  | "title"
  | "mark"
  | "attention"
  | "detail"
  | "startMs"
  | "durationMs"
  | "terminal"
  | "actions"
>;

export function SessionStepGroup({
  head,
  steps,
  ctx,
  live = false,
  renderStep,
  after = [],
  expandable = false,
  persistKey,
}: {
  head: StepGroupHead;
  /** The group's steps in order: thinking, tool calls and in-turn retry notices. */
  steps: readonly ChatItem[];
  ctx: StreamRenderContext;
  /** Whether the run is still at this group: its last step may go on. */
  live?: boolean;
  /** One step's row, the transcript's own (the run group's may hold a retry line). */
  renderStep: (item: ChatItem, last: boolean) => ReactNode;
  /** Rows after the steps, the caller's own: a compaction's summary or its hand-over. */
  after?: readonly ActivityGroupRow[];
  /** Keep the chevron with no row yet: a compaction that will write a summary has it from its start. */
  expandable?: boolean;
  /** Stable key within the session for persisting expand/collapse state across unmounts. */
  persistKey?: string;
}) {
  const appearance = useActivityAppearance();
  const toolAliases = appearance?.toolAliases ?? false;
  // `pending` forces the body open without touching the group's own open state, so the reader's
  // choice is back once the reason is gone: a subagent's approval waiting inside, or a search of
  // this region, which can only see the rows while they are mounted. What the person can answer
  // here, a step's own approval or a retry that goes on, stands under the group and forces nothing.
  const revealedForFind = useContext(FindRevealContext);
  const { steps: count } = summarizeWork(steps);
  const lastStep = live ? steps.at(-1) : undefined;
  const needsAction = (item: ChatItem) => stepNeedsAction(item, ctx, item === lastStep);
  const { denied, failed, all, exits } = undoneWork(steps);
  // What the title says of all of them is not counted again.
  const told = head.state === "denied" || (head.state === "failed" && all && !denied.length);
  const undone = told
    ? undefined
    : S.chat.workGroupUndone(failed.length, denied.length, exits) || undefined;
  // What stands under the group is not listed as well; a call that waits is, where it is alone.
  const listed = steps.filter((item) => !needsAction(item));
  const alone = listed.length === 0 && after.length === 0;
  const childAsks = steps.some((item) => hasChildApproval(item, ctx));
  const rows: ActivityGroupRow[] = [
    ...(alone ? steps.filter((item) => item.kind === "tool_call") : listed).map((item) => ({
      key: item.id,
      summary: () => stepSummary(item, ctx, toolAliases, item === lastStep),
      active: stepActive(item, ctx) || needsAction(item),
      needsAction: needsAction(item) || (item.kind === "tool_call" && toolAwaitsReader(item, ctx)),
      oneLine: item.kind === "thinking" || item.kind === "tool_call",
      content: () => renderStep(item, item === lastStep),
    })),
    ...after,
  ];
  const group = (
    <ActivityGroup
      {...head}
      // The line keeps to its title; what it waits for stands under it.
      titled={steps.some(needsAction) && !childAsks}
      displayMode={appearance?.activityDisplayMode ?? DEFAULT_ACTIVITY_DISPLAY_MODE}
      count={count ? S.chat.workGroupSteps(count) : undefined}
      undone={undone}
      pending={revealedForFind || childAsks}
      stepNavigation={{ elapsed: S.chat.workElapsed, revealAll: revealedForFind }}
      {...(persistKey !== undefined ? { persistKey } : {})}
      {...(rows.length > 0 || expandable ? { rows } : {})}
    />
  );
  // A retry that is all there is so far says it alone. A group may have no steps at all: a compaction.
  const bare =
    steps.length > 0 &&
    after.length === 0 &&
    steps.every((item) => item.kind === "reconnect" && needsAction(item));
  return (
    <>
      {!bare && group}
      {steps.map(
        (item) =>
          (item.kind === "tool_call" && <ToolApproval key={item.id} item={item} ctx={ctx} />) ||
          (item.kind === "reconnect" && needsAction(item) && (
            <Fragment key={item.id}>{renderStep(item, item === lastStep)}</Fragment>
          )),
      )}
    </>
  );
}
