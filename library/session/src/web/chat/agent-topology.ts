/**
 * The subagents of one Task as nodes: by default of the latest Task that has any, or of the one
 * that holds a given child (extractTopologyForChild). Children that still run are kept, whichever
 * Task started them. A child can be named more than once; it is one node.
 */
import { sessionRunning } from "@prismshadow/penguin-web/internal";
import type { ChatItem, StreamModel } from "@prismshadow/penguin-web/internal";
import { parseBackgroundTaskDoneMessage } from "./agent-handoff";

/** An end of a run that is not a finished answer. */
export type RunOutcome = "failed" | "stopped";

export interface TopologyNode {
  sessionId: string;
  /** By the child's own records, else by the call that started it; null for the root and when unknown. */
  agentId: string | null;
  /** What it was started to do, in the model's words; null where the call doesn't say. */
  description: string | null;
  /** The level that call asked for; null when it has its parent's. */
  spawnThinkingLevel: string | null;
  /** Its last Task is open; of the root, this Task. */
  running: boolean;
  /** How its last run ended, where it did not simply finish; read only while nothing runs. */
  outcome?: RunOutcome | undefined;
  /** 0 = the main session; +1 per spawn hop. */
  depth: number;
  /** The way to it from the root, with its own id last; empty for the root. */
  origin: string[];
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
  // Asked of every item in every render: only a text with the tag is worth parsing.
  if (!item.text.includes("[background_task_done]")) return true;
  return parseBackgroundTaskDoneMessage(item.text) === null;
}

/** Where the latest Task begins; 0 when it began before what is loaded. */
export function latestTaskStart(items: readonly ChatItem[]): number {
  return Math.max(0, items.findLastIndex(isScopeStart));
}

/**
 * Task starts as the stream model counts them, notices of background tasks included: the header's
 * cost is folded at each of them (header-stats.ts).
 */
export function modelTaskStartCount(items: readonly ChatItem[]): number {
  return items.filter((item) => item.kind === "user_text" || item.kind === "user_image").length;
}

/**
 * Task starts of the person's: when this grows, the panel shows the new Task (panel-task-scope.ts).
 */
export function taskStartCount(items: readonly ChatItem[]): number {
  return items.filter(isScopeStart).length;
}

/** One argument of the call that started a child; null while it streams, or when it isn't there. */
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

/** An item that a subagent hangs on: the call that started it, or one with no such call. */
const holdsSubagent = (item: ChatItem): boolean =>
  (item.kind === "tool_call" && item.subagent !== undefined) || item.kind === "subagent";

/** The Task around the item at `at`: from the start before it to the next one after it. */
function taskAround(items: readonly ChatItem[], at: number): [start: number, end: number] {
  const start = items.findLastIndex((item, i) => i <= at && isScopeStart(item));
  const next = items.findIndex((item, i) => i > at && isScopeStart(item));
  return [Math.max(0, start), next === -1 ? items.length : next];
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
  const at = items.findLastIndex(holdsSubagent);
  const [start, end] = at === -1 ? [latestTaskStart(items), items.length] : taskAround(items, at);
  return extractFromSlice(
    items.slice(start, end),
    rootSessionId,
    // An older Task has ended.
    end === items.length && taskRunning,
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
  const [start, end] = taskAround(items, at);
  return extractFromSlice(
    items.slice(start, end),
    rootSessionId,
    end === items.length && taskRunning,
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

/** The nodes of one Task's items. */
function extractFromSlice(
  slice: readonly ChatItem[],
  rootSessionId: string,
  rootRunning: boolean,
  listed: ReadonlyMap<string, boolean> | undefined,
  runningChildren: readonly ChatItem[],
): TopologyNode[] {
  const nodes: TopologyNode[] = [
    {
      sessionId: rootSessionId,
      agentId: null,
      description: null,
      spawnThinkingLevel: null,
      running: rootRunning,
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
    // By the messages, so a reload says the same; by this page's clock where they have no time.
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
      running: childRunning(sessionId, child, listed),
      outcome: runOutcome(child.items),
      depth: origin.length,
      origin,
      parentId,
      ...(startedMs !== undefined ? { startedMs } : {}),
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
    });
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
export function latestTaskHasSubagent({ items }: StreamModel): boolean {
  return items.slice(latestTaskStart(items)).some(holdsSubagent);
}

/** The subagent's own model at the end of `origin`; null when it isn't loaded. */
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

/** The end of the id, which is what tells two apart. */
export function shortSessionId(sessionId: string): string {
  return sessionId.length > 8 ? sessionId.slice(-8) : sessionId;
}
