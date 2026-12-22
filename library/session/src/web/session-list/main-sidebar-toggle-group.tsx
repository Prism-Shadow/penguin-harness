import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  cutAtWatermark,
  groupSessionsByTime,
  matchesSessionQuery,
  saveGroupSet,
  storeSessionSortMode,
} from "@prismshadow/penguin-web/internal";
import type { SessionSortMode } from "@prismshadow/penguin-web/internal";
import { savePinnedSessions, togglePinnedSession } from "./pinned-sessions";

import type { useMainSidebarWorkspaceGroupCounts } from "./main-sidebar-workspace-group-counts";

/** Consecutive live main statements 90..106, called once in original hook order. */
export function useMainSidebarToggleGroup(
  scope: ReturnType<typeof useMainSidebarWorkspaceGroupCounts>,
) {
  const {
    countsByAgent,
    hasMoreFor,
    activityWatermarkFor,
    keepsRow,
    placeOf,
    sessions,
    currentProjectId,
    collapseStoreKey,
    pinStoreKey,
    groupMode,
    collapsedGroups,
    setCollapsedGroups,
    pinnedGroups,
    setPinnedGroups,
    pinnedSessions,
    setPinnedSessions,
    sortMode,
    setSortModeState,
    searchQuery,
    canDrag,
  } = scope;

  /** Collapse/expand a group. */
  const toggleGroup = (key: string) => {
    // Inert while searching: groups render force-opened then, so a click would change
    // nothing on screen while silently rewriting the persisted collapse state — the user
    // would find groups flipped once the query clears.
    if (searching) return;
    // Computed outside the state updater (theme.tsx convention): the persistence write is a
    // side effect, and updaters must stay pure (double-invoked in StrictMode).
    const next = new Set(collapsedGroups);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setCollapsedGroups(next);
    saveGroupSet(collapseStoreKey, collapsedGroups, next);
  };

  /** Pin / unpin a group (same toggle-and-persist convention as toggleGroup). */
  const togglePin = (key: string) => {
    const next = new Set(pinnedGroups);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setPinnedGroups(next);
    saveGroupSet(pinStoreKey, pinnedGroups, next);
  };

  /** Pin / unpin one conversation (row menu; same toggle-and-persist convention). */
  const toggleSessionPin = (sessionId: string) => {
    const next = togglePinnedSession(pinnedSessions, sessionId);
    setPinnedSessions(next);
    savePinnedSessions(currentProjectId, pinnedSessions, next);
  };

  /** Switch the row sort mode (store-then-set convention). Leaving manual KEEPS the stored order — toggling back restores it. */
  const setSortMode = (mode: SessionSortMode) => {
    storeSessionSortMode(mode);
    setSortModeState(mode);
  };

  /** Search active = a non-blank query is live-filtering the list. */
  const searching = searchQuery.trim() !== "";

  /** The sort actually applied: a stored "manual" needs a drag-capable pointer to mean anything (see canDrag). */
  const effectiveSortMode: SessionSortMode = sortMode === "manual" && canDrag ? "manual" : "recent";

  /** Title filter of one group's rows: the loaded ones at once, and what the search holds from the servers as it lands (main-sidebar-search.tsx). */
  const filterRows = (rows: SessionInfo[]) =>
    searching ? rows.filter((s) => matchesSessionQuery(s, searchQuery)) : rows;

  /**
   * Time mode's loaded rows, through the search. Deliberately NOT memoized — the bucket
   * boundary is `Date.now()`, and a memo would freeze it at its last dependency change; the
   * compact relative timestamps rendered beside these rows are recomputed every render for
   * exactly the same reason. Null outside time mode, so no other mode pays for the pass.
   */
  const timeRows = groupMode === "time" ? filterRows(sessions) : null;

  /** Agents holding active rows anywhere in this Project — time mode's fetch fan-out (the counts are kept in step locally, so they cover freshly added rows too). */
  const projectActiveAgents = [...countsByAgent]
    .filter(([, counts]) => counts.active > 0)
    .map(([agentId]) => agentId);

  /**
   * Time mode's rows, cut at the list's watermark BEFORE bucketing. Every Agent (on every
   * machine) pages its own stream, so only the rows above the most recent cursor that still
   * has more are a true prefix of the Project's activity order; the rows below it stay in
   * memory until "load more" lowers it. That is what makes the list grow only at its bottom —
   * a fetched page can no longer land rows in "Last day" above an "Earlier" the user is
   * reading. A search sees every loaded row (a hidden match would read as no match), and the
   * open conversation always shows.
   */
  const timeVisible =
    timeRows === null
      ? []
      : cutAtWatermark(
          timeRows,
          searching ? null : activityWatermarkFor(projectActiveAgents),
          keepsRow,
        );
  const timeGroups = timeRows === null ? [] : groupSessionsByTime(timeVisible, Date.now(), placeOf);

  /** Agents with an unfetched page left; the whole-list "More" of time mode pages all of them at once. */
  const timeMoreAgents = projectActiveAgents.filter((id) => hasMoreFor(id));
  return {
    ...scope,
    toggleGroup,
    togglePin,
    toggleSessionPin,
    setSortMode,
    searching,
    effectiveSortMode,
    filterRows,
    timeRows,
    projectActiveAgents,
    timeVisible,
    timeGroups,
    timeMoreAgents,
  };
}
