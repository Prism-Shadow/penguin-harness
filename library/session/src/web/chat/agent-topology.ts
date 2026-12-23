/**
 * Subagent topology of one Task: pure extraction + layout, no React/DOM (unit-tested in
 * test/agent-topology.test.ts; rendering lives in agent-topology-view.tsx — same split as the
 * usage charts' chart-geom.ts / chart-svg.tsx).
 *
 * Extraction walks a single Task's slice of the main model — by default the most recent
 * Task that REFERENCES A SUBAGENT (task boundaries from the "starts a new Task" predicate
 * the reducer uses — user_text / user_image; user_steering never starts one — so a plain
 * user message never wipes the panel), or, for a chip clicked on an older turn, the
 * HISTORICAL Task slice containing that chip's child (extractTopologyForChild). The default
 * view also keeps children the runtime reports running, even when an earlier Task spawned
 * them. It collects children from bound run_subagent tool cards and standalone SubagentItems, then
 * recurses into each child model's own items for deeper spawns. Nodes are deduped by session id
 * (an input_subagent repoll can reference the same child twice). Each child node carries its elapsed-time sources
 * (from the nested model's activity stamps — wall clock of the whole spawn, never a sum of its
 * items).
 *
 * Layout is a simple layered tree: depth = column (left to right), leaves get successive rows
 * and a parent centers on its children; edges are orthogonal elbows between node midlines.
 * Node boxes are fixed-size (labels truncate inside them), which keeps the layout free of any
 * text measurement; graphs are small (≲15 nodes) and the view scrolls horizontally on overflow.
 */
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
  /** Still running — the spawning card's output hasn't completed (root: the Task's own running state; a standalone item has no card, so it reads as done). */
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
   * Tick baseline while the node runs: when the child first appeared, preferring its first
   * message timestamp (survives a reload — a mid-run refresh keeps counting from the real spawn
   * moment) over the live wall-clock stamp (only meaningful while this client watched live).
   * Undefined for the root (it carries no stamps) and when nothing is known — the view then
   * omits the duration.
   */
  startedMs?: number;
  /**
   * Settled span for a finished node: first→last activity of the child's subtree, derived from
   * message timestamps so a history reload reproduces the same value (the local stamp pair is
   * only a fallback for unparseable timestamps — after a replay it would collapse to ~0).
   * Undefined for the root/unknown — omitted by the view.
   */
  elapsedMs?: number;
}

/**
 * Whether an item opens a new PANEL scope. The reducer's "starts a new Task" predicate
 * (user_text/user_image), minus one exception: an idle-launched `[background_task_done]`
 * notice does start a chat Task (its auto-run answers it), but for the topology it belongs
 * to the Task that launched the background work — slicing there would split a background
 * subagent's spawn from its completion and reset the panel the moment the report lands. A
 * STEERED notice never gets here as user_text at all: the reducer gives it its own
 * `background_notice` kind, which starts nothing anywhere.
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
 * Task starts as the STREAM MODEL counts them — every user_text/user_image, idle-launched
 * notices included, so the number stays 1:1 with the reducer's own `startTask` calls (a
 * steered notice is a `background_notice` item, which the reducer never startTasks — so it
 * is rightly not counted here either). The header's cost tracker keys its Task-boundary fold
 * on exactly that (see header-stats.ts): a notice-triggered task zeroes the model's per-Task
 * usage buckets, so a count that skipped it would drop the finished Task's live cost without
 * ever folding it into the settled base.
 */
export function modelTaskStartCount(items: readonly ChatItem[]): number {
  let n = 0;
  for (const item of items) {
    if (item.kind === "user_text" || item.kind === "user_image") n += 1;
  }
  return n;
}

/**
 * Count of Task-starting user items (the reducer's startTask predicate: user_text/user_image —
 * steering messages and internal injections such as compaction summaries never become such items,
 * so they never count). The subagents panel's task-boundary signal: an INCREASE means the user
 * started a new Task in this session (see advancePanelTaskScope in panel-task-scope.ts).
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
 * The model-written `description` argument of run_subagent — one sentence saying what this
 * child was spawned to do. It is the only human-readable statement of a subagent's purpose
 * (the agent name says who, not what), so the graph renders it as each node's second line and
 * repeats it untruncated in the node tooltip. Optional: a model may omit it, and
 * `call_description: false` removes the property from the schema entirely — both read as null.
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
 * Extract the panel's default spawn tree: the most recent Task that actually references a
 * subagent — a plain user message must not wipe the graph, so when the latest Task has no
 * spawns the walk pins the newest one that does (the latest Task takes over the moment it
 * spawns its own child; with no subagent-bearing Task at all, the latest Task's empty graph
 * stands). Root first, then children in DFS preorder (document order). `liveStates` is the
 * server's structural child liveness (task_state.subagents, session id → running): when it
 * knows a child, it overrides the text heuristics below — dead/unloaded runtimes and old
 * servers simply leave the map empty and the heuristics stand.
 */
export function extractTopology(
  model: StreamModel,
  rootSessionId: string,
  taskRunning: boolean,
  liveStates?: ReadonlyMap<string, boolean>,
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
    liveStates,
    items.filter((item) => {
      const sessionId =
        item.kind === "tool_call"
          ? item.subagentSessionId
          : item.kind === "subagent"
            ? item.sessionId
            : undefined;
      return sessionId !== undefined && liveStates?.get(sessionId) === true;
    }),
    items,
  );
}

/**
 * Historical variant: extract the spawn tree of the Task slice CONTAINING the given direct
 * child — the slice around the main-stream item that references it (a bound run_subagent card
 * or a standalone SubagentItem), bounded by the nearest user_text/user_image on either side.
 * Null when no main-stream item references the child (e.g. a resync swapped in a fresh model) —
 * the caller then falls back to the latest Task. The root's running state stays live only while
 * the slice is still the open-ended latest Task; an older Task has ended by definition (the
 * next user message closed it).
 */
export function extractTopologyForChild(
  model: StreamModel,
  rootSessionId: string,
  taskRunning: boolean,
  childSessionId: string,
  liveStates?: ReadonlyMap<string, boolean>,
): TopologyNode[] | null {
  const items = model.items;
  const at = items.findIndex(
    (it) =>
      (it.kind === "tool_call" && it.subagentSessionId === childSessionId) ||
      (it.kind === "subagent" && it.sessionId === childSessionId),
  );
  if (at === -1) return null;
  // Slice bounds: the nearest Task-starting user item at or before the reference (falling back
  // to 0 on a mid-stream join with no user item), and the next one after it (end of stream for
  // the latest Task). Same "starts a new Task" predicate as latestTaskStart.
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
    liveStates,
    [],
    items,
  );
}

/** Handle note on a run_subagent card: binds the card to the Session address core recorded. */
const SUBAGENT_HANDLE_RE =
  /\[(?:subagent (?:running(?: in background)?|idle)|moved to the background by the user) with subagent_id ([\w-]+)/g;

/** Harness status notes on run_subagent, input_subagent, and historical kill_subagent tool outputs. */
const SUBAGENT_NOTE_RE =
  /\[(?:(?:subagent (?:running(?: in background)?|still running)|moved to the background by the user) with subagent_id ([\w-]+)|subagent idle with subagent_id ([\w-]+)|subagent ([\w-]+) (?:aborted and removed|was idle; session removed))/g;

function lastSubagentHandle(output: string): string | null {
  let handle: string | null = null;
  for (const m of output.matchAll(SUBAGENT_HANDLE_RE)) {
    handle = m[1]!.replace(/^subagent-/, "");
  }
  return handle;
}

function recordSubagentState(
  states: Map<string, "running" | "done">,
  rawId: string,
  state: "running" | "done",
): void {
  const key = rawId.replace(/^subagent-/, "");
  states.delete(key);
  states.set(key, state);
}

/**
 * Terminal knowledge about background subagents across the loaded stream, from the notes the
 * harness itself writes: the `[background_task_done]` notice (kind subagent), an
 * input_subagent poll reporting the session idle, and legacy kill_subagent removal notes
 * (historical traces) all mean "no longer running"; a later `still running` poll (or a
 * follow-up round) flips it back. Scanned across the full item list rather than a single Task
 * slice so a completion or follow-up that lands after a subsequent user message still settles
 * or revives a child spawned in an earlier Task. Only the trailing harness note of each
 * subagent tool card is read so quoted markers inside assistant text are ignored.
 */
function backgroundSubagentStates(items: readonly ChatItem[]): Map<string, "running" | "done"> {
  const states = new Map<string, "running" | "done">();
  for (const item of items) {
    // Both notice deliveries settle a handle: the steered form is its own item kind, the
    // idle-launched form arrives as ordinary user_text carrying the same block.
    if (item.kind === "user_text" || item.kind === "background_notice") {
      const done = parseBackgroundTaskDoneMessage(item.text);
      if (done !== null && done.done.kind === "subagent") {
        recordSubagentState(states, done.done.id, "done");
      }
      continue;
    }
    if (
      item.kind !== "tool_call" ||
      (item.name !== "run_subagent" &&
        item.name !== "input_subagent" &&
        item.name !== "kill_subagent") ||
      item.output.length === 0
    ) {
      continue;
    }
    let lastNote: RegExpExecArray | null = null;
    for (const m of item.output.matchAll(SUBAGENT_NOTE_RE)) lastNote = m;
    if (lastNote !== null) {
      if (lastNote[1] !== undefined) recordSubagentState(states, lastNote[1], "running");
      else recordSubagentState(states, (lastNote[2] ?? lastNote[3])!, "done");
    }
  }
  return states;
}

/** What one conversation scope says about its children: the harness notes and the spawned Session ids. */
interface SubagentScope {
  states: ReadonlyMap<string, "running" | "done">;
  childIds: readonly string[];
}

function subagentScope(items: readonly ChatItem[]): SubagentScope {
  const childIds: string[] = [];
  for (const item of items) {
    if (item.kind === "tool_call" && item.subagentSessionId !== undefined) {
      childIds.push(item.subagentSessionId);
    }
  }
  return { states: backgroundSubagentStates(items), childIds };
}

/**
 * Whether a spawned child is running, by the latest harness note that names it: its handle,
 * its full Session id, or a suffix of at least eight characters that no sibling shares (and
 * that is no shorter than its handle, so a collision-lengthened handle is not settled by a
 * sibling's eight-character one).
 */
function isSubagentRunning(
  output: string,
  outputComplete: boolean,
  sessionId: string,
  scope: SubagentScope,
): boolean {
  if (!outputComplete) return true;
  const handle = lastSubagentHandle(output);
  let latest: "running" | "done" | undefined;
  for (const [key, state] of scope.states) {
    const suffixMatchesThis =
      key.length >= 8 &&
      sessionId.endsWith(key) &&
      (handle === null || key.length >= handle.length) &&
      !scope.childIds.some((other) => other !== sessionId && other.endsWith(key));
    if ((handle !== null && key === handle) || key === sessionId || suffixMatchesThis) {
      latest = state;
    }
  }
  return latest === "running";
}

/**
 * How the last run in `items` ended. The records that end one early each leave an item behind
 * what the run had written; anything the model wrote after it belongs to a run that went on.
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
  liveStates: ReadonlyMap<string, boolean> | undefined,
  runningChildren: readonly ChatItem[],
  allItems: readonly ChatItem[],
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
    running: boolean,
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
      // Server liveness wins over the text heuristics whenever it knows this child: an
      // input_subagent revival or a panel-started round flips it running again the moment
      // the child's state pings (issue #274's frozen checkmark and stopped timer).
      running: liveStates?.get(sessionId) ?? running,
      outcome: runOutcome(child.items),
      depth: origin.length,
      origin,
      parentId,
      ...(startedMs !== undefined ? { startedMs } : {}),
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
    });
    // Deeper spawns live in the child model's own items (a child conversation is never Task-sliced — all of it belongs to this spawn).
    walk(child.items, sessionId, origin, subagentScope(child.items));
  };

  const rootScope = subagentScope(allItems);
  const walk = (
    items: readonly ChatItem[],
    parentId: string,
    parentOrigin: string[],
    scope: SubagentScope,
  ): void => {
    for (const item of items) {
      if (item.kind === "tool_call" && item.subagent && item.subagentSessionId) {
        // A background launch's card completes immediately, so its running state comes from
        // the harness's own notes about the handle instead of the card's output stream.
        addChild(
          item.subagentSessionId,
          item.subagent,
          isSubagentRunning(item.output, item.outputComplete, item.subagentSessionId, scope),
          parentId,
          parentOrigin,
          agentIdFromRunSubagentArgs(item.argumentsText),
          descriptionFromRunSubagentArgs(item.argumentsText),
          runSubagentArg(item.argumentsText, "thinking_level"),
        );
      } else if (item.kind === "subagent") {
        // A standalone child has no spawning card in this stream, so no argument is available.
        addChild(item.sessionId, item.model, false, parentId, parentOrigin, null, null, null);
      }
    }
  };

  walk(slice, rootSessionId, [], rootScope);
  // A background child can outlive the Task that launched it. Keep its original card
  // and nested conversation reachable while another Task owns the default graph. The
  // historical extractor passes no extras, so an explicit chip selection stays scoped.
  walk(runningChildren, rootSessionId, [], rootScope);
  return nodes;
}

/**
 * Whether the LATEST Task's slice references any spawned child (a bound run_subagent card or a
 * standalone SubagentItem). The chat page's auto-open trigger: combined with the running task
 * state, it fires only for a LIVE spawn in the current turn — children from earlier Tasks (or a
 * finished conversation opened from history) never pop the panel open.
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

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

/** Fixed node box (avatar + truncated name + elapsed time + status glyph) — no text measurement, so the layout stays pure. */
// Node box: two stacked lines — the Agent name (with elapsed + status) over the spawning
// call's description. Sized uniformly rather than per-node: variable heights would have to be
// threaded through row placement and edge geometry below, for the sake of a few nodes that
// carry no description (the root never does) and simply center their single line instead.
// Every length here is a CSS pixel at the default 16px root: the view sets them in rem, so the
// box keeps fitting its two lines at every text size.
// Wide enough for a task title such as 'Evaluate CASE-004-citations on v15' whole in two lines beside
// its avatar, status and time: siblings of one Agent are titled by their task
// (agent-topology-view.tsx).
export const NODE_W = 264;
export const NODE_H = 46;
export const GAP_X = 32;
export const GAP_Y = 10;
export const PAD = 6;

export interface PlacedNode {
  node: TopologyNode;
  /** Top-left corner of the node box (layout units within the canvas: CSS pixels at a 16px root). */
  x: number;
  y: number;
}

export interface PlacedEdge {
  fromId: string;
  toId: string;
  /** SVG path between the two node midlines: straight when aligned, orthogonal elbow otherwise. */
  path: string;
}

export interface TopologyLayout {
  width: number;
  height: number;
  nodes: PlacedNode[];
  edges: PlacedEdge[];
}

/** Layered tree layout over extractTopology's output (root included; child order = extraction order). */
export function layoutTopology(nodes: readonly TopologyNode[]): TopologyLayout {
  const childrenOf = new Map<string, TopologyNode[]>();
  for (const n of nodes) {
    if (n.parentId === null) continue;
    const list = childrenOf.get(n.parentId);
    if (list) list.push(n);
    else childrenOf.set(n.parentId, [n]);
  }

  // Leaves take successive rows; a parent centers on its first and last child (rows can be fractional).
  const rowOf = new Map<string, number>();
  let nextLeafRow = 0;
  const assignRow = (node: TopologyNode): number => {
    const kids = childrenOf.get(node.sessionId) ?? [];
    let row: number;
    if (kids.length === 0) {
      row = nextLeafRow++;
    } else {
      const rows = kids.map(assignRow);
      row = (rows[0]! + rows[rows.length - 1]!) / 2;
    }
    rowOf.set(node.sessionId, row);
    return row;
  };
  for (const n of nodes) if (n.parentId === null) assignRow(n);

  const placed: PlacedNode[] = nodes.map((node) => ({
    node,
    x: PAD + node.depth * (NODE_W + GAP_X),
    y: PAD + (rowOf.get(node.sessionId) ?? 0) * (NODE_H + GAP_Y),
  }));
  const byId = new Map(placed.map((p) => [p.node.sessionId, p]));

  const edges: PlacedEdge[] = [];
  for (const p of placed) {
    if (p.node.parentId === null) continue;
    const from = byId.get(p.node.parentId);
    if (!from) continue;
    const x1 = from.x + NODE_W;
    const y1 = from.y + NODE_H / 2;
    const x2 = p.x;
    const y2 = p.y + NODE_H / 2;
    const midX = x1 + GAP_X / 2;
    edges.push({
      fromId: from.node.sessionId,
      toId: p.node.sessionId,
      path: y1 === y2 ? `M ${x1} ${y1} H ${x2}` : `M ${x1} ${y1} H ${midX} V ${y2} H ${x2}`,
    });
  }

  const maxDepth = nodes.reduce((acc, n) => Math.max(acc, n.depth), 0);
  const rows = Math.max(1, nextLeafRow);
  return {
    width: PAD * 2 + (maxDepth + 1) * NODE_W + maxDepth * GAP_X,
    height: PAD * 2 + rows * NODE_H + (rows - 1) * GAP_Y,
    nodes: placed,
    edges,
  };
}

// ---------------------------------------------------------------------------
// Display-name resolution
// ---------------------------------------------------------------------------

/**
 * Resolve a node's display label from the loaded lists: agent id (session_meta capture /
 * run_subagent argument, else the session list row's agentId) → the project agents list's
 * display name (name, with an EMPTY name treated as missing, falling back to the agent id
 * itself) → the child session's title.
 * Null when nothing is known — the caller falls back to a generic label plus the short session id.
 */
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
