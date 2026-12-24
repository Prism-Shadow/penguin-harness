/**
 * The chat header's elapsed time: how long work was going on in a conversation, its subagents'
 * included, so that it covers the same work as the Tokens beside it (specs/06 会话用时).
 *
 * It is the length of the union of every Task span, the conversation's own and each subagent's at
 * any depth: what ran side by side counts once, and time in which nothing ran not at all. A span
 * is a Task as the stream model opens and closes it, from its first message to its last request's
 * end (or, for a subagent, the stop that cut it short), in server time from the records' own
 * timestamps, so a reload finds the same figure. The part before a history window comes from the
 * server (`MessagesPageInfo.prior.work`).
 *
 * The local clock only moves what is still running, and is read as server time to do so.
 */
import { isEventMessage } from "@prismshadow/amsp";
import { isTaskBegin } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp";
import type { StreamModel } from "./stream-model";
import { sessionRunning } from "./stream-model";
import { liveSessionElapsedMs, mergedIntervalMs } from "./task-stats";

export interface SessionWork {
  /** The time work was going on, up to now. */
  totalMs: number;
  /** The part of it in which only subagents worked, the conversation itself being idle. */
  subagentsOnlyMs: number;
}

/** Whether anything in the conversation is at work: itself, or a subagent at any depth. */
export function sessionWorking(model: StreamModel): boolean {
  return (
    model.taskOpen ||
    model.stats.priorWork.running.length > 0 ||
    subagentsWorking(model.subagents.values())
  );
}

/** Whether one of these subagents, or one under them at any depth, has a Task going on. */
export function subagentsWorking(subs: Iterable<StreamModel>): boolean {
  for (const sub of subs) {
    if ((sub.taskOpen && sessionRunning(sub)) || subagentsWorking(sub.subagents.values()))
      return true;
  }
  return false;
}

/**
 * How long these subagents of `model` were at work up to now, those under them included: the part
 * of the conversation's figure that is theirs, by the same spans, so it never exceeds that figure.
 */
export function subagentsWorkMs(
  model: StreamModel,
  subs: Iterable<StreamModel>,
  nowMs: number,
): number {
  const spans: Array<[number, number]> = [];
  addSubagentSpans(subs, nowMs - (model.workClock.offsetMs ?? 0), spans);
  return mergedIntervalMs(spans.filter(([start, end]) => end > start));
}

export function sessionWork(model: StreamModel, nowMs: number): SessionWork {
  const { stats } = model;
  const prior = stats.priorWork;
  const ownMs = model.taskOpen ? Math.max(0, nowMs - model.taskStartLocalMs) : 0;
  const nowServerMs = Math.max(
    model.taskOpen ? model.taskFirstTsMs + ownMs : 0,
    nowMs - (model.workClock.offsetMs ?? 0),
  );
  const spans: Array<[number, number]> = [...prior.spans, ...stats.workSpans];
  if (model.taskOpen) spans.push([model.taskFirstTsMs, model.taskFirstTsMs + ownMs]);
  for (const { since } of prior.running) spans.push([since, nowServerMs]);
  addSubagentSpans(model.subagents.values(), nowServerMs, spans);
  const after = spans
    .map(([start, end]): [number, number] => [Math.max(start, prior.from), end])
    .filter(([start, end]) => end > start);
  const totalMs = prior.ms + mergedIntervalMs(after);
  const own = liveSessionElapsedMs(stats, model.taskOpen, model.taskStartLocalMs, nowMs);
  return { totalMs, subagentsOnlyMs: Math.max(0, totalMs - own) };
}

function addSubagentSpans(
  subs: Iterable<StreamModel>,
  nowServerMs: number,
  spans: Array<[number, number]>,
): void {
  for (const sub of subs) {
    spans.push(...sub.stats.workSpans);
    if (sub.taskOpen) {
      // Nothing closes a subagent's last Task here but its next one; its own records say
      // whether it still runs.
      const end = sessionRunning(sub)
        ? nowServerMs
        : (stoppedAtMs(sub) ?? sub.taskLastReqEndMs ?? sub.taskLastTsMs);
      spans.push([sub.taskFirstTsMs, end]);
    }
    addSubagentSpans(sub.subagents.values(), nowServerMs, spans);
  }
}

/**
 * When a stop cut this subagent's last Task short; undefined for one that ended by itself. Its
 * last request may have ended long before, with a command still running: that was work, and a
 * figure that went by the request would jump back on Stop.
 */
function stoppedAtMs(sub: StreamModel): number | undefined {
  let closedBy: AmspRecord | undefined;
  for (const record of sub.taskRecords) {
    if (isTaskBegin(record)) closedBy = undefined;
    else closedBy ??= record;
  }
  if (!closedBy || !isEventMessage(closedBy) || closedBy.payload.type !== "abort") return undefined;
  // The next start of the server writes this one for a Task its last exit cut off.
  if (closedBy.payload.error_code === "server_shutdown") return undefined;
  const ms = Date.parse(closedBy.timestamp ?? "");
  return Number.isNaN(ms) ? undefined : ms;
}
