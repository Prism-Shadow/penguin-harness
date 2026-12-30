/**
 * The Task's subagents over the conversation on display: who, what for, how long and how it stands.
 * The tree is always open, as a press on an Agent shows its conversation and would fold its own
 * subagents away.
 */
import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import {
  AgentAvatar,
  DockSubBar,
  ElapsedTime,
  Skeleton,
  StatusIcon,
  SubagentChipAvatar,
  SubagentChipDescription,
  SubagentChipName,
  SubagentTree,
  SubagentTreeItem,
  SubagentTreeMeta,
  SubagentTreeRow,
  TreeGroup,
  cn,
  type SubagentStatus,
} from "@prismshadow/penguin-kit";
import {
  S,
  WorkMark,
  humanizeDuration,
  humanizeDurationLive,
  sessionWorkLabel,
} from "@prismshadow/penguin-web/internal";
import { subagentsByParent, type TopologyNode } from "./agent-topology";
import { HIDDEN_WHEN_LOW } from "./agents-low";

/** Labels two or more children share: those are titled by their task instead. */
export function labelsShared(
  nodes: readonly TopologyNode[],
  labelFor: (node: TopologyNode) => string,
): ReadonlySet<string> {
  const seen = new Map<string, number>();
  for (const node of nodes) {
    if (node.depth === 0) continue;
    const label = labelFor(node);
    seen.set(label, (seen.get(label) ?? 0) + 1);
  }
  return new Set([...seen].filter(([, count]) => count > 1).map(([label]) => label));
}

/**
 * How a node is called. Subagents of one Agent share its name, so the task is what tells them
 * apart: then the task is the name. Otherwise the task stands beside the name.
 */
export function nodeWords(
  node: TopologyNode,
  label: string,
  shared: ReadonlySet<string>,
): { name: string; task: string | null; byTask: boolean } {
  const byTask = node.depth > 0 && node.description !== null && shared.has(label);
  return byTask
    ? { name: node.description!, task: null, byTask }
    : { name: label, task: node.description, byTask };
}

/** The room of an Agent's name while the Agents are read: about as wide as "General Agent". */
export function NameComing() {
  return <Skeleton data-slot="agent-name-coming" className="h-3 w-19 shrink-0" />;
}

/** What a node is doing, or how its run ended: waiting for the person before anything else. */
export function nodeState(node: TopologyNode, waiting: number): string {
  if (waiting > 0) return sessionWorkLabel({ kind: "approvals", count: waiting });
  if (node.running) return S.subagentPanel.nodeRunning;
  if (node.outcome === "failed") return S.subagentPanel.nodeFailed;
  return node.outcome === "stopped" ? S.subagentPanel.nodeStopped : S.subagentPanel.nodeDone;
}

/** The same as a mark, in one box whatever it says; its words are its neighbour's to say. */
export function NodeMark({ node, waiting }: { node: TopologyNode; waiting: number }) {
  if (waiting > 0) return <WorkMark kind="approvals" />;
  const ended = node.outcome === "failed" ? "error" : (node.outcome ?? "success");
  return (
    <StatusIcon
      status={node.running ? "running" : ended}
      aria-hidden="true"
      className="size-3.5 shrink-0"
    />
  );
}

/** The kit's word for the same state. */
function treeStatus(node: TopologyNode, waiting: number): SubagentStatus {
  if (waiting > 0) return "waiting";
  if (node.running) return "running";
  if (node.outcome === "failed") return "error";
  return node.outcome === "stopped" ? "stopped" : "done";
}

/** The app's notation ('1m5s', '58.5s'), as the subagent rows and the Trace write it. */
function Elapsed({ node }: { node: TopologyNode }) {
  if (node.running) {
    if (node.startedMs === undefined) return null;
    return <ElapsedTime startTime={node.startedMs} format={humanizeDurationLive} />;
  }
  if (node.elapsedMs === undefined) return null;
  return <ElapsedTime startTime={0} endTime={node.elapsedMs} format={humanizeDuration} />;
}

export function AgentTopologyView({
  nodes,
  selectedId,
  labelFor,
  nameComing,
  avatarFor,
  waitingOf,
  onSelect,
  sign,
  pager,
  notice,
}: {
  nodes: TopologyNode[];
  /** Session id of the row on display (null, or a child of an older Task, marks none). */
  selectedId: string | null;
  /** A node's name (the panel resolves it; the tree only draws it). */
  labelFor: (node: TopologyNode) => string;
  /** The name is still being read, and the label only an id. */
  nameComing?: ((node: TopologyNode) => boolean) | undefined;
  /** A node's Agent's own picture, when it has one (resolved by the panel, like the name). */
  avatarFor: (node: TopologyNode) => string | undefined;
  /** How many of a node's calls wait for the person. */
  waitingOf?: (node: TopologyNode) => number;
  onSelect: (node: TopologyNode) => void;
  /** The way to a waiting subagent, in the bar: what it takes, the caption gives. */
  sign?: ReactNode;
  /** The turn pager, at the bar's end. */
  pager?: ReactNode;
  /** A line between the bar and the tree: the older turns that failed to load. */
  notice?: ReactNode;
}) {
  const children = useMemo(() => subagentsByParent(nodes), [nodes]);
  const shared = labelsShared(nodes, labelFor);
  const root = nodes.find((node) => node.depth === 0);
  const hasTree = root !== undefined && nodes.length > 1;

  // The one on display can be chosen elsewhere (its row in the conversation, a waiting mark) and
  // stand below the rows on screen: it is brought into them once, as soon as the panel has a size.
  const frameRef = useRef<HTMLDivElement>(null);
  const listed = nodes.some((node) => node.sessionId === selectedId);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || !hasTree || !listed) return;
    const observer = new ResizeObserver(() => {
      const row = frame.querySelector('[role="treeitem"][data-selected] > div');
      if (!row || frame.clientHeight === 0) return;
      const box = frame.getBoundingClientRect();
      const at = row.getBoundingClientRect();
      // Half a row of the next one shows that the list goes on.
      const above = at.top - at.height / 2 - box.top;
      const below = at.bottom + at.height / 2 - box.bottom;
      if (above < 0) frame.scrollTop += above;
      else if (below > 0) frame.scrollTop += below;
      observer.disconnect();
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, [selectedId, listed, hasTree]);

  const item = (node: TopologyNode) => {
    const label = labelFor(node);
    const waiting = waitingOf?.(node) ?? 0;
    const state = nodeState(node, waiting);
    const { name, task, byTask } = nodeWords(node, label, shared);
    const coming = !byTask && nameComing?.(node) === true;
    const below = children.get(node.sessionId) ?? [];
    return (
      <SubagentTreeItem
        key={node.sessionId}
        value={node.sessionId}
        status={treeStatus(node, waiting)}
        // Its own name only, without those of the subagents under it.
        aria-label={[coming ? task : name, byTask && label, state, node.depth > 0 && node.sessionId]
          .filter(Boolean)
          .join(" · ")}
      >
        <SubagentTreeRow>
          <SubagentChipAvatar>
            <AgentAvatar id={node.agentId ?? node.sessionId} size="sm" src={avatarFor(node)} />
          </SubagentChipAvatar>
          {coming ? <NameComing /> : <SubagentChipName>{name}</SubagentChipName>}
          {task !== null && <SubagentChipDescription>{task}</SubagentChipDescription>}
          <SubagentTreeMeta>
            <Elapsed node={node} />
          </SubagentTreeMeta>
        </SubagentTreeRow>
        {below.length > 0 && <TreeGroup>{below.map(item)}</TreeGroup>}
      </SubagentTreeItem>
    );
  };

  return (
    <div>
      {/* The panel's own bar, as every dock panel has one: on the dock's gutter, its rule on the
          line of the Files and Trace bars. Its last icon button pulls out by its inset. */}
      <DockSubBar size="sm" className={cn("justify-between gap-2", HIDDEN_WHEN_LOW)}>
        <p className="min-w-0 truncate text-xs font-medium text-muted-foreground">
          {S.subagentPanel.topologyLabel}
        </p>
        {(sign || pager) && (
          <div className="-me-1.5 flex shrink-0 items-center gap-1">
            {sign}
            {pager}
          </div>
        )}
      </DockSubBar>
      {(notice || hasTree) && (
        <div className={cn("border-b", !notice && HIDDEN_WHEN_LOW)}>
          {notice && <div className="px-(--dock-gutter) pt-2">{notice}</div>}
          {hasTree && (
            <div
              ref={frameRef}
              className={cn("max-h-48 overflow-y-auto overscroll-contain p-1.5", HIDDEN_WHEN_LOW)}
            >
              <SubagentTree
                foldable={false}
                aria-label={S.subagentPanel.topologyLabel}
                value={selectedId}
                onValueChange={(id) => {
                  const node = nodes.find((candidate) => candidate.sessionId === id);
                  if (node) onSelect(node);
                }}
              >
                {item(root)}
              </SubagentTree>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
