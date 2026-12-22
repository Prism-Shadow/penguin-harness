import { useEffect, useLayoutEffect, useRef } from "react";
import { SIDEBAR_PAGE_SIZE, cutAtWatermark } from "@prismshadow/penguin-web/internal";
import type { useMainSidebarShownDrafts } from "./main-sidebar-shown-drafts";

/** Consecutive live main statements 113..115, called once in original hook order. */
export function useMainSidebarFetchScope(scope: ReturnType<typeof useMainSidebarShownDrafts>) {
  const {
    isLoadedFor,
    activityWatermarkFor,
    loadGroups,
    loadRestFor,
    groupMode,
    collapsedGroups,
    pendingLoads,
    setPendingLoads,
    setUnreadLists,
    workspaceGroupCounts,
    orderedWorkspaceGroups,
    searching,
    searchAsking,
    askingMachineIds,
    machineIds,
    currentProjectId,
    loading,
    askedRef,
  } = scope;

  /**
   * The server stream a group's fetches walk: its own, under Workspace grouping, or the
   * Agent's whole one otherwise. Only Workspace groups need their own — an Agent group IS
   * the whole stream, and a time bucket is cut from rows that are already loaded, so it
   * fetches nothing of its own at all.
   *
   * This is what makes the groups independent. Sharing one per-Agent cursor meant a group's
   * fetch consumed the page its siblings were about to read: their rows appeared, their
   * reveal counts moved, and the group that asked could grow by less than a page — or by
   * nothing at all.
   */
  const fetchScope = (groupKey: string): string | undefined =>
    groupMode === "workspace" ? groupKey : undefined;

  /** Marks lists as being read (`on`) or as done with it. */
  const markPending = (keys: readonly string[], on: boolean) =>
    setPendingLoads((prev) => {
      const next = new Set(prev);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });

  /**
   * Reads a list's streams to their end. The reveal row says it is loading while the server is
   * asked, and says so when it did not answer. With every row already in memory it asks nothing,
   * and the streams are still kept whole through the next reload.
   */
  const loadRest = (listKey: string, agentIds: string[], canFetch: boolean) => {
    setUnreadLists((prev) => {
      if (!prev.has(listKey)) return prev;
      const next = new Set(prev);
      next.delete(listKey);
      return next;
    });
    if (canFetch) markPending([listKey], true);
    void loadRestFor(agentIds, fetchScope(listKey))
      .then((answered) => {
        if (!answered) setUnreadLists((prev) => new Set(prev).add(listKey));
      })
      .finally(() => {
        if (canFetch) markPending([listKey], false);
      });
  };

  /**
   * Workspace mode: give every open folder its own first page. The initial load reads
   * the Agent's whole stream, which is one stream cut by Workspace — it fills the groups
   * unevenly, so a group can come up with two rows while the neighbour it shares an Agent
   * with got eight. Any group left short of a full first page (or of its own total, if that
   * is smaller) asks for one down its own stream, once: the scoped pair is loaded from then
   * on and this is inert.
   *
   * The folders ask together, in one request (loadGroups), however many there are, so their
   * rows land in one update. A closed folder asks when it opens. A search is left alone: it has
   * its own request.
   *
   * The ask is marked in flight like an opened list's (pendingLoads), for two reasons: a group
   * the counts know but no page has loaded rows of starts out empty, and its body must read
   * as loading rather than as having no conversations; and the marker is what keeps this
   * effect from asking twice — every landed page changes the group list and re-runs it, and
   * an in-flight pair is still unloaded, so a second request would start its cursor over and
   * the group would later skip a page.
   */
  useEffect(() => {
    if (groupMode !== "workspace" || searching) return;
    const asks: { agentIds: string[]; workspaceGroup: string }[] = [];
    for (const group of orderedWorkspaceGroups) {
      if (collapsedGroups.has(group.key) || pendingLoads.has(group.key)) continue;
      const counts = workspaceGroupCounts.get(group.key);
      const total = counts?.totals.active ?? 0;
      const agents = [
        ...new Set([...(counts?.agents.active ?? []), ...group.sessions.map((s) => s.agentId)]),
      ];
      // Counts not in yet (0): nothing is known to be missing, so nothing is asked for. What
      // the group SHOWS is what a first page has to fill: rows in memory below its watermark
      // (another Agent's stream reached further) are not on screen.
      const loaded = cutAtWatermark(group.sessions, activityWatermarkFor(agents, group.key)).length;
      if (loaded >= Math.min(SIDEBAR_PAGE_SIZE, total)) continue;
      const unloaded = agents.filter((id) => !isLoadedFor(id, group.key));
      if (unloaded.length > 0) asks.push({ agentIds: unloaded, workspaceGroup: group.key });
    }
    if (asks.length === 0) return;
    const keys = asks.map((ask) => ask.workspaceGroup);
    markPending(keys, true);
    void loadGroups(asks).finally(() => markPending(keys, false));
  }, [
    groupMode,
    searching,
    collapsedGroups,
    orderedWorkspaceGroups,
    workspaceGroupCounts,
    isLoadedFor,
    activityWatermarkFor,
    loadGroups,
    pendingLoads,
  ]);
  // Known before the rows land. What the reader asked for comes in at once, under the pointer too:
  // more of a list, what a search finds, and the first answer of a machine.
  const heardFrom = useRef(new Set<string>());
  useLayoutEffect(() => {
    const keyOf = (machineId: string) => `${currentProjectId}\0${machineId}`;
    askedRef.current =
      pendingLoads.size > 0 ||
      searchAsking ||
      askingMachineIds.some((id) => !heardFrom.current.has(keyOf(id)));
    if (loading) return;
    for (const id of machineIds)
      if (!askingMachineIds.includes(id)) heardFrom.current.add(keyOf(id));
  });
  return { ...scope, fetchScope, loadRest };
}
