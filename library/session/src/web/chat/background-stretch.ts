/**
 * Which rows of the transcript are a record of background work, and how they join into stretches
 * that show as one line (`ActivityStretch`).
 *
 * A row is quiet when the harness started it and it asks nothing of the reader: a report of a
 * background task that finished or was stopped, a message the harness injected, and, in a Task one
 * of those started, the agent's steps, a compaction, an MCP connection and a stats row with no
 * reply behind it. Neighbouring quiet rows are one stretch, across Tasks. Everything else ends it:
 * any text of the agent (with its files and its stats), memory changes, a step that waits on an
 * approval or a retry, a work group that failed, was stopped or holds a subagent that failed, a
 * failed report, an error, a failed or partial compaction, a server that did not connect, a model switch.
 *
 * A Task the reader started — a prompt, a steer, a schedule — is his: its work groups stay where
 * they are, and a message the harness adds right behind a prompt belongs to that prompt. A goal's
 * rounds are his in the same way: the harness starts each one, on what he asked for.
 */
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import { compactionDegraded } from "@prismshadow/penguin-web/internal";
import { parseBackgroundTaskDoneMessage } from "./agent-handoff";
import { isGoalRound } from "./goal-round";
import { isBackgroundCall, isDetachedCall } from "./tool-call-card";

/** One drawn row of the transcript: a run of the agent's steps, or a single item. */
export type Segment =
  { type: "group"; items: ChatItem[] } | { type: "single"; item: ChatItem; images?: string[] };

/** Neighbouring segments that are drawn together: a stretch of quiet ones, or the rest. */
export interface Block {
  quiet: boolean;
  /** They belong to Tasks the harness started. */
  own: boolean;
  segs: Segment[];
}

/** The id of a segment's first item, which it keeps while steps join it. */
export const segmentId = (seg: Segment): number =>
  seg.type === "group" ? seg.items[0]!.id : seg.item.id;

/** Whether an item opens a Task or a message of its own in the transcript. */
const isMessage = (item: ChatItem): boolean =>
  item.kind === "user_text" || item.kind === "user_image" || item.kind === "user_steering";

/** How a background task ended, from its report; null for any other item. */
function reportStatus(item: ChatItem): "completed" | "failed" | "stopped" | null {
  if (item.kind !== "background_notice" && item.kind !== "user_text") return null;
  return parseBackgroundTaskDoneMessage(item.text)?.done.status ?? null;
}

/** Whether a segment of a Task the harness started is only a record. */
function quietInOwnTask(seg: Segment, needsAction: (item: ChatItem) => boolean): boolean {
  if (seg.type === "group") {
    return !seg.items.some(
      (item) =>
        needsAction(item) ||
        (item.kind === "tool_call" &&
          item.name === "run_subagent" &&
          (item.outputStatus === "fatal" || item.outputStatus === "aborted")) ||
        ((item.kind === "thinking" || item.kind === "tool_call" || item.kind === "reconnect") &&
          item.workOutcome !== undefined &&
          item.workOutcome.state !== "done"),
    );
  }
  const { item } = seg;
  switch (item.kind) {
    case "task_stats":
      return item.assistantText.trim() === "" && item.memoryChanges === undefined;
    case "compaction":
      return (
        item.reason !== "manual" &&
        (item.running || (item.status === "completed" && !compactionDegraded(item)))
      );
    case "mcp_connect":
      return (
        item.running ||
        (item.failed === undefined && item.waiting === undefined && item.aborted !== true)
      );
    case "subagent":
      return !needsAction(item);
    default:
      return false;
  }
}

/** Splits the transcript's segments into stretches and the rest, in order. */
export function backgroundBlocks(
  segs: readonly Segment[],
  needsAction: (item: ChatItem) => boolean,
): Block[] {
  const blocks: Block[] = [];
  /** The Task at hand was started by the harness. */
  let own = false;
  /** The segment before was the reader's message: what the harness adds to it is part of it. */
  let behindPrompt = false;
  for (const seg of segs) {
    const single = seg.type === "single" ? seg.item : undefined;
    let quiet: boolean;
    if (single !== undefined && (isMessage(single) || single.kind === "background_notice")) {
      const status = reportStatus(single);
      const injected =
        single.kind === "user_text" && single.sender === "harness" && !isGoalRound(single.text);
      quiet = status !== null ? status !== "failed" : injected;
      if (status === null && !injected) own = false;
      else if (single.kind === "user_text" && !behindPrompt) own = true;
      behindPrompt = status === null && !injected;
    } else {
      quiet = own && quietInOwnTask(seg, needsAction);
      behindPrompt = false;
    }
    const last = blocks.at(-1);
    if (last !== undefined && last.quiet === quiet && last.own === own) last.segs.push(seg);
    else blocks.push({ quiet, own, segs: [seg] });
  }
  return blocks;
}

/** A segment that draws a row; a stats row with nothing said shows only while its Task is hovered. */
const drawsRow = (seg: Segment): boolean => seg.type === "group" || seg.item.kind !== "task_stats";

/** Whether a stretch folds: one row alone is as quiet as the line would be. */
export function foldsAway(segs: readonly Segment[]): boolean {
  return segs.filter(drawsRow).length > 1;
}

/** Launches seen before: a call's arguments are parsed once it has returned, and only once. */
const launches = new WeakMap<ChatItem, boolean>();

function launched(item: ChatItem & { kind: "tool_call" }): boolean {
  let is = launches.get(item);
  if (is === undefined) {
    is = isBackgroundCall(item.argumentsText) || isDetachedCall(item.output);
    launches.set(item, is);
  }
  return is;
}

/**
 * What a stretch got done: a finished background task is a step, and so is a tool call that
 * returned, except the one that started a background task — its report is that step.
 */
export function stretchSteps(segs: readonly Segment[]): {
  finished: number;
  stopped: number;
  started: number;
} {
  let finished = 0;
  let started = 0;
  let stopped = 0;
  for (const seg of segs) {
    for (const item of seg.type === "group" ? seg.items : [seg.item]) {
      if (item.kind === "tool_call") {
        if (item.outputOnly || !item.outputComplete) continue;
        if (launched(item)) started++;
        else finished++;
      } else {
        const status = reportStatus(item);
        if (status === "completed") finished++;
        else if (status === "stopped") stopped++;
      }
    }
  }
  return { finished, stopped, started };
}

/**
 * A stretch's identity while rows join it at either end: the key it had when any of its rows was
 * last drawn. Returns the keys of this render, to be handed in at the next.
 */
export function stretchKeys(
  previous: ReadonlyMap<number, number>,
  stretches: readonly (readonly Segment[])[],
): Map<number, number> {
  const keys = new Map<number, number>();
  const taken = new Set<number>();
  for (const segs of stretches) {
    const ids = segs.map(segmentId);
    const known = ids
      .map((id) => previous.get(id))
      .find((key) => key !== undefined && !taken.has(key));
    const key = known ?? ids[0]!;
    taken.add(key);
    for (const id of ids) keys.set(id, key);
  }
  return keys;
}
