import { useEffect, useState } from "react";
import type { LaidOutSession } from "@prismshadow/penguin-web/internal";
import { loadWorkspaceRegistry } from "./workspace-registry";
import {
  DRAG_POINTER_QUERY,
  loadGroupSet,
  loadSessionOrder,
} from "@prismshadow/penguin-web/internal";
import { loadGroupOrder } from "./group-order";
import { useArrivedDrafts, useDraftSessions, type DraftSessionEntry } from "../chat";

import type { useMainSidebarSearch } from "./main-sidebar-search";

/** Consecutive live main statements 58..76, called once in original hook order. */
export function useMainSidebarCanDrag(scope: ReturnType<typeof useMainSidebarSearch>) {
  const {
    user,
    activeSessionId,
    currentProjectId,
    collapseStoreKey,
    pinStoreKey,
    groupMode,
    setCollapsedGroups,
    setPinnedGroups,
    setSessionOrder,
    setGroupOrder,
    setRegisteredWorkspaces,
  } = scope;

  /**
   * Whether a pointer that can drag is present (the outline rail's HOVER_QUERY idiom).
   * HTML5 drag-and-drop never fires from touch, and the sort mode is one GLOBAL
   * preference: offering 手动排序 in the mobile drawer would freeze that list in an
   * order the phone has no gesture to change — and flip the desktop too. The option is
   * hidden there; an already-stored "manual" degrades to recency on such a device.
   */
  const [canDrag, setCanDrag] = useState(() => window.matchMedia(DRAG_POINTER_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(DRAG_POINTER_QUERY);
    const onChange = (e: MediaQueryListEvent) => setCanDrag(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  /** Row being dragged (manual sort only) and the current drop hint (target row + which edge). */
  const [dragSession, setDragSession] = useState<{ scope: string; id: string } | null>(null);
  const [dropHint, setDropHint] = useState<{ id: string; after: boolean } | null>(null);
  /** Group header being dragged (its key) and the current group drop hint (target group + which edge). */
  const [dragGroup, setDragGroup] = useState<string | null>(null);
  const [groupDropHint, setGroupDropHint] = useState<{ key: string; after: boolean } | null>(null);
  /** Lists with a fetch in flight, by list key (a group's, or time mode's): the reveal row disables and reads "loading". */
  const [pendingLoads, setPendingLoads] = useState<ReadonlySet<string>>(new Set());
  /** The lists opened to their end by their reveal row, by list key; the others show their first page (revealPlan). */
  const [openLists, setOpenLists] = useState<ReadonlySet<string>>(new Set());
  /** The opened lists whose rest a server did not answer for: their reveal row says so and asks again. */
  const [unreadLists, setUnreadLists] = useState<ReadonlySet<string>>(new Set());
  /**
   * The conversation last opened from outside the list. It keeps its row past its list's first
   * page while others are opened by a click, so no row moves under the pointer.
   */
  const [broughtIn, setBroughtIn] = useState(activeSessionId);
  /** Whether a row past its list's first page is shown all the same: the open conversation's is. */
  const keepsRow = (s: LaidOutSession) =>
    s.sessionId === activeSessionId || s.sessionId === broughtIn;
  /** A folder just added, to be scrolled to once it is drawn. */
  const [shownGroup, setShownGroup] = useState<string | null>(null);
  // Reset the Project's persisted groups before its first commit, not in an effect.
  const [setsFor, setSetsFor] = useState(currentProjectId);
  if (setsFor !== currentProjectId) {
    setSetsFor(currentProjectId);
    setCollapsedGroups(loadGroupSet(collapseStoreKey));
    setPinnedGroups(loadGroupSet(pinStoreKey));
    setSessionOrder(loadSessionOrder(currentProjectId, groupMode));
    setGroupOrder(loadGroupOrder(currentProjectId, groupMode));
    setRegisteredWorkspaces(loadWorkspaceRegistry(currentProjectId));
    // The other Project's groups are gone, and so is any meaning their reveal state had.
    setOpenLists(new Set());
    setUnreadLists(new Set());
  }
  /** Parked draft conversation pending delete confirmation (null = none). */
  const [deletingDraft, setDeletingDraft] = useState<DraftSessionEntry | null>(null);
  /** Parked draft conversations of this user × Project, newest first (reactive module store). */
  const draftEntries = useDraftSessions(user?.userId ?? null, currentProjectId);
  useArrivedDrafts(user?.userId ?? null, currentProjectId, draftEntries, activeSessionId);
  return {
    ...scope,
    canDrag,
    setCanDrag,
    dragSession,
    setDragSession,
    dropHint,
    setDropHint,
    dragGroup,
    setDragGroup,
    groupDropHint,
    setGroupDropHint,
    pendingLoads,
    setPendingLoads,
    openLists,
    setOpenLists,
    unreadLists,
    setUnreadLists,
    setBroughtIn,
    keepsRow,
    shownGroup,
    setShownGroup,
    deletingDraft,
    setDeletingDraft,
    draftEntries,
  };
}
