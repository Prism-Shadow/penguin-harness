/**
 * What the background tray shows of a conversation's subagents (pure; its test is
 * test/background-work.test.ts).
 *
 * - WHICH: a child the runtime lists with a `subagent_id` (nobody waits for its call any more)
 *   and calls running. The runtime's word decides, not the child's records: a child that ended
 *   its turn to wait for its own background work is still at its round, and only the runtime
 *   says so. The list comes with every `task_state`, a reconnect's snapshot included, so a
 *   restarted server leaves nothing behind that seems to run for ever.
 * - RUNNING OR QUEUED: while its round lasts, a child whose last Task has closed works at
 *   nothing: it waits for something. Its records say so.
 * - ENDED: a child whose round ended while the oldest one still at work was already going keeps
 *   its row, settled, until none runs. No state is kept for it, so a reload shows the same.
 *
 * A row says what the parent's call said the child is for, never the prompt: a prompt is written
 * for the child, and may hold what the person should not read as a status.
 */
import { taskRunState } from "@prismshadow/amsp/records";
import { sessionRunning } from "@prismshadow/penguin-web/internal";
import type { StreamModel, ToolCallItem } from "@prismshadow/penguin-web/internal";
import type { SubagentRuntimeInfo } from "@prismshadow/penguin-server/api";

import { parseBackgroundTaskDoneMessage } from "../agent-handoff";
import { agentIdFromRunSubagentArgs, descriptionFromRunSubagentArgs } from "../agent-topology";
import { subagentEnd } from "./subagent-end";
import type { SubagentEnd } from "./subagent-end";

export interface BackgroundChild {
  sessionId: string;
  /** Ends with the child's own id: where its approvals and its panel entry are found. */
  origin: string[];
  agentId: string | null;
  description: string | null;
  state: "running" | "queued" | SubagentEnd;
  /** The step it is at, or was at last; null before its first tool call. */
  step: ToolCallItem | null;
  /** When its round began, on this machine's clock; undefined when no loaded record says so. */
  sinceMs?: number;
  /** `queued` only: when its last Task closed, on this machine's clock. */
  idleSinceMs?: number;
  /** How long its round took, once it is over. */
  durationMs?: number;
}

interface Found {
  sessionId: string;
  origin: string[];
  model: StreamModel | null;
  argumentsText: string | null;
}

/** Every child on the page, a parent before its own children, in the order they were started. */
function childrenOf(model: StreamModel, origin: string[], out: Found[]): Found[] {
  for (const item of model.items) {
    const child =
      item.kind === "subagent"
        ? { sessionId: item.sessionId, model: item.model, argumentsText: null }
        : item.kind === "tool_call" && (item.subagentSessionId ?? item.subagentPointer)
          ? {
              sessionId: (item.subagentSessionId ?? item.subagentPointer)!,
              model: item.subagent ?? null,
              argumentsText: item.name === "run_subagent" ? item.argumentsText : null,
            }
          : null;
    if (child === null || out.some((found) => found.sessionId === child.sessionId)) continue;
    const at = [...origin, child.sessionId];
    out.push({ ...child, origin: at });
    if (child.model) childrenOf(child.model, at, out);
  }
  return out;
}

/** When the child was last sent to work: its latest input that is neither a notice nor a hook's. */
function roundStartMs(model: StreamModel): number | undefined {
  for (let i = model.items.length - 1; i >= 0; i--) {
    const item = model.items[i]!;
    if (item.kind !== "user_text" || item.sender === "harness") continue;
    if (parseBackgroundTaskDoneMessage(item.text) !== null) continue;
    return item.atMs;
  }
  return model.firstTsMs;
}

function lastStep(model: StreamModel): ToolCallItem | null {
  for (let i = model.items.length - 1; i >= 0; i--) {
    const item = model.items[i]!;
    // A call still being written has no words to show yet; the one before it stands until then.
    if (item.kind === "tool_call" && item.callComplete) return item;
  }
  return null;
}

/** The background children to show, in the order they were started; empty when none runs. */
export function backgroundWork(
  model: StreamModel,
  subagents: readonly SubagentRuntimeInfo[],
): BackgroundChild[] {
  const background = new Map(
    subagents.filter((s) => s.subagentId !== null).map((s) => [s.sessionId, s.running]),
  );
  const live = new Set(subagents.filter((s) => s.running).map((s) => s.sessionId));
  if (![...background.values()].includes(true)) return [];

  const offsetMs = model.workClock.offsetMs ?? 0;
  const found = childrenOf(model, [], []);
  const known = new Set(found.map((f) => f.sessionId));
  // Running, and none of its records are on this page: it started before the loaded history.
  for (const [sessionId, running] of background) {
    if (running && !known.has(sessionId))
      found.unshift({ sessionId, origin: [sessionId], model: null, argumentsText: null });
  }

  const rows: (BackgroundChild & { endedMs?: number })[] = [];
  for (const { sessionId, origin, model: child, argumentsText } of found) {
    const running = background.get(sessionId);
    if (running === undefined) continue;
    // Work under a child that is itself at work is that child's own.
    if (origin.slice(0, -1).some((ancestor) => live.has(ancestor))) continue;
    const row = {
      sessionId,
      origin,
      agentId:
        child?.meta?.agentId ?? (argumentsText ? agentIdFromRunSubagentArgs(argumentsText) : null),
      description: argumentsText ? descriptionFromRunSubagentArgs(argumentsText) : null,
      step: child ? lastStep(child) : null,
    };
    const start = child ? roundStartMs(child) : undefined;
    const ended = child ? Date.parse(taskRunState(child.taskRecords).lastTaskEnd ?? "") : NaN;
    if (running) {
      const nestedAtWork = found.some(
        (f) =>
          f.origin.length > origin.length && f.origin.includes(sessionId) && live.has(f.sessionId),
      );
      const waits =
        child !== null && !Number.isNaN(ended) && !sessionRunning(child) && !nestedAtWork;
      rows.push({
        ...row,
        state: waits ? "queued" : "running",
        ...(start !== undefined ? { sinceMs: start + offsetMs } : {}),
        ...(waits ? { idleSinceMs: ended + offsetMs } : {}),
      });
      continue;
    }
    if (child === null || start === undefined || Number.isNaN(ended)) continue;
    rows.push({
      ...row,
      state: subagentEnd(child),
      sinceMs: start + offsetMs,
      durationMs: Math.max(0, ended - start),
      endedMs: ended + offsetMs,
    });
  }
  const oldest = Math.min(
    ...rows.map((r) => (r.endedMs === undefined ? (r.sinceMs ?? Infinity) : Infinity)),
  );
  return rows
    .filter((r) => r.endedMs === undefined || r.endedMs > oldest)
    .map(({ endedMs: _endedMs, ...row }) => row);
}
