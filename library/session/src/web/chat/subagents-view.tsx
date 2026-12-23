/**
 * Subagents panel content: one Task's call graph on top (root = the main session, one node per
 * spawned child; clicking a node switches the conversation below) and the selected child's
 * live conversation underneath, rendered with the SAME machinery as the main chat
 * (MessageStream over the child StreamModel with ctx.origin set to the child's chain) — so
 * streaming, nested tool cards, chips for deeper spawns, and pending approvals all keep
 * working inside the panel.
 *
 * The durable parent index supplies turn boundaries and child identities across all history.
 * A loaded conversation contributes live content, liveness and its nested call graph.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { useNavigate } from "react-router";
import type {
  ApprovalMode,
  SessionSandbox,
  ModelInfo,
  SessionInfo,
  SessionPatchRequest,
  SubagentRuntimeInfo,
} from "@prismshadow/penguin-server/api";
import type { TaskInputPart } from "@prismshadow/penguin-library-plugin/types";
import {
  AgentAvatar,
  Button,
  CopyButton,
  DockSubBar,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { BotIcon, ChevronsRightIcon, SquareArrowOutUpRightIcon } from "lucide-react";
import {
  ApiError,
  S,
  abortSubagent,
  machineForSession,
  messageSubagent,
  noteSessionSeen,
  patchSession,
  randomHex,
  rememberSessionMachine,
  shownPermission,
  toastApiError,
  useAgentAvatarSrc,
  useProject,
  useSessions,
  WorkMark,
  sessionWorkLabel,
} from "@prismshadow/penguin-web/internal";
import type {
  ComposerReference,
  NestedSessionMeta,
  PermissionPick,
  StreamModel,
} from "@prismshadow/penguin-web/internal";

import { toastAttention } from "@prismshadow/penguin-ui";

import { ChatInput, type ComposerControl } from "./chat-input";
import { answerLost } from "./sent-draft";

import {
  extractTopology,
  extractTopologyForChild,
  modelAtOrigin,
  resolveAgentLabel,
  shortSessionId,
  type TopologyNode,
} from "./agent-topology";

import { useChildSessions, useChildTranscript } from "./use-child-sessions";
import { AgentTopologyView } from "./agent-topology-view";
import { MessageStream, type StreamRenderContext } from "./message-stream";
import { RunningSubagentsProvider } from "./running-subagents";
import { ownSend } from "./own-send";
import { useListedAwayCover } from "./machine-cover";
import { useAgentSkills } from "./use-agent-skills";
import { AgentsLowBar, WaitingSign } from "./agents-low-bar";
import {
  useAskedQuestion,
  useShownSubagent,
  type SubagentSelection as Selection,
} from "./use-shown-subagent";
import { useLastingSubagents } from "./use-lasting-subagents";
import { HIDDEN_WHEN_LOW, ROOM_WHEN_LOW } from "./agents-low";
import { waitingCalls, waitingSubagents, waitingWithin } from "../lib/waiting-subagents";

export function SubagentsView({
  session,
  model,
  version,
  taskRunning,
  ctx,
  focusRequest,
  taskScope,
  subagents,
  connection = 0,
  models,
  approvalMode,
  approvalModes,
  onChangePermission,
  modeSaving,
  parentThinkingLevel,
  onScreen,
}: {
  session: SessionInfo;
  model: StreamModel;
  /** View-model version (repaint signal): keys the topology recompute and drives MessageStream's auto-follow. */
  version: number;
  taskRunning: boolean;
  /** Main-session render context (origin []): the child conversation derives its own from it. */
  ctx: StreamRenderContext;
  focusRequest: Selection | null;
  /** Displayed Task scope (the chat page's subagentTaskScope): null = latest; an anchor pins the historical Task containing that child. */
  taskScope: { anchorSessionId: string } | null;
  /** Live subagent children from the server's task_state: the only source of a child's running mark (empty when no runtime of the Session is loaded, e.g. after a restart). */
  subagents: SubagentRuntimeInfo[];
  connection?: number;
  /** Project model list (the child composer's locked-model badge and context-window lookup). */
  models: ModelInfo[];
  /** The PARENT session's approval mode — child approvals are judged by it (the same value the main composer edits). */
  approvalMode: ApprovalMode;
  /** The approval modes the picker may offer for the PARENT session (the main composer's list). */
  approvalModes: readonly ApprovalMode[];
  /** Edits the PARENT session's approval mode and sandbox policy — a child runs under its root's. */
  onChangePermission: (pick: PermissionPick) => void | Promise<unknown>;
  modeSaving: boolean;
  /** The parent session's effective thinking level ("" = unknown): the child composer's display fallback — a child inherits it at spawn unless the spawning call pinned its own. */
  parentThinkingLevel: string;
  /** The panel is on screen: its dock is open and its tab in front. */
  onScreen: boolean;
}) {
  const { agents, setCurrentAgentId } = useProject();
  const avatarSrc = useAgentAvatarSrc();
  const { sessions } = useSessions();
  const navigate = useNavigate();
  // The selected child's composer, for the stream above it: "Add to conversation" in the
  // child's selection menu stages the excerpt there, in the conversation it was selected in.
  const childComposerRef = useRef<ComposerControl | null>(null);
  const childStreamRef = useRef<HTMLDivElement | null>(null);
  const addChildExcerpt = useCallback((reference: ComposerReference) => {
    childComposerRef.current?.addReference(reference);
  }, []);

  const [anchor, setAnchor] = useState<string | null>(taskScope?.anchorSessionId ?? null);
  // Children whose calls wait for the person, and which child is on display (a chip's click, a
  // press on a waiting child's mark, a node of the graph). Read anew on every render: the table of
  // approvals is changed in place.
  const waiting = waitingSubagents(ctx.pendingApprovals.keys());
  const { selected, select, show, asked } = useShownSubagent({
    onScreen,
    command: focusRequest,
    waiting,
    onAnchor: setAnchor,
  });

  // The children this parent's runtime holds now (task_state.subagents): which children belong
  // to this Session before its durable index lists them. Never a running mark: those come from
  // each child's own records (agent-topology.ts childRunning).
  const liveStates = useMemo(
    () => new Map(subagents.map((s) => [s.sessionId, s.running])),
    [subagents],
  );
  // What the marks say: an answered one that goes on wears its own a moment longer.
  const marked = useLastingSubagents(waiting, (id) => liveStates.get(id) === true);
  // The server's listing reads each child's running state from its Trace by the same rule; it
  // answers for a child whose records this page does not hold.
  const [listed, setListed] = useState<ReadonlyMap<string, boolean>>(() => new Map());

  const latest = useMemo(
    () => extractTopology(model, session.sessionId, taskRunning, listed),
    [model, version, session.sessionId, taskRunning, listed],
  );
  const change = JSON.stringify([
    ...latest.filter((node) => node.depth === 1).map((node) => `${node.sessionId}:${node.running}`),
    ...subagents.map((s) => `${s.sessionId}:${s.running}`),
    taskRunning,
  ]);
  const machine = machineForSession(session.sessionId);
  const history = useChildSessions(session.sessionId, machine, change, connection, anchor);
  const listedKey = JSON.stringify(history.turns.flat().map((c) => [c.sessionId, c.running]));
  useEffect(() => {
    setListed(new Map(history.turns.flat().map((c) => [c.sessionId, c.running === true])));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the listed states
  }, [listedKey]);
  const index = anchor
    ? history.turns.findIndex((turn) => turn.some((child) => child.sessionId === anchor))
    : 0;
  const turn = history.turns[index];
  const liveAnchor = latest.find(
    (node) => node.depth === 1 && liveStates.has(node.sessionId),
  )?.sessionId;
  const pendingLive =
    !!liveAnchor &&
    !history.turns.some((group) => group.some((child) => child.sessionId === liveAnchor));
  const nodes = useMemo(() => {
    const lookup = anchor ?? (pendingLive ? liveAnchor : turn?.[0]?.sessionId);
    const graph = lookup
      ? extractTopologyForChild(model, session.sessionId, taskRunning, lookup, listed)
      : null;
    if (!turn || (!anchor && pendingLive)) {
      // A fork retains the source conversation's transcript, including its delegation chips.
      // Only this parent runtime or its durable index may identify a child in the panel.
      const candidate = graph ?? latest;
      return candidate.filter((node) => node.depth === 0 || liveStates.has(node.origin[0]!));
    }
    // Of a turn outside the loaded transcript, only that it is over is known.
    const root = graph?.[0] ?? {
      ...latest[0]!,
      running: index === 0 && taskRunning,
      outcome: index === 0 ? latest[0]!.outcome : undefined,
    };
    const result = [root];
    const ids = new Set(turn.map((child) => child.sessionId));
    // A stored historical turn can be wholly outside the parent's current transcript window.
    const detailed =
      graph ??
      turn
        .map((child) =>
          model.subagents.has(child.sessionId)
            ? extractTopologyForChild(
                model,
                session.sessionId,
                taskRunning,
                child.sessionId,
                listed,
              )
            : null,
        )
        .find(Boolean);
    for (const node of detailed?.slice(1) ?? []) {
      if (ids.has(node.origin[0]!) || (!anchor && index === 0 && liveStates.has(node.origin[0]!))) {
        result.push(node);
      }
    }
    const visible = new Set(result.map((node) => node.sessionId));
    for (const child of turn) {
      if (!visible.has(child.sessionId))
        result.push({
          sessionId: child.sessionId,
          agentId: child.agentId,
          description: child.title,
          origin: [child.sessionId],
          parentId: session.sessionId,
          spawnThinkingLevel: null,
          depth: 1,
          // No records on this page: the listing's reading of the child's Trace.
          running: child.running === true,
          startedMs: Date.parse(child.spawnedAt),
        });
    }
    return result;
  }, [
    model,
    latest,
    liveAnchor,
    anchor,
    pendingLive,
    turn,
    index,
    session.sessionId,
    taskRunning,
    liveStates,
    listed,
  ]);
  const chooseTurn = (i: number) => {
    const target = history.turns[i]?.[0];
    if (!target) return;
    select(null);
    setAnchor(i === 0 ? null : target.sessionId);
  };

  // No explicit selection yet: auto-focus the displayed Task's first child (null when none spawned).
  const firstChild = nodes.find((n) => n.depth > 0) ?? null;
  const active: Selection | null =
    (selected && nodes.some((node) => node.sessionId === selected.sessionId) ? selected : null) ??
    (firstChild ? { sessionId: firstChild.sessionId, origin: firstChild.origin } : null);

  useAskedQuestion({
    asked,
    shown: active?.sessionId ?? null,
    onScreen,
    waiting,
    streamRef: childStreamRef,
  });

  const labelFor = (node: TopologyNode): string => {
    if (node.depth === 0) {
      const agent = agents.find((a) => a.agentId === session.agentId);
      // Same empty-name rule as resolveAgentLabel: an empty display name falls back to the id.
      return agent ? (agent.name?.length ? agent.name : agent.agentId) : session.agentId;
    }
    // Last-resort label is the short session id, not a generic word: two unknown children must stay distinguishable in the graph.
    return (
      resolveAgentLabel(node, agents, sessions) ??
      node.description ??
      shortSessionId(node.sessionId)
    );
  };
  /** A node's Agent's own picture, the Agent found as the label finds it (the root is this Session's). */
  const avatarFor = (node: TopologyNode): string | undefined => {
    const agentId =
      node.depth === 0
        ? session.agentId
        : (node.agentId ?? sessions.find((s) => s.sessionId === node.sessionId)?.agentId);
    return agentId === undefined ? undefined : avatarSrc(agentId, machine);
  };

  const isRoot = active !== null && active.origin.length === 0;
  const activeNode = active ? (nodes.find((n) => n.sessionId === active.sessionId) ?? null) : null;
  const embedded = active && !isRoot ? modelAtOrigin(model, active.origin) : null;
  const childRead = useChildTranscript(
    active && !isRoot && !embedded ? active.sessionId : null,
    machine,
  );
  const activeModel = embedded ?? childRead?.model ?? null;
  const activeAgentId = activeModel?.meta?.agentId ?? activeNode?.agentId;
  const activeLabel = activeNode
    ? labelFor(activeNode)
    : active
      ? (resolveAgentLabel(
          { sessionId: active.sessionId, agentId: activeModel?.meta?.agentId ?? null },
          agents,
          sessions,
        ) ?? S.chat.subagent)
      : "";
  const activeRunning = activeNode?.running ?? false;

  // Same derivation the subagent card used: the child conversation's approval keys and
  // "Reasoning & Tools" running state follow the child's chain and its own running flag.
  const childCtx: StreamRenderContext | null = active
    ? { ...ctx, origin: active.origin, taskRunning: activeRunning }
    : null;

  /**
   * Jump to the selected subagent's own Session in the chat area. Subagent runs register
   * as Sessions (session_created over the parent's channel), so the child opens with the
   * full chat surface — its own composer, panels and history. Mirrors the sidebar's
   * openSession: the seen marker is stamped and the current Agent follows the child's.
   */
  const openAsSession = (): void => {
    if (!active) return;
    const row = sessions.find((s) => s.sessionId === active.sessionId);
    if (row) noteSessionSeen(row.projectId, row.sessionId, row.lastActiveAt);
    rememberSessionMachine(active.sessionId, machine);
    const agentId = row?.agentId ?? activeModel?.meta?.agentId ?? activeNode?.agentId ?? null;
    if (agentId !== null) setCurrentAgentId(agentId);
    navigate(`/chat/${active.sessionId}`);
  };

  // Nothing spawned, no other turn to page to and nothing to retry: the panel is its empty
  // state alone, with no caption bar over a graph that has nothing to draw.
  const hasPager = history.turns.length > 1 && index >= 0;
  if (active === null && !hasPager && !history.error) {
    return (
      <PaneState
        icon={history.busy ? undefined : <BotIcon />}
        title={history.busy ? S.common.loading : S.subagentPanel.empty}
      />
    );
  }

  const choose = (node: TopologyNode) => select({ sessionId: node.sessionId, origin: node.origin });
  // A run stops for a question asked anywhere below it, so a running node waits for those too.
  const waitingOf = (node: TopologyNode) => {
    if (!node.running)
      return marked.find((subagent) => subagent.sessionId === node.sessionId)?.count ?? 0;
    const below = waitingWithin(marked, node.origin);
    return node.depth === 0 ? Math.max(below, ctx.pendingApprovals.size) : below;
  };
  const activeWaiting = activeNode ? waitingOf(activeNode) : 0;
  const elsewhere = marked.filter((subagent) => subagent.sessionId !== active?.sessionId);
  const sign = (
    <WaitingSign
      count={waitingCalls(elsewhere)}
      onShow={() => elsewhere[0] !== undefined && show(elsewhere[0])}
    />
  );
  const pager = hasPager ? (
    <TurnPager
      page={history.turns.length - 1 - index}
      pageCount={history.turns.length}
      onChange={(next) => chooseTurn(history.turns.length - 1 - next)}
    />
  ) : null;

  return (
    <div className="@container-[size]/agents flex h-full min-h-0 flex-col">
      <AgentsLowBar
        nodes={nodes}
        shown={activeNode}
        labelFor={labelFor}
        avatarFor={avatarFor}
        waitingOf={waitingOf}
        onSelect={choose}
        onOpenAsSession={active !== null && !isRoot ? openAsSession : undefined}
        sign={sign}
        pager={pager}
      />
      {/* Call graph of the displayed Task — latest by default, a chip's Task when pinned. */}
      <div className="shrink-0">
        <AgentTopologyView
          nodes={nodes}
          selectedId={active?.sessionId ?? null}
          labelFor={labelFor}
          avatarFor={avatarFor}
          waitingOf={waitingOf}
          onSelect={choose}
          sign={sign}
          pager={pager}
          notice={
            history.error ? (
              <div
                role="status"
                className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground"
              >
                {history.error}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  className="rounded-full"
                  onClick={history.retry}
                >
                  {S.common.retry}
                </Button>
              </div>
            ) : null
          }
        />
      </div>

      {/* Selected conversation (or the root note / empty state). */}
      {active === null ? (
        <div className="min-h-0 flex-1">
          <PaneState title={history.busy ? S.common.loading : S.subagentPanel.empty} />
        </div>
      ) : isRoot ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-4">
          <p className="text-sm text-muted-foreground">{S.subagentPanel.mainSessionNote}</p>
        </div>
      ) : (
        <>
          {/* Slim identity strip for the conversation below: who, then what it was spawned to
              do (what tells siblings of one Agent apart). The session id is no reading matter:
              it lives behind the copy action, in its tooltip and its name. */}
          <DockSubBar size="sm" className={cn("gap-2", HIDDEN_WHEN_LOW)}>
            <AgentAvatar
              id={activeAgentId ?? active.sessionId}
              src={activeAgentId ? avatarSrc(activeAgentId, machine) : undefined}
              size={16}
            />
            <span className="max-w-1/2 shrink-0 truncate text-xs font-semibold">{activeLabel}</span>
            {activeNode?.description != null && activeNode.description !== activeLabel && (
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {activeNode.description}
              </span>
            )}
            <CopyButton
              value={active.sessionId}
              aria-label={`${S.chat.copySessionId} · ${active.sessionId}`}
              size="icon-xs"
              className="shrink-0"
            />
            {activeWaiting > 0 ? (
              <span
                role="img"
                aria-label={sessionWorkLabel({ kind: "approvals", count: activeWaiting })}
                className="flex shrink-0"
              >
                <WorkMark kind="approvals" />
              </span>
            ) : (
              activeRunning && (
                <Spinner
                  role="img"
                  aria-label={S.chat.subagentRunning}
                  className="size-3 text-muted-foreground"
                />
              )
            )}
            <span className="min-w-0 flex-1" />
            {/* Jump out of the panel: the child conversation as a full Session. */}
            <IconPress
              label={S.subagentPanel.openAsSession}
              data-testid="subagent-open-session"
              onClick={openAsSession}
            >
              <SquareArrowOutUpRightIcon />
            </IconPress>
          </DockSubBar>
          <div
            data-prompt-input-room=""
            className={cn("relative flex min-h-0 flex-1 flex-col", ROOM_WHEN_LOW)}
          >
            <div className="relative isolate min-h-0 flex-1">
              {/* Keyed by child: switching nodes resets scroll-follow instead of carrying the old position over. */}
              {activeModel && childCtx ? (
                <RunningSubagentsProvider subagents={subagents}>
                  <MessageStream
                    key={active.sessionId}
                    items={activeModel.items}
                    version={embedded ? (embedded.lastActivityLocalMs ?? embedded.items.length) : 0}
                    ctx={childCtx}
                    scrollElRef={childStreamRef}
                    onAddExcerpt={addChildExcerpt}
                    findRegion="subagent"
                  />
                </RunningSubagentsProvider>
              ) : (
                <PaneState title={childRead?.error ?? S.common.loading} />
              )}
            </div>
            {/* Keyed by child too: switching nodes must not carry a half-typed message over. */}
            {activeModel && (
              <SubagentComposer
                key={`composer-${active.sessionId}`}
                controlRef={childComposerRef}
                streamRef={childStreamRef}
                sessionId={session.sessionId}
                childSessionId={active.sessionId}
                running={activeRunning}
                meta={activeModel.meta}
                contextNow={activeModel.stats.contextNow}
                deliveredInputs={countDeliveredInputs(activeModel)}
                models={models}
                approvalMode={approvalMode}
                approvalModes={approvalModes}
                sandbox={session.sandbox}
                onChangePermission={onChangePermission}
                modeSaving={modeSaving}
                fallbackThinkingLevel={activeNode?.spawnThinkingLevel ?? parentThinkingLevel}
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

import { ComposerFooter } from "./body/composer-footer";
import { PaneState } from "./body/transcript-parts";

/** An icon press with its name as its tooltip. */
function IconPress({
  label,
  disabled = false,
  onClick,
  hidden = false,
  children,
  ...rest
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  hidden?: boolean;
  children: ReactNode;
} & Record<`data-${string}`, string>) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={label}
            disabled={disabled}
            onClick={onClick}
            // Hidden by fading out (the Button's own opacity fade), inert so it is gone for focus
            // and touch as well.
            className={hidden ? "pointer-events-none opacity-0" : undefined}
            inert={hidden}
            {...rest}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The turn pager over the call graph, on the kit's Pagination: back to an earlier turn, the
 * position, forward, and straight to the latest turn (its place kept on the last page, so the
 * steps do not move). The turns are held in state, so each step renders a button.
 */
function TurnPager({
  page,
  pageCount,
  onChange,
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}) {
  const step = (delta: number) => {
    const next = page + delta;
    if (next >= 0 && next < pageCount) onChange(next);
  };
  const atEnd = page >= pageCount - 1;
  return (
    <Pagination className="mx-0 w-auto shrink-0">
      <PaginationContent>
        <PaginationItem>
          <PaginationPrevious
            text=""
            size="icon-sm"
            aria-label={S.subagentPanel.previousTurn}
            disabled={page <= 0}
            onClick={() => step(-1)}
            render={<button type="button" />}
          />
        </PaginationItem>
        <PaginationItem>
          <span
            aria-live="polite"
            className="min-w-10 px-1 text-center text-xs tabular-nums text-muted-foreground"
          >
            {S.subagentPanel.page(page + 1)}
          </span>
        </PaginationItem>
        <PaginationItem>
          <PaginationNext
            text=""
            size="icon-sm"
            aria-label={S.subagentPanel.nextTurn}
            disabled={atEnd}
            onClick={() => step(1)}
            render={<button type="button" />}
          />
        </PaginationItem>
        <PaginationItem
          inert={atEnd}
          className={cn(
            "transition-opacity duration-(--duration-spring-effects-fast) ease-(--ease-spring-effects-fast)",
            atEnd && "pointer-events-none opacity-0",
          )}
        >
          <PaginationLink
            size="icon-sm"
            aria-label={S.subagentPanel.latestTurn}
            onClick={() => onChange(pageCount - 1)}
            render={<button type="button" />}
          >
            <ChevronsRightIcon className="rtl:-scale-x-100" />
          </PaginationLink>
        </PaginationItem>
      </PaginationContent>
    </Pagination>
  );
}

/**
 * User-side inputs already visible in the child's stream (follow-up prompts and delivered
 * steering interjections alike): the composer's "queued" hint retires when this grows past
 * its value at queue time — whichever way the message reached the child.
 */
function countDeliveredInputs(model: StreamModel): number {
  let n = 0;
  for (const item of model.items) {
    if (item.kind === "user_text" || item.kind === "user_steering") n += 1;
  }
  return n;
}

/**
 * The selected child's composer (#272): the SAME ChatInput as the main conversation, in its
 * subagent variant — body, skills and slash skill commands, per-turn thinking level, context
 * ring (the child's own usage), locked-model badge, and the approval-mode selector (the
 * PARENT session's mode — child approvals are judged by it). Send semantics are a user input
 * on the child, whatever its state: steering while it runs, a follow-up round while idle, a
 * revival (resume-session) when it was released; the stop face on the action button aborts
 * only the child's current run. All of it lands on the same core channel input_subagent uses.
 */
function SubagentComposer({
  controlRef,
  streamRef,
  sessionId,
  childSessionId,
  running,
  meta,
  contextNow,
  deliveredInputs,
  models,
  approvalMode,
  approvalModes,
  sandbox,
  onChangePermission,
  modeSaving,
  fallbackThinkingLevel,
}: {
  /** Handed to the ChatInput: the child stream's selection menu stages excerpts through it. */
  controlRef: RefObject<ComposerControl | null>;
  /** The child's transcript above, which a send takes to the message (own-send.ts). */
  streamRef: RefObject<HTMLDivElement | null>;
  sessionId: string;
  childSessionId: string;
  running: boolean;
  meta: NestedSessionMeta | null;
  contextNow: number;
  deliveredInputs: number;
  models: ModelInfo[];
  approvalMode: ApprovalMode;
  approvalModes: readonly ApprovalMode[];
  /** The PARENT session's sandbox policy. */
  sandbox: SessionSandbox;
  /** Edits the PARENT session's approval mode and sandbox policy — a child runs under its root's. */
  onChangePermission: (pick: PermissionPick) => void | Promise<unknown>;
  modeSaving: boolean;
  /** Display fallback for the thinking picker while the user hasn't picked: the spawn call's explicit level, else the parent session's effective level (what the child inherited). */
  fallbackThinkingLevel: string;
}) {
  const { currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  // Skills of the CHILD's agent (it may differ from the parent's): candidates for the
  // toolbar dropdown and the slash menu. A child shares its parent's Workspace, so its Agent
  // is the one on the parent Session's machine.
  const { skills, answer: skillsAnswer } = useAgentSkills(
    projectId,
    meta?.agentId ?? null,
    machineForSession(sessionId),
  );
  // The child runs on its parent's machine: while that machine is out of reach, the box says so
  // over what is typed, as the conversation's own box does.
  const cover = useListedAwayCover(projectId, machineForSession(sessionId));

  // The level pinned on the child Session from this panel ("" = untouched, the child runs at
  // its own level): mirrors the main composer's per-session pick, scoped to this child —
  // written through PATCH on the child; core applies it from the child's next LLM request.
  const [turnLevel, setTurnLevel] = useState("");
  const pinChildLevel = (level: string): void => {
    setTurnLevel(level);
    void patchSession(
      childSessionId,
      {
        thinkingLevel: level as SessionPatchRequest["thinkingLevel"],
      },
      machineForSession(sessionId),
    ).catch((err: unknown) => toastApiError(err));
  };

  const modelRef = meta ? { provider: meta.provider, modelId: meta.modelId } : null;
  const contextWindow = modelRef
    ? models.find((m) => m.provider === modelRef.provider && m.modelId === modelRef.modelId)
        ?.contextWindow
    : undefined;

  // The same words again, after a try that failed, are the same message: it goes once.
  const tried = useRef<{ text: string; messageKey: string } | null>(null);
  const send = async (text: string) => {
    if (tried.current?.text !== text) tried.current = { text, messageKey: randomHex(32) };
    await messageSubagent(sessionId, childSessionId, {
      ...tried.current,
      noLooserThan: shownPermission({ approvalMode, sandbox }),
    });
    tried.current = null;
  };
  const sendFailure = (err: unknown): void => {
    if (answerLost(err)) {
      toastAttention(S.chat.answerLostSubagent);
      return;
    }
    toastApiError(err, {
      text:
        err instanceof ApiError && err.code === "subagent_gone"
          ? S.subagentPanel.subagentGone
          : err instanceof Error
            ? err.message
            : String(err),
    });
  };

  return (
    // The conversation's own foot: the box stands on the column of the messages over it, as far from
    // the edges as the main conversation's beside it.
    <ComposerFooter>
      <ChatInput
        variant="subagent"
        controlRef={controlRef}
        status={running ? "running" : "idle"}
        onSend={ownSend(streamRef, async (input: TaskInputPart[]) => {
          const text = input
            .filter((p): p is { type: "text"; text: string } => p.type === "text")
            .map((p) => p.text)
            .join("\n\n")
            .trim();
          if (!text) return false;
          try {
            await send(text);
            return true;
          } catch (err) {
            sendFailure(err);
            return false;
          }
        })}
        onSteer={ownSend(streamRef, async (text: string) => {
          try {
            await send(text);
            // steered/started/resumed alike: the message reached the child (the race where
            // the round settled mid-send simply started the next one). The queued hint
            // retires when the child's stream shows the delivered input.
            return "queued";
          } catch (err) {
            sendFailure(err);
            return "failed";
          }
        })}
        steeringDeliveredCount={deliveredInputs}
        onStop={async () => {
          await abortSubagent(sessionId, childSessionId).catch(() => undefined);
        }}
        modelRef={modelRef}
        models={models}
        // Display: the user's pick for this child, else what the child actually runs at
        // (spawn-pinned level, else the parent's effective level it inherited). A pick is
        // PATCHed onto the child Session and applies from its next LLM request.
        turnThinkingLevel={turnLevel || fallbackThinkingLevel}
        onChangeTurnThinkingLevel={pinChildLevel}
        {...(contextWindow !== undefined ? { contextWindow } : {})}
        contextNow={contextNow}
        vision={false}
        approvalMode={approvalMode}
        approvalModes={approvalModes}
        sandbox={sandbox}
        machineId={machineForSession(sessionId)}
        onChangePermission={onChangePermission}
        modeSaving={modeSaving}
        agents={[]}
        skills={skills}
        skillsAnswer={skillsAnswer}
        cover={cover}
      />
    </ComposerFooter>
  );
}
