/**
 * The subagents of one Task as nodes: by default of the latest Task that has any, or of the one
 * that holds a given child (extractTopologyForChild). Children that still run are kept, whichever
 * Task started them. A child can be named more than once; it is one node.
 */
import { sessionRunning } from "@prismshadow/penguin-web/internal";
import type { ChatItem, StreamModel } from "@prismshadow/penguin-web/internal";
import { parseBackgroundTaskDoneMessage } from "./agent-handoff";

/** Marker tag of a harness completion notice; the cheap prefilter before the marker parse. */
const BACKGROUND_DONE_TAG = "background_task_done";

/** An end of a run that is not a finished answer. */
export type RunOutcome = "failed" | "stopped";

export interface TopologyNode {
  sessionId: string;
  /** Agent running this node: the child's session_meta capture first, else the run_subagent `agent_id` argument; null when unknown (root: filled by the view from the Session DTO). */
  agentId: string | null;
  /** The spawning call's model-written `description` — what this child was asked to do; null for the root, a standalone item, or when the model omitted it. */
  description: string | null;
  /** The spawning call's explicit `thinking_level` argument; null = inherited from the parent session (and for the root/standalone items). The panel composer's display fallback. */
  spawnThinkingLevel: string | null;
  /** Still running: the child's own last Task is open (childRunning); the root: the Task's own running state. */
  running: boolean;
  /** How its last run ended, where it did not simply finish; read only while nothing runs. */
  outcome?: RunOutcome | undefined;
  /** 0 = the main session; +1 per spawn hop. */
  depth: number;
  /** Origin chain used to render this node's conversation as ctx.origin (ends with this node's own session id; empty for the root). */
  origin: string[];
  /** Parent node's session id; null for the root. */
  parentId: string | null;
  /**
   * When it first appeared, by its first message rather than this page's clock, so a reload counts
   * on. Undefined for the root and where nothing is known.
   */
  startedMs?: number;
  /** From its first message to its last. Undefined for the root and where nothing is known. */
  elapsedMs?: number;
}

/**
 * Whether an item starts a new Task for the panel. A background task's notice does in the chat, but
 * here it belongs to the Task that launched the work.
 */
function isScopeStart(item: ChatItem): boolean {
  if (item.kind === "user_image") return true;
  if (item.kind !== "user_text") return false;
  // Cheap reject first: these predicates run over every item on every render, and the marker
  // parse is two full-text regex scans — only text that actually carries the tag pays for it.
  if (!item.text.includes(`[${BACKGROUND_DONE_TAG}]`)) return true;
  return parseBackgroundTaskDoneMessage(item.text) === null;
}

/** Index of the latest Task's first item (see isScopeStart); 0 when there is none (mid-stream join). */
export function latestTaskStart(items: readonly ChatItem[]): number {
  for (let i = items.length - 1; i >= 0; i--) {
    if (isScopeStart(items[i]!)) return i;
  }
  return 0;
}

/**
 * Task starts as the stream model counts them, notices of background tasks included: the header's
 * cost is folded at each of them (header-stats.ts).
 */
export function modelTaskStartCount(items: readonly ChatItem[]): number {
  let n = 0;
  for (const item of items) {
    if (item.kind === "user_text" || item.kind === "user_image") n += 1;
  }
  return n;
}

/**
 * Task starts of the person's: when this grows, the panel shows the new Task (panel-task-scope.ts).
 */
export function taskStartCount(items: readonly ChatItem[]): number {
  let n = 0;
  for (const item of items) {
    if (isScopeStart(item)) n += 1;
  }
  return n;
}

/** Lenient string-field read from run_subagent arguments (complete JSON by the time a child is bound; unparseable/absent → null). */
function runSubagentArg(argsJson: string, field: string): string | null {
  try {
    const parsed: unknown = JSON.parse(argsJson);
    if (parsed !== null && typeof parsed === "object") {
      const value = (parsed as Record<string, unknown>)[field];
      if (typeof value === "string" && value.length > 0) return value;
    }
  } catch {
    // Arguments still streaming or malformed: nothing to offer.
  }
  return null;
}

/** Lenient `agent_id` extraction from run_subagent arguments. */
export function agentIdFromRunSubagentArgs(argsJson: string): string | null {
  return runSubagentArg(argsJson, "agent_id");
}

/**
 * What a child was started to do, in the model's words. Null where the model left it out or the
 * schema has no such field.
 */
export function descriptionFromRunSubagentArgs(argsJson: string): string | null {
  return runSubagentArg(argsJson, "description");
}

/** Whether one Task slice `[start, end)` references any spawned child (a bound run_subagent card or a standalone SubagentItem). */
function sliceHasSubagent(items: readonly ChatItem[], start: number, end: number): boolean {
  for (let i = start; i < end; i++) {
    const item = items[i]!;
    if ((item.kind === "tool_call" && item.subagent !== undefined) || item.kind === "subagent") {
      return true;
    }
  }
  return false;
}

/**
 * The panel's default tree, root first, then the children in the order of the text. A child runs by
 * its own records, or by the server's list (`listed`) where this page has none. The parent's notes
 * ("running in background") are not asked: they outlive the run.
 */
export function extractTopology(
  model: StreamModel,
  rootSessionId: string,
  taskRunning: boolean,
  listed?: ReadonlyMap<string, boolean>,
): TopologyNode[] {
  const items = model.items;
  let start = latestTaskStart(items);
  let end = items.length;
  if (!sliceHasSubagent(items, start, end)) {
    for (let cursor = start; cursor > 0;) {
      let prevStart = 0;
      for (let i = cursor - 1; i >= 0; i--) {
        if (isScopeStart(items[i]!)) {
          prevStart = i;
          break;
        }
      }
      if (sliceHasSubagent(items, prevStart, cursor)) {
        start = prevStart;
        end = cursor;
        break;
      }
      if (prevStart === 0) break;
      cursor = prevStart;
    }
  }
  return extractFromSlice(
    items.slice(start, end),
    rootSessionId,
    // A pinned older Task has ended by definition (the next user message closed it): its
    // root never reads as running.
    { running: end === items.length && taskRunning },
    listed,
    items.filter((item) =>
      item.kind === "tool_call"
        ? item.subagent !== undefined &&
          item.subagentSessionId !== undefined &&
          childRunning(item.subagentSessionId, item.subagent, listed)
        : item.kind === "subagent" && childRunning(item.sessionId, item.model, listed),
    ),
  );
}

/**
 * The tree of the Task that holds the given child; null when nothing here refers to it. An older
 * Task's root has ended.
 */
export function extractTopologyForChild(
  model: StreamModel,
  rootSessionId: string,
  taskRunning: boolean,
  childSessionId: string,
  listed?: ReadonlyMap<string, boolean>,
): TopologyNode[] | null {
  const items = model.items;
  const at = items.findIndex(
    (it) =>
      (it.kind === "tool_call" && it.subagentSessionId === childSessionId) ||
      (it.kind === "subagent" && it.sessionId === childSessionId),
  );
  if (at === -1) return null;
  // From the Task start before the reference to the next one after it.
  let start = 0;
  for (let i = at; i >= 0; i--) {
    if (isScopeStart(items[i]!)) {
      start = i;
      break;
    }
  }
  let end = items.length;
  for (let i = at + 1; i < items.length; i++) {
    if (isScopeStart(items[i]!)) {
      end = i;
      break;
    }
  }
  return extractFromSlice(
    items.slice(start, end),
    rootSessionId,
    { running: end === items.length && taskRunning },
    listed,
    [],
  );
}

/** Whether a child runs: by its own records, else by the server's list. */
export function childRunning(
  sessionId: string,
  model: StreamModel | null | undefined,
  listed: ReadonlyMap<string, boolean> | undefined,
): boolean {
  if (model && model.taskRecords.length > 0) return sessionRunning(model);
  return listed?.get(sessionId) === true;
}

/**
 * How the last run in `items` ended. What the model wrote after such a record belongs to a run that
 * went on.
 */
function runOutcome(items: readonly ChatItem[]): RunOutcome | undefined {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]!;
    switch (item.kind) {
      case "abort":
        return "stopped";
      case "llm_error":
        return "failed";
      case "reconnect":
        return item.gaveUp ? "failed" : undefined;
      case "assistant_text":
      case "thinking":
      case "tool_call":
      case "user_text":
      case "user_image":
        return undefined;
    }
  }
  return undefined;
}

/** Shared walker behind both extractions: builds the node list from one Task slice of the main items. */
function extractFromSlice(
  slice: readonly ChatItem[],
  rootSessionId: string,
  root: { running: boolean },
  listed: ReadonlyMap<string, boolean> | undefined,
  runningChildren: readonly ChatItem[],
): TopologyNode[] {
  const nodes: TopologyNode[] = [
    {
      sessionId: rootSessionId,
      agentId: null,
      // The root was not spawned by anyone, so there is no spawning call to describe.
      description: null,
      spawnThinkingLevel: null,
      running: root.running,
      outcome: runOutcome(slice),
      depth: 0,
      origin: [],
      parentId: null,
    },
  ];
  const seen = new Set<string>([rootSessionId]);

  const addChild = (
    sessionId: string,
    child: StreamModel,
    parentId: string,
    parentOrigin: string[],
    argsAgentId: string | null,
    argsDescription: string | null,
    argsThinkingLevel: string | null,
  ): void => {
    if (seen.has(sessionId)) return;
    seen.add(sessionId);
    const origin = [...parentOrigin, sessionId];
    // Elapsed-time sources (see the StreamModel stamp docs): message timestamps first — they
    // survive a reload — with the live wall-clock stamps as the unparseable-timestamp fallback.
    const startedMs = child.firstTsMs ?? child.firstSeenLocalMs;
    const elapsedMs =
      child.firstTsMs !== undefined && child.lastActivityTsMs !== undefined
        ? Math.max(0, child.lastActivityTsMs - child.firstTsMs)
        : child.firstSeenLocalMs !== undefined && child.lastActivityLocalMs !== undefined
          ? Math.max(0, child.lastActivityLocalMs - child.firstSeenLocalMs)
          : undefined;
    nodes.push({
      sessionId,
      agentId: child.meta?.agentId ?? argsAgentId,
      description: argsDescription,
      spawnThinkingLevel: argsThinkingLevel,
      // Running while the child's own last Task is open (see extractTopology), whatever the
      // parent's notes about it last said.
      running: childRunning(sessionId, child, listed),
      outcome: runOutcome(child.items),
      depth: origin.length,
      origin,
      parentId,
      ...(startedMs !== undefined ? { startedMs } : {}),
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
    });
    // Deeper spawns live in the child model's own items (a child conversation is never Task-sliced — all of it belongs to this spawn).
    walk(child.items, sessionId, origin);
  };

  const walk = (items: readonly ChatItem[], parentId: string, parentOrigin: string[]): void => {
    for (const item of items) {
      if (item.kind === "tool_call" && item.subagent && item.subagentSessionId) {
        addChild(
          item.subagentSessionId,
          item.subagent,
          parentId,
          parentOrigin,
          agentIdFromRunSubagentArgs(item.argumentsText),
          descriptionFromRunSubagentArgs(item.argumentsText),
          runSubagentArg(item.argumentsText, "thinking_level"),
        );
      } else if (item.kind === "subagent") {
        // A standalone child has no spawning card in this stream, so no argument is available.
        addChild(item.sessionId, item.model, parentId, parentOrigin, null, null, null);
      }
    }
  };

  walk(slice, rootSessionId, []);
  // A child in the background can outlive its Task: it stays reachable while another Task is shown.
  walk(runningChildren, rootSessionId, []);
  return nodes;
}

/**
 * Whether the latest Task started any subagent: the page opens the panel by itself only for one
 * that runs in the current turn.
 */
export function latestTaskHasSubagent(model: StreamModel): boolean {
  const items = model.items;
  for (let i = latestTaskStart(items); i < items.length; i++) {
    const item = items[i]!;
    if ((item.kind === "tool_call" && item.subagent !== undefined) || item.kind === "subagent") {
      return true;
    }
  }
  return false;
}

/** Walk the nested-model chain (`origin` ends with the target's own session id); null when a hop is missing or the chain is empty. */
export function modelAtOrigin(model: StreamModel, origin: readonly string[]): StreamModel | null {
  if (origin.length === 0) return null;
  let cur: StreamModel = model;
  for (const hop of origin) {
    const next = cur.subagents.get(hop);
    if (!next) return null;
    cur = next;
  }
  return cur;
}

/**
 * Each Agent's own subagents, by its session id. One whose parent isn't here stands under the root.
 */
export function subagentsByParent(
  nodes: readonly TopologyNode[],
): ReadonlyMap<string, readonly TopologyNode[]> {
  const known = new Set(nodes.map((node) => node.sessionId));
  const root = nodes.find((node) => node.depth === 0);
  const children = new Map<string, TopologyNode[]>();
  for (const node of nodes) {
    if (node === root) continue;
    const parent =
      node.parentId !== null && known.has(node.parentId) ? node.parentId : root?.sessionId;
    if (parent === undefined) continue;
    const list = children.get(parent);
    if (list) list.push(node);
    else children.set(parent, [node]);
  }
  return children;
}

/** An Agent's name, else its id, else the child's title; null when nothing is known. */
export function resolveAgentLabel(
  node: { sessionId: string; agentId: string | null },
  agents: readonly { agentId: string; name?: string }[],
  sessions: readonly { sessionId: string; agentId: string; title?: string }[],
): string | null {
  const row = sessions.find((s) => s.sessionId === node.sessionId);
  const agentId = node.agentId ?? row?.agentId ?? null;
  if (agentId !== null) {
    const agent = agents.find((a) => a.agentId === agentId);
    return agent ? (agent.name?.length ? agent.name : agent.agentId) : agentId;
  }
  return row?.title ?? null;
}

/** Short session-id suffix for chips and node subtitles (ids end in a hex run — the tail is the distinctive part). */
export function shortSessionId(sessionId: string): string {
  return sessionId.length > 8 ? sessionId.slice(-8) : sessionId;
}
