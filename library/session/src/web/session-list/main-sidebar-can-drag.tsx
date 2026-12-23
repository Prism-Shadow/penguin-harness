import { useEffect, useState, type ReactNode } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { loadPinnedSessions } from "./pinned-sessions";
import { loadWorkspaceRegistry } from "./workspace-registry";
import {
  DRAG_POINTER_QUERY,
  loadGroupSet,
  loadSessionOrder,
} from "@prismshadow/penguin-web/internal";
import { loadGroupOrder } from "./group-order";
import { useDraftSessions, type DraftSessionEntry } from "../chat";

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
    setPinnedSessions,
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
  const keepsRow = (s: SessionInfo) => s.sessionId === activeSessionId || s.sessionId === broughtIn;
  /** A folder just added, to be scrolled to once it is drawn. */
  const [shownGroup, setShownGroup] = useState<string | null>(null);
  // Reset the Project's persisted groups before its first commit, not in an effect.
  const [setsFor, setSetsFor] = useState(currentProjectId);
  if (setsFor !== currentProjectId) {
    setSetsFor(currentProjectId);
    setCollapsedGroups(loadGroupSet(collapseStoreKey));
    setPinnedGroups(loadGroupSet(pinStoreKey));
    setPinnedSessions(loadPinnedSessions(currentProjectId));
    setSessionOrder(loadSessionOrder(currentProjectId, groupMode));
    setGroupOrder(loadGroupOrder(currentProjectId, groupMode));
    setRegisteredWorkspaces(loadWorkspaceRegistry(currentProjectId));
    // The other Project's groups are gone, and so is any meaning their reveal state had.
    setOpenLists(new Set());
    setUnreadLists(new Set());
  }
  /** Session pending delete confirmation (null = none). */
  const [deletingSession, setDeletingSession] = useState<SessionInfo | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  /** Parked draft conversation pending delete confirmation (null = none). */
  const [deletingDraft, setDeletingDraft] = useState<DraftSessionEntry | null>(null);
  /** Parked draft conversations of this user × Project, newest first (reactive module store). */
  const draftEntries = useDraftSessions(user?.userId ?? null, currentProjectId);
  /** Session currently being renamed (null = none) and the title being typed. */
  const [renamingSession, setRenamingSession] = useState<SessionInfo | null>(null);
  const [renameText, setRenameText] = useState("");
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<ReactNode>(null);
  /** Session whose messaging-binding dialog is open (null = none). */
  const [messagingSession, setMessagingSession] = useState<SessionInfo | null>(null);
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
    deletingSession,
    setDeletingSession,
    deletingBusy,
    setDeletingBusy,
    deletingDraft,
    setDeletingDraft,
    draftEntries,
    renamingSession,
    setRenamingSession,
    renameText,
    setRenameText,
    renameBusy,
    setRenameBusy,
    renameError,
    setRenameError,
    messagingSession,
    setMessagingSession,
  };
}
