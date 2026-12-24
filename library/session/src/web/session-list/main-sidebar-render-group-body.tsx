import type { LaidOutSession } from "@prismshadow/penguin-web/internal";
import { ListNote, ListWaiting } from "./list-parts";
import { CrossFade, rowSet } from "./list-motion";
import {
  S,
  SIDEBAR_PAGE_SIZE,
  cutAtWatermark,
  firstRows,
  orderSessionRows,
  revealPlan,
} from "@prismshadow/penguin-web/internal";

import { SessionRows, type RowsFrom, type RowsShown } from "./main-sidebar-render-rows";
import {
  RevealRows,
  type RevealActs,
  type RevealShown,
  type useMainSidebarShowMore,
} from "./main-sidebar-show-more";

/** Consecutive live main statements 138..138, called once in original hook order. */
export function useMainSidebarRenderGroupBody(scope: ReturnType<typeof useMainSidebarShowMore>) {
  const {
    hasMoreFor,
    activityWatermarkFor,
    isLoadedFor,
    groupMode,
    loading,
    keepsRow,
    placeOf,
    pinnedSessions,
    sessionOrder,
    pendingLoads,
    openLists,
    searching,
    effectiveSortMode,
    fetchScope,
    revealOf,
  } = scope;

  const orderRows = (rows: LaidOutSession[]) =>
    orderSessionRows(rows, (s) => s.sessionId, {
      pinned: pinnedSessions,
      sortMode: effectiveSortMode,
      order: sessionOrder,
      recencyOf: placeOf,
    });
  /** What a group shows under its row. */
  const groupBody = (
    groupKey: string,
    rows: LaidOutSession[],
    withAgentHint: boolean,
    total: number | undefined,
    activeAgents: string[],
  ): GroupBodyShown => {
    // Row order: the pinned cluster first, then — under manual sort — the stored order
    // within each pin partition (lib/session-order.ts). Both reorder only rows already
    // FETCHED: a pinned conversation that lives past the loaded pages does not surface
    // until the reveal row pulls its page in (the list has no server-side pin), so the
    // pinned cluster leads what is loaded, not the Agent's whole history.
    // While searching, the window is bypassed — every match shows, and the reveal row hides
    // (it counts the unfiltered list and would read as "more matches").
    //
    // Before any of that, the rows are cut at the group's watermark: an Agent group on
    // several machines and a Workspace group spanning Agents both merge several streams,
    // and only the rows above the most recent cursor that still has more are a true prefix
    // of the group's activity order. The rest wait in memory, so a reveal only ever adds
    // rows below the ones on screen. A search sees every loaded row.
    const visibleActive = cutAtWatermark(
      rows,
      searching || activeAgents.length === 0
        ? null
        : activityWatermarkFor(activeAgents, fetchScope(groupKey)),
      keepsRow,
    );
    const orderedActive = orderRows(visibleActive);
    const dragCtx =
      effectiveSortMode === "manual" && !searching
        ? { scope: groupKey, fullRows: orderedActive }
        : undefined;
    // The reveal row counts THIS group's own hidden conversations and nothing else — no other
    // group's numbers reach it. `fullyLoaded` says the group's whole active share is already in
    // memory (no Agent that could hold a row of it has more to serve), which is when the
    // loaded rows become the truth: server counts refresh only on reload, so a count drifting
    // above reality would otherwise leave a row that reveals nothing behind it.
    const canFetch = activeAgents.some((id) => hasMoreFor(id, fetchScope(groupKey)));
    // The first page or the whole list, what the reveal row still hides, and whether "Show
    // less" has anything to fold away: the single rule revealPlan states.
    const plan = revealPlan({
      open: openLists.has(groupKey),
      loaded: visibleActive.length,
      total: total ?? 0,
      fullyLoaded: activeAgents.length > 0 && !canFetch,
    });
    const shownActive = searching ? orderedActive : firstRows(orderedActive, plan.shown, keepsRow);
    const hiddenActive = searching ? 0 : plan.hidden - (shownActive.length - plan.shown);
    const empty = visibleActive.length === 0;
    // On their way, or about to be asked for: a folder's own stream is asked for right after it is
    // first drawn (useMainSidebarFetchScope), and one that failed counts as read.
    const activePending =
      pendingLoads.has(groupKey) ||
      (groupMode === "workspace" && activeAgents.some((id) => !isLoadedFor(id, groupKey)));
    // Rows the server counts that no page has loaded yet — a Workspace group known from
    // the counts alone while its own first page is on its way (or, after a failed fetch,
    // waiting on the reveal row below to be asked for again). Not "no conversations".
    const awaitingRows = !searching && visibleActive.length === 0 && hiddenActive > 0;
    // The rows still to come for a folder's first page: their room is held exactly, so no folder
    // below moves when they come, and the reveal row counts only what will stay hidden. An opened
    // list holds nothing: what it waits for may be hundreds of rows, and its own row says so.
    const held =
      searching || !activePending || openLists.has(groupKey)
        ? 0
        : Math.max(
            0,
            Math.min(SIDEBAR_PAGE_SIZE, shownActive.length + hiddenActive) - shownActive.length,
          );
    // The same window the chat pane's skeleton covers: the Agent groups render as soon as the
    // Agents arrive, but the session pages are still being fetched — "no Sessions yet" is not the
    // honest answer until they land.
    const kind = !empty
      ? "rows"
      : loading || (awaitingRows && activePending)
        ? "waiting"
        : awaitingRows
          ? "none"
          : "note";
    return {
      kind,
      list: {
        rows: shownActive,
        withAgentHint,
        // Drag-reorder is offered under manual sort, and never on a search-filtered view.
        ...(dragCtx !== undefined ? { drag: dragCtx } : {}),
      },
      held,
      reveal: searching
        ? null
        : revealOf(groupKey, { ...plan, hidden: hiddenActive - held }, activeAgents, canFetch),
    };
  };
  return { ...scope, orderRows, groupBody };
}

/** What a group shows under its row: its conversations, their skeleton or a quiet line, and the rows that show more or less of them. */
export interface GroupBodyShown {
  kind: "rows" | "waiting" | "none" | "note";
  list: RowsShown;
  /** How many rows are still to come: their room is held under the ones that are here. */
  held: number;
  reveal: RevealShown | null;
}

export function GroupBody({
  shown,
  from,
  acts,
}: {
  shown: GroupBodyShown;
  from: RowsFrom;
  acts: RevealActs;
}) {
  const { kind, list, held, reveal } = shown;
  return (
    <>
      {/* The group's skeleton, its quiet line and its rows cross-fade into one another. */}
      <CrossFade swapKey={kind}>
        {kind === "waiting" ? (
          <ListWaiting rows={held || 2} />
        ) : kind === "none" ? null : kind === "note" ? (
          <ListNote>{S.chat.noSessions}</ListNote>
        ) : (
          <>
            <SessionRows shown={list} from={from} />
            {held > 0 && (
              <div className="pt-0.5">
                <ListWaiting rows={held} />
              </div>
            )}
          </>
        )}
      </CrossFade>
      {reveal !== null && (
        <RevealRows
          shown={reveal}
          acts={acts}
          layoutDependency={`${kind}\n${rowSet(list.rows.map((s) => s.sessionId))}`}
        />
      )}
    </>
  );
}
