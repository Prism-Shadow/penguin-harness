import { useEffect, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";

import type { useMainSidebarSearchOpen } from "./main-sidebar-search-open";
import { NONE_GONE, broughtHere, heldRows } from "./held-list";
import type { HeldPlace } from "./hold-place";
import { watchHand, type ListHand } from "./list-hand";
import { NOTHING_SETTLED, settleRows } from "./settle-rows";

/**
 * Keeps every row where the reader reaches for it. While they have a hand on the list
 * (list-hand.ts) it stays the one that was there: its conversations, their counts and what of them
 * is loaded, all of one moment, so nothing that happens elsewhere adds, removes or moves a row.
 * Only what the reader does themselves changes it: one they archive or delete leaves, and more rows
 * they ask for, a conversation they start or each letter of a search bring the list as it is by
 * then. It catches up when the hand is gone.
 *
 * From here on the scope has that list. `placeOf` is the last use it orders conversations by
 * (settle-rows.ts), `gone` the ones that were archived or deleted meanwhile.
 */
export function useMainSidebarSettledRows(scope: ReturnType<typeof useMainSidebarSearchOpen>) {
  const { allSessions, isDeleted, activeSessionId, rootRef, searchQuery } = scope;
  const projectId = scope.currentProjectId;
  const { sessions, byAgent, countsByAgent, workspaceCountsByAgent } = scope;
  const { workspaceLatestActiveByAgent, hasMoreFor, activityWatermarkFor, isLoadedFor } = scope;
  const now = useMemo(
    () => ({
      sessions,
      byAgent,
      countsByAgent,
      workspaceCountsByAgent,
      workspaceLatestActiveByAgent,
      hasMoreFor,
      activityWatermarkFor,
      isLoadedFor,
    }),
    [
      sessions,
      byAgent,
      countsByAgent,
      workspaceCountsByAgent,
      workspaceLatestActiveByAgent,
      hasMoreFor,
      activityWatermarkFor,
      isLoadedFor,
    ],
  );

  const hand = useRef<ListHand | null>(null);
  /** Lets go of the place the list keeps for a second click (sticky-heads.tsx). */
  const letGoRef = useRef<HeldPlace["letGo"] | null>(null);
  /** Whether the list is waiting for rows it asked for (main-sidebar-fetch-scope.tsx). */
  const askedRef = useRef(false);
  /** The conversations the reader archived, deleted or brought back here. */
  const mineRef = useRef(new Set<string>());
  /** The list on screen. */
  const shown = useRef({ projectId, query: searchQuery, list: now, places: NOTHING_SETTLED });
  const behind = useRef(false);
  const [, catchUp] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (rootRef.current === null) return;
    const watched = watchHand(rootRef.current, () => {
      letGoRef.current?.(() => !watched.on);
      // Nothing to catch up with, nothing to render.
      if (behind.current) catchUp();
    });
    hand.current = watched;
    return () => {
      hand.current = null;
      watched.stop();
    };
  }, [rootRef]);

  const last = shown.current;
  const held =
    hand.current?.on === true &&
    !askedRef.current &&
    last.projectId === projectId &&
    last.query === searchQuery &&
    last.list.sessions.length > 0 &&
    !broughtHere(last.list, now, mineRef.current, activeSessionId);
  const list = held ? last.list : now;
  const current = useMemo(
    () =>
      list === now
        ? { ...now, gone: NONE_GONE }
        : heldRows(list, allSessions, isDeleted, mineRef.current),
    [list, now, allSessions, isDeleted],
  );
  const before = last.projectId === projectId ? last.places : NOTHING_SETTLED;
  const places = settleRows(current.sessions, before, held);
  useLayoutEffect(() => {
    shown.current = { projectId, query: searchQuery, list, places };
    behind.current = held && list !== now;
  });
  useEffect(() => {
    // The hand may have gone between the render and here.
    if (behind.current && hand.current?.on !== true) catchUp();
  });

  const placeOf = (s: SessionInfo) => places.get(s.sessionId) ?? s.lastActiveAt;
  return { ...scope, ...list, ...current, placeOf, askedRef, mineRef, letGoRef };
}
