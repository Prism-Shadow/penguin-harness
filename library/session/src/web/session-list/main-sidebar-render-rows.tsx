import { MotionList } from "@prismshadow/penguin-kit";
import {
  memo,
  useCallback,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type DragEvent as ReactDragEvent,
  type Ref,
} from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  SESSION_DRAG_MIME,
  formatRelativeShort,
  sessionBackgroundTasks,
  sessionRowActivity,
} from "@prismshadow/penguin-web/internal";

import type { SidebarActiveSessionStore } from "./active-session-store";
import { GlidingRows, rowSet } from "./list-motion";
import { SidebarSessionRow } from "./main-session-row";
import type { useMainSidebarAgentNameById } from "./main-sidebar-agent-name-by-id";

type RowBaseProps = Omit<ComponentProps<typeof SidebarSessionRow>, "active" | "activity">;

/**
 * Per-row active subscription bridge: clicking a row flips only the two affected rows'
 * `useSyncExternalStore` boolean without re-rendering MainSidebar, groups, MotionList, or
 * sibling rows. Forwards `ref` to `SidebarSessionRow` for MotionList popLayout exits.
 */
const LiveSidebarSessionRow = memo(function LiveSidebarSessionRow({
  ref,
  activeSessionStore,
  sessionSeen,
  s,
  ...rest
}: RowBaseProps & {
  ref?: Ref<HTMLElement>;
  activeSessionStore: SidebarActiveSessionStore;
  sessionSeen: Parameters<typeof sessionRowActivity>[1];
}) {
  const active = useSyncExternalStore(
    activeSessionStore.subscribe,
    () => activeSessionStore.isActive(s.sessionId),
    () => activeSessionStore.isActive(s.sessionId),
  );
  // Busy / settled / read / never-ran, decided in one place (session-activity.ts) so
  // the whole transition sequence is testable without a DOM.
  const activity = sessionRowActivity(s, sessionSeen, active ? s.sessionId : null);
  return <SidebarSessionRow ref={ref} s={s} active={active} activity={activity} {...rest} />;
});

interface DragRowScope {
  scope: string;
  fullRows: SessionInfo[];
}

function rowSessionIdOf(e: ReactDragEvent): string | null {
  return (
    e.currentTarget.querySelector<HTMLElement>("[data-session-id]")?.dataset.sessionId ?? null
  );
}

/** Consecutive live main statements 135..135, called once in original hook order. */
export function useMainSidebarRenderRows(scope: ReturnType<typeof useMainSidebarAgentNameById>) {
  const {
    locale,
    activeSessionStore,
    sessionSeen,
    pinnedSessions,
    dragSession,
    setDragSession,
    dropHint,
    setDropHint,
    setDeletingSession,
    setRenamingSession,
    setRenameError,
    setMessagingSession,
    toggleSessionPin,
    commitManualDrop,
    archiveSession,
    openSession,
    agentNameById,
  } = scope;

  const handleTogglePin = useCallback(
    (x: SessionInfo) => toggleSessionPin(x.sessionId),
    [toggleSessionPin],
  );
  const handleRename = useCallback(
    (x: SessionInfo) => {
      setRenameError(null);
      setRenamingSession(x);
    },
    [setRenameError, setRenamingSession],
  );
  const handleMessaging = useCallback(
    (x: SessionInfo) => setMessagingSession(x),
    [setMessagingSession],
  );
  const handleDelete = useCallback(
    (x: SessionInfo) => setDeletingSession(x),
    [setDeletingSession],
  );
  const handleArchive = useCallback((x: SessionInfo) => void archiveSession(x), [archiveSession]);

  // Keep manual-sort drag state and per-row scope lookup in refs so drag event callbacks
  // remain referentially stable across renders (preserving memo(LiveSidebarSessionRow)).
  const dragScopeByRowRef = useRef(new Map<string, DragRowScope>());
  const dragLatestRef = useRef({
    dragSession,
    pinnedSessions,
    commitManualDrop,
    setDragSession,
    setDropHint,
  });
  dragLatestRef.current = {
    dragSession,
    pinnedSessions,
    commitManualDrop,
    setDragSession,
    setDropHint,
  };

  const handleDragStart = useCallback((e: ReactDragEvent) => {
    const id = rowSessionIdOf(e);
    if (!id) return;
    const ctx = dragScopeByRowRef.current.get(id);
    if (!ctx) return;
    // Firefox refuses to start a drag without payload data — but the id must
    // NOT ride on text/plain: the composer is a controlled textarea with no
    // drop guard, so a mis-aimed reorder would paste a session id straight
    // into the user's message. A private type is invisible to text drops.
    e.dataTransfer.setData(SESSION_DRAG_MIME, id);
    e.dataTransfer.effectAllowed = "move";
    dragLatestRef.current.setDragSession({ scope: ctx.scope, id });
  }, []);

  const handleDragEnd = useCallback(() => {
    dragLatestRef.current.setDragSession(null);
    dragLatestRef.current.setDropHint(null);
  }, []);

  const handleDragOver = useCallback((e: ReactDragEvent) => {
    const id = rowSessionIdOf(e);
    if (!id) return;
    const ctx = dragScopeByRowRef.current.get(id);
    const { dragSession: curDrag, pinnedSessions: pinned, setDropHint: setHint } =
      dragLatestRef.current;
    if (!ctx || curDrag?.scope !== ctx.scope || curDrag.id === id) return;
    if (pinned.has(curDrag.id) !== pinned.has(id)) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const after = e.clientY - rect.top > rect.height / 2;
    setHint((prev) => (prev?.id === id && prev.after === after ? prev : { id, after }));
  }, []);

  const handleDragLeave = useCallback((e: ReactDragEvent) => {
    const id = rowSessionIdOf(e);
    if (!id) return;
    dragLatestRef.current.setDropHint((prev) => (prev?.id === id ? null : prev));
  }, []);

  const handleDrop = useCallback((e: ReactDragEvent) => {
    const id = rowSessionIdOf(e);
    if (!id) return;
    const ctx = dragScopeByRowRef.current.get(id);
    const {
      dragSession: curDrag,
      pinnedSessions: pinned,
      commitManualDrop: commit,
      setDragSession: setDrag,
      setDropHint: setHint,
    } = dragLatestRef.current;
    if (!ctx || curDrag?.scope !== ctx.scope || curDrag.id === id) return;
    if (pinned.has(curDrag.id) !== pinned.has(id)) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const after = e.clientY - rect.top > rect.height / 2;
    // The FULL partition (every loaded row of this group on the dragged
    // row's side of the pin boundary), not the visible slice: committing
    // only the capped rows would drop the hidden ones out of the stored
    // sequence, and they would come back as "newcomers" at the top.
    const partitionIds = ctx.fullRows
      .filter((r) => pinned.has(r.sessionId) === pinned.has(curDrag.id))
      .map((r) => r.sessionId);
    commit(partitionIds, id, after);
    setDrag(null);
    setHint(null);
  }, []);

  /** Session rows shared by every mode; withAgentHint leads each row with a small Agent avatar (workspace and time modes, where the group does not name the Agent), else an empty slot of its width. */
  const renderRows = (
    rows: SessionInfo[],
    withAgentHint: boolean,
    /** Manual sort only: the drag scope (group key) plus the group's FULL ordered list — the drop must commit every loaded row of the partition, not the display-capped slice the user happens to see. */
    dragCtx?: { scope: string; fullRows: SessionInfo[] },
  ) => {
    const order = rows.map((s) => s.sessionId);
    const layoutDependency = rowSet(order);
    const dragging =
      dragCtx !== undefined && dragSession?.scope === dragCtx.scope ? dragSession : null;
    if (dragCtx !== undefined) {
      for (const s of rows) {
        dragScopeByRowRef.current.set(s.sessionId, dragCtx);
      }
    }
    return (
      // Rows fade in where they land, fade out as they leave, and glide when the order changes (a
      // conversation that just ran rises to the top): GlidingRows moves them on a pure reorder,
      // the MotionList on an insert or a removal. A search filters instantly: no motion on what
      // the person is typing.
      <GlidingRows order={scope.searching ? [] : order}>
        <MotionList animate={!scope.searching}>
          {rows.map((s) => {
            // Manual-sort drag wiring (never while searching — a filtered view is not the real
            // order). A drop stays within its own scope AND its own pin partition: dragging can
            // reorder but never pin or unpin.
            const samePartition =
              dragging !== null &&
              dragging.id !== s.sessionId &&
              pinnedSessions.has(dragging.id) === pinnedSessions.has(s.sessionId);
            const dropEdge =
              samePartition && dropHint?.id === s.sessionId
                ? dropHint.after
                  ? ("below" as const)
                  : ("above" as const)
                : null;
            return (
              <LiveSidebarSessionRow
                key={s.sessionId}
                layoutDependency={layoutDependency}
                {...(scope.onNavigate ? { onNavigate: scope.onNavigate } : {})}
                activeSessionStore={activeSessionStore}
                sessionSeen={sessionSeen}
                s={s}
                background={sessionBackgroundTasks(s)}
                pinned={pinnedSessions.has(s.sessionId)}
                // Last ACTIVITY, not creation: the server stamps lastActiveAt when a run
                // starts and again when it ends, so a running row shows its run-start time
                // (it recedes while the run continues — the hourglass beside it is what says
                // "active right now"). CLI-adopted and subagent rows are not
                // driven by this server, so theirs stays at createdAt.
                lastActive={formatRelativeShort(s.lastActiveAt, locale)}
                locale={locale}
                {...(withAgentHint ? { agentHint: agentNameById.get(s.agentId) ?? s.agentId } : {})}
                {...(dragCtx !== undefined
                  ? {
                      draggable: true,
                      onDragStart: handleDragStart,
                      onDragEnd: handleDragEnd,
                      onDragOver: handleDragOver,
                      onDragLeave: handleDragLeave,
                      onDrop: handleDrop,
                      dropEdge,
                    }
                  : {})}
                onOpen={openSession}
                onTogglePin={handleTogglePin}
                onRename={handleRename}
                onMessaging={handleMessaging}
                onDelete={handleDelete}
                onArchive={handleArchive}
              />
            );
          })}
        </MotionList>
      </GlidingRows>
    );
  };
  return { ...scope, renderRows };
}
