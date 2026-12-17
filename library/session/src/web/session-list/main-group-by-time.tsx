import {
  S,
  SIDEBAR_PAGE_SIZE,
  TIME_LIST_KEY,
  sectionWindow,
} from "@prismshadow/penguin-web/internal";
import { GroupBlock } from "./main-group-block";
import { ListNote, ListWaiting } from "./list-parts";
import { rowSet } from "./list-motion";

import type { MainSidebarState } from "./main-sidebar-controller";

export function renderMainGroupByTime(scope: MainSidebarState) {
  const {
    effectiveSortMode,
    loading,
    sessions,
    groupMode,
    collapsedGroups,
    pendingLoads,
    toggleGroup,
    searching,
    timeRows,
    timeGroups,
    timeMoreAgents,
    trackedLoadMore,
    renderGroupBody,
    orderRows,
    groupCaps,
    projectActiveAgents,
    countsByAgent,
    renderRows,
    renderRevealRows,
    showMore,
  } = scope;
  const renderTimeList = () => {
    const ordered = timeGroups.map((group) => orderRows(group.sessions));
    const timeWindow = sectionWindow({
      sections: timeGroups.map((group, i) => ({
        rows: ordered[i] ?? [],
        folded: collapsedGroups.has(group.key),
      })),
      cap: groupCaps.get(TIME_LIST_KEY) ?? SIDEBAR_PAGE_SIZE,
      total: projectActiveAgents.reduce((sum, id) => sum + (countsByAgent.get(id)?.active ?? 0), 0),
      fullyLoaded: projectActiveAgents.length > 0 && timeMoreAgents.length === 0,
    });
    const shown = searching ? ordered : timeWindow.rows;
    return (
      <>
        {timeGroups.map((group, i) => {
          const rows = shown[i];
          // Past the window's edge: not drawn, the reveal row below counts its rows.
          if (rows === null || rows === undefined) return null;
          const collapsed = !searching && collapsedGroups.has(group.key);
          /** Manual sort only: a drop commits the bucket's whole ordered partition, not the windowed slice. */
          const dragCtx =
            effectiveSortMode === "manual" && !searching
              ? { scope: group.key, fullRows: ordered[i] ?? [] }
              : undefined;
          return (
            // A time bucket is a plain label ("Today"), as the kit's session-list block groups by time.
            <GroupBlock
              key={group.key}
              open={!collapsed}
              onToggle={() => toggleGroup(group.key)}
              label={S.chat.timeGroups[group.bucket]}
              count={group.sessions.length}
            >
              {() => renderRows(rows, true, dragCtx)}
            </GroupBlock>
          );
        })}

        {/* Nothing loaded: "no conversations" only when the counts agree; rows the server
            counts but no page holds yet wait on the reveal row below instead. */}
        {timeGroups.length === 0 &&
          !searching &&
          (timeWindow.hidden === 0 ? (
            <ListNote>{S.chat.noSessions}</ListNote>
          ) : pendingLoads.has(TIME_LIST_KEY) ? (
            <ListWaiting rows={2} />
          ) : null)}

        {!searching &&
          renderRevealRows(
            TIME_LIST_KEY,
            timeWindow,
            () =>
              showMore(TIME_LIST_KEY, timeMoreAgents, {
                shown: timeWindow.shown,
                loaded: timeWindow.reachable,
                canFetch: timeMoreAgents.length > 0,
              }),
            // The groups drawn and their rows; a group folding moves it on its own collapse.
            timeGroups
              .map((group, i) => `${group.key}:${rowSet((shown[i] ?? []).map((s) => s.sessionId))}`)
              .join("\n"),
          )}
      </>
    );
  };
  return groupMode !== "time" || timeRows === null ? null : loading && sessions.length === 0 ? (
    <ListWaiting rows={5} />
  ) : (
    renderTimeList()
  );
}
