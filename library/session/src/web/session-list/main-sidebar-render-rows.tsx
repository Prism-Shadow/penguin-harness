import {
  memo,
  useCallback,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type DragEvent as ReactDragEvent,
  type Ref,
  type RefObject,
} from "react";
import type { LaidOutSession } from "@prismshadow/penguin-web/internal";
import {
  SESSION_DRAG_MIME,
  saysTheSame,
  sessionBackgroundTasks,
  sessionRowActivity,
  useSessionRow,
} from "@prismshadow/penguin-web/internal";

import type { SidebarActiveSessionStore } from "./active-session-store";
import { GradualRows, WaitingRow, useDrawn } from "./gradual-rows";
import { rowSet } from "./list-motion";
import { RowsOfList, SidebarSessionRow } from "./main-session-row";
import type { useMainSidebarAgentNameById } from "./main-sidebar-agent-name-by-id";

type RowBaseProps = Omit<
  ComponentProps<typeof SidebarSessionRow>,
  "s" | "active" | "activity" | "background" | "inPlace"
> & { s: LaidOutSession };

/**
 * A row reads its conversation as it is now: the list gives it the one it was laid out with, which
 * stays the same while only a mark in it changes (`useSessionList`).
 *
 * Per-row active subscription bridge: clicking a row flips only the two affected rows'
 * `useSyncExternalStore` boolean without re-rendering MainSidebar, groups, MotionList, or
 * sibling rows. In a long list that just opened it keeps its place until its turn to be drawn
 * comes (gradual-rows.tsx).
 */
const LiveSidebarSessionRow = memo(function LiveSidebarSessionRow({
  activeSessionStore,
  sessionSeen,
  s: laidOut,
  ...rest
}: RowBaseProps & {
  activeSessionStore: SidebarActiveSessionStore;
  sessionSeen: Parameters<typeof sessionRowActivity>[1];
}) {
  const s = useSessionRow(laidOut);
  const active = useSyncExternalStore(
    activeSessionStore.subscribe,
    () => activeSessionStore.isActive(s.sessionId),
    () => activeSessionStore.isActive(s.sessionId),
  );
  // Busy / settled / read / never-ran, decided in one place (session-activity.ts) so
  // the whole transition sequence is testable without a DOM.
  const activity = sessionRowActivity(s, sessionSeen, active ? s.sessionId : null);
  const { drawn, waited } = useDrawn();
  if (!drawn) return <WaitingRow />;
  return (
    <SidebarSessionRow
      s={s}
      active={active}
      activity={activity}
      background={sessionBackgroundTasks(s)}
      inPlace={waited}
      {...rest}
    />
  );
});

/**
 * What the MotionList holds for a row. It hands its child a ref while the list moves and none while
 * it stands still (out of view), and a changed ref draws a component again whatever else is the
 * same: every row, for one that changed. So the ref ends here. The list finds the element of a row
 * that leaves by the row's `MotionItem` then.
 */
function RowPlace({
  ref: _ref,
  ...row
}: ComponentProps<typeof LiveSidebarSessionRow> & { ref?: Ref<HTMLElement> }) {
  return <LiveSidebarSessionRow {...row} />;
}

/** Manual sort only: the drag scope (the group's key) and the group's FULL ordered list. A drop commits every loaded row of the partition, not the display-capped slice the user happens to see. */
export interface DragRowScope {
  scope: string;
  fullRows: LaidOutSession[];
}

/** What the rows of every list are drawn from beside their conversations: the same object until one of these changes. */
export interface RowsFrom {
  activeSessionStore: SidebarActiveSessionStore;
  sessionSeen: Parameters<typeof sessionRowActivity>[1];
  pinnedSessions: ReadonlySet<string>;
  dragSession: { scope: string; id: string } | null;
  dropHint: { id: string; after: boolean } | null;
  gone: ReadonlySet<string>;
  searching: boolean;
  agentNameById: ReadonlyMap<string, string>;
  openSession: RowBaseProps["onOpen"];
  rowActs: RowBaseProps["acts"];
  dragScopeByRowRef: RefObject<Map<string, DragRowScope>>;
  drag: Pick<RowBaseProps, "onDragStart" | "onDragEnd" | "onDragOver" | "onDragLeave" | "onDrop">;
}

/** The rows of one list, in their order. */
export interface RowsShown {
  rows: LaidOutSession[];
  /** Names each row's Agent in its accessible name (workspace and time modes, where the group does not name the Agent). */
  withAgentHint: boolean;
  drag?: DragRowScope;
}

/** One list's rows, shared by every mode, drawn again only when one of them or what all rows are drawn from has changed. */
export const SessionRows = memo(
  function SessionRows({ shown, from }: { shown: RowsShown; from: RowsFrom }) {
    const { rows, withAgentHint, drag } = shown;
    const { dragSession, dropHint, pinnedSessions } = from;
    const order = rows.map((s) => s.sessionId);
    const set = rowSet(order);
    // What one row says anew, or another order, is nothing to the motion of the others.
    const ofList = useMemo(() => ({ ids: new Set(order), set }), [set]);
    const dragging = drag !== undefined && dragSession?.scope === drag.scope ? dragSession : null;
    if (drag !== undefined) {
      for (const s of rows) {
        from.dragScopeByRowRef.current.set(s.sessionId, drag);
      }
    }
    return (
      <RowsOfList value={ofList}>
        {/* A search filters instantly: no motion on what the person is typing. */}
        <GradualRows order={order} instant={from.searching}>
          {rows.map((s) => {
            // Manual-sort drag wiring (never while searching — a filtered view is not the real
            // order). A drop stays within its own scope AND its own pin partition: dragging can
            // reorder but never pin or unpin.
            const samePartition =
              dragging !== null &&
              dragging.id !== s.sessionId &&
              pinnedSessions.has(dragging.id) === pinnedSessions.has(s.sessionId);
            const dropEdge =
              samePartition && dropHint !== null && dropHint.id === s.sessionId
                ? dropHint.after
                  ? ("below" as const)
                  : ("above" as const)
                : null;
            return (
              <RowPlace
                key={s.sessionId}
                activeSessionStore={from.activeSessionStore}
                sessionSeen={from.sessionSeen}
                s={s}
                pinned={pinnedSessions.has(s.sessionId)}
                gone={from.gone.has(s.sessionId)}
                {...(withAgentHint
                  ? { agentHint: from.agentNameById.get(s.agentId) ?? s.agentId }
                  : {})}
                {...(drag !== undefined ? { draggable: true, ...from.drag, dropEdge } : {})}
                onOpen={from.openSession}
                acts={from.rowActs}
              />
            );
          })}
        </GradualRows>
      </RowsOfList>
    );
  },
  (a, b) => a.from === b.from && saysTheSame(a.shown, b.shown),
);

function rowSessionIdOf(e: ReactDragEvent): string | null {
  return e.currentTarget.querySelector<HTMLElement>("[data-session-id]")?.dataset.sessionId ?? null;
}

/** Consecutive live main statements 135..135, called once in original hook order. */
export function useMainSidebarRenderRows(scope: ReturnType<typeof useMainSidebarAgentNameById>) {
  const {
    activeSessionStore,
    sessionSeen,
    pinnedSessions,
    dragSession,
    setDragSession,
    dropHint,
    setDropHint,
    commitManualDrop,
    rowActs,
    openSession,
    agentNameById,
  } = scope;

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
    const {
      dragSession: curDrag,
      pinnedSessions: pinned,
      setDropHint: setHint,
    } = dragLatestRef.current;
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

  const { searching, gone } = scope;
  const rowsFrom = useMemo<RowsFrom>(
    () => ({
      activeSessionStore,
      sessionSeen,
      pinnedSessions,
      dragSession,
      dropHint,
      gone,
      searching,
      agentNameById,
      openSession,
      rowActs,
      dragScopeByRowRef,
      drag: {
        onDragStart: handleDragStart,
        onDragEnd: handleDragEnd,
        onDragOver: handleDragOver,
        onDragLeave: handleDragLeave,
        onDrop: handleDrop,
      },
    }),
    [
      activeSessionStore,
      sessionSeen,
      pinnedSessions,
      dragSession,
      dropHint,
      gone,
      searching,
      agentNameById,
      openSession,
      rowActs,
      handleDragStart,
      handleDragEnd,
      handleDragOver,
      handleDragLeave,
      handleDrop,
    ],
  );
  return { ...scope, rowsFrom };
}
