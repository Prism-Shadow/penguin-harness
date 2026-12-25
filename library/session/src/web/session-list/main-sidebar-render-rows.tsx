import {
  memo,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type Ref,
  type RefObject,
} from "react";
import type { LaidOutSession } from "@prismshadow/penguin-web/internal";
import { useReorder } from "@prismshadow/penguin-kit";
import {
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

/** What the rows of every list are drawn from beside their conversations: the same object until one of these changes. */
export interface RowsFrom {
  activeSessionStore: SidebarActiveSessionStore;
  sessionSeen: Parameters<typeof sessionRowActivity>[1];
  pinnedSessions: ReadonlySet<string>;
  gone: ReadonlySet<string>;
  searching: boolean;
  agentNameById: ReadonlyMap<string, string>;
  openSession: RowBaseProps["onOpen"];
  rowActs: RowBaseProps["acts"];
  /** The list each row is dragged in, by its id. */
  listByRowRef: RefObject<Map<string, LaidOutSession[]>>;
}

/** The rows of one list, in their order. */
export interface RowsShown {
  rows: LaidOutSession[];
  /** Names each row's Agent in its accessible name (workspace and time modes, where the group does not name the Agent). */
  withAgentHint: boolean;
  /**
   * Manual sort only: the group's FULL ordered list, in which its rows are dragged. A drop commits
   * every loaded row of it, not the display-capped slice the user happens to see.
   */
  fullRows?: LaidOutSession[];
}

/** One list's rows, shared by every mode, drawn again only when one of them or what all rows are drawn from has changed. */
export const SessionRows = memo(
  function SessionRows({ shown, from }: { shown: RowsShown; from: RowsFrom }) {
    const { rows, withAgentHint, fullRows } = shown;
    const { pinnedSessions } = from;
    const order = rows.map((s) => s.sessionId);
    const set = rowSet(order);
    // What one row says anew, or another order, is nothing to the motion of the others.
    const ofList = useMemo(() => ({ ids: new Set(order), set }), [set]);
    for (const s of rows) {
      if (fullRows === undefined) from.listByRowRef.current.delete(s.sessionId);
      else from.listByRowRef.current.set(s.sessionId, fullRows);
    }
    return (
      <RowsOfList value={ofList}>
        {/* A search filters instantly: no motion on what the person is typing. */}
        <GradualRows order={order} instant={from.searching}>
          {rows.map((s) => (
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
              movable={fullRows !== undefined}
              onOpen={from.openSession}
              acts={from.rowActs}
            />
          ))}
        </GradualRows>
      </RowsOfList>
    );
  },
  (a, b) => a.from === b.from && saysTheSame(a.shown, b.shown),
);

const rowIdOf = (row: HTMLElement) =>
  row.querySelector<HTMLElement>("[data-session-id]")?.dataset.sessionId ?? "";
const groupKeyOf = (group: HTMLElement) => group.dataset.groupKey ?? "";

/** Consecutive live main statements 135..135, called once in original hook order. */
export function useMainSidebarRenderRows(scope: ReturnType<typeof useMainSidebarAgentNameById>) {
  const {
    activeSessionStore,
    sessionSeen,
    pinnedSessions,
    pinnedGroups,
    commitManualDrop,
    commitGroupDrop,
    canDragGroups,
    rowActs,
    openSession,
    agentNameById,
  } = scope;

  const listByRowRef = useRef(new Map<string, LaidOutSession[]>());
  // Rows and folders are put in order by hand, each among its own: a row stays in its folder, and
  // both stay on their side of the pin boundary, so a drag reorders but never pins or unpins.
  const reorder = useReorder({
    itemAt: (target) => {
      const row = target.closest("li");
      if (row !== null && listByRowRef.current.has(rowIdOf(row))) return row;
      const head = canDragGroups ? target.closest("[data-session-group-head]") : null;
      return head?.closest<HTMLElement>("[data-group-key]") ?? null;
    },
    among: (item) => {
      const group = item.dataset.groupKey !== undefined;
      const [pins, idOf] = group ? [pinnedGroups, groupKeyOf] : [pinnedSessions, rowIdOf];
      const others = [...item.parentElement!.children] as HTMLElement[];
      return others.filter(
        (other) => idOf(other) !== "" && pins.has(idOf(other)) === pins.has(idOf(item)),
      );
    },
    // A folder by its own row alone, without the conversations under it.
    pictureOf: (item) =>
      item.querySelector<HTMLElement>(
        item.dataset.groupKey === undefined
          ? "[data-session-id]"
          : "[data-session-group-head] [data-sidebar=menu-button]",
      ),
    bodyOf: (item) =>
      item.dataset.groupKey === undefined
        ? null
        : item.querySelector<HTMLElement>('[data-slot="collapsible-content"]'),
    onReorder: ({ item, beside, after }) => {
      if (item.dataset.groupKey !== undefined)
        return commitGroupDrop(groupKeyOf(item), groupKeyOf(beside), after);
      const id = rowIdOf(item);
      // The FULL partition, not the rows shown: the hidden ones would drop out of the stored
      // sequence and come back as newcomers at the top.
      const partition = (listByRowRef.current.get(id) ?? [])
        .map((s) => s.sessionId)
        .filter((other) => pinnedSessions.has(other) === pinnedSessions.has(id));
      commitManualDrop(partition, id, rowIdOf(beside), after);
    },
  });

  const { searching, gone } = scope;
  const rowsFrom = useMemo<RowsFrom>(
    () => ({
      activeSessionStore,
      sessionSeen,
      pinnedSessions,
      gone,
      searching,
      agentNameById,
      openSession,
      rowActs,
      listByRowRef,
    }),
    [
      activeSessionStore,
      sessionSeen,
      pinnedSessions,
      gone,
      searching,
      agentNameById,
      openSession,
      rowActs,
    ],
  );
  return { ...scope, rowsFrom, reorder };
}
