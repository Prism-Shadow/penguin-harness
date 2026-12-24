/**
 * A subagent's state: the one reading the background tray, the row in the reply and the agents
 * panel all show, so that they cannot say different things about the same subagent.
 *
 * - `waiting`: an approval under it waits for the person.
 * - `running`: a Task of its own, or of a subagent under it, is going on.
 * - `queued`: no Task is, yet the runtime calls it running: it waits for something, such as its
 *   own background work. Only once that has lasted a moment: between two Tasks of one round (a
 *   stop hook that sends it on, a notice it answers at once) the records read as waiting for an
 *   instant, and a mark that says so would only flicker.
 * - `done` / `failed` / `stopped`: how its latest round ended.
 *
 * A subagent whose records are not on the page is at work when the runtime or the server's
 * listing says so. The parent's notes about it are never consulted: they outlive the run.
 */
import { useEffect, useMemo, useState } from "react";
import type { TaskState } from "@prismshadow/penguin-ui";
import { taskRunState } from "@prismshadow/amsp/records";
import { hasPendingWithinOrigin, subagentsWorking } from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";
import type { SubagentRuntimeInfo } from "@prismshadow/penguin-server/api";

import { childRunning } from "./agent-topology";
import type { StreamRenderContext } from "./message-stream";
import { subagentEnd } from "./subagent-end";

const WAIT_HOLD_MS = 1_500;

/** What is known of the conversation's subagents beside their records. */
export interface SubagentSignals {
  /** The subagents the runtime calls running (`task_state.subagents`). */
  live: ReadonlySet<string>;
  /** The server's listing, session id → running, for the ones whose records are not here. */
  listed?: ReadonlyMap<string, boolean> | undefined;
  /** The moment this reading is of, in server time. */
  nowServerMs: number;
}

export interface SubagentRef {
  sessionId: string;
  model: StreamModel | null | undefined;
  /** Its chain, ending with its own session id. */
  origin: readonly string[];
}

/** Whether its round is over: nothing goes on, and there is nothing to stop. */
export function subagentOver(state: TaskState): boolean {
  return state === "done" || state === "failed" || state === "stopped";
}

function waitingSince(model: StreamModel): number {
  return Date.parse(taskRunState(model.taskRecords).lastTaskEnd ?? "");
}

export function subagentState(
  { sessionId, model, origin }: SubagentRef,
  { pendingApprovals, subagents }: Pick<StreamRenderContext, "pendingApprovals" | "subagents">,
): TaskState {
  const atWork =
    childRunning(sessionId, model, subagents?.listed) ||
    (model ? subagentsWorking(model.subagents.values()) : false);
  const live = subagents?.live.has(sessionId) === true;
  if (!atWork && !live) return model ? subagentEnd(model) : "done";
  if (hasPendingWithinOrigin(pendingApprovals.keys(), [...origin])) return "waiting";
  if (atWork || !model) return "running";
  // Launched, and none of its Tasks has closed yet: its first one is about to open.
  const since = waitingSince(model);
  return subagents!.nowServerMs - since >= WAIT_HOLD_MS ? "queued" : "running";
}

/** When the next of these subagents' waits has lasted long enough to show; Infinity for none. */
function nextWaitMs(model: StreamModel, live: ReadonlySet<string>, nowServerMs: number): number {
  let next = Infinity;
  for (const [sessionId, child] of model.subagents) {
    const left = live.has(sessionId) ? waitingSince(child) + WAIT_HOLD_MS - nowServerMs : NaN;
    if (left > 0) next = Math.min(next, left);
    next = Math.min(next, nextWaitMs(child, live, nowServerMs));
  }
  return next;
}

/** The signals for this render; it renders again when a wait has lasted long enough to show. */
export function useSubagentSignals(
  model: StreamModel,
  subagents: readonly SubagentRuntimeInfo[],
  listed: ReadonlyMap<string, boolean> | undefined,
): SubagentSignals {
  const [, redraw] = useState(0);
  const live = useMemo(
    () => new Set(subagents.filter((s) => s.running).map((s) => s.sessionId)),
    [subagents],
  );
  const nowServerMs = Date.now() - (model.workClock.offsetMs ?? 0);
  const next = nextWaitMs(model, live, nowServerMs);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => redraw((n) => n + 1), Math.min(next, WAIT_HOLD_MS));
    return () => clearTimeout(timer);
  });
  return { live, listed, nowServerMs };
}
