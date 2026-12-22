import { useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import { machineForSession, workspaceGroupKey } from "@prismshadow/penguin-web/internal";

import type { useMainSidebarSearchOpen } from "./main-sidebar-search-open";
import { watchHand, type ListHand } from "./list-hand";
import { NOTHING_SETTLED, settleRows } from "./settle-rows";

/**
 * Keeps every row where the reader reaches for it (settle-rows.ts says where that is): from here
 * on the list has the conversations without those that wait, their counts included, and `placeOf`
 * is the last use it orders them by, and `moving` the rows that are to change place or just did.
 */
export function useMainSidebarSettledRows(scope: ReturnType<typeof useMainSidebarSearchOpen>) {
  const { sessions, byAgent, countsByAgent, workspaceCountsByAgent, activeSessionId, rootRef } =
    scope;
  const projectId = scope.currentProjectId;

  const hand = useRef<ListHand | null>(null);
  const due = useRef(false);
  const [, settle] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    if (rootRef.current === null) return;
    // Nothing to put in order, nothing to render.
    const watched = watchHand(rootRef.current, () => due.current && settle());
    hand.current = watched;
    return () => {
      hand.current = null;
      watched.stop();
    };
  }, [rootRef]);

  const [last, setLast] = useState({ projectId, rows: NOTHING_SETTLED });
  const before = last.projectId === projectId ? last.rows : NOTHING_SETTLED;
  const rows = settleRows(sessions, before, hand.current?.on === true, activeSessionId);
  // Set while rendering, so no frame shows a row anywhere but in its place.
  if (last.projectId !== projectId || last.rows !== rows) setLast({ projectId, rows });
  useEffect(() => {
    due.current = rows.due;
    // The hand may have gone between the render and here.
    if (rows.due && hand.current?.on !== true) settle();
  }, [rows]);

  const { places, waiting, moving } = rows;
  const placeOf = (s: SessionInfo) => places.get(s.sessionId) ?? s.lastActiveAt;
  const shown = useMemo(() => {
    if (waiting.size === 0) return { sessions, byAgent, countsByAgent, workspaceCountsByAgent };
    const here = (s: SessionInfo) => !waiting.has(s.sessionId);
    const counts = new Map(countsByAgent);
    const inFolders = new Map(workspaceCountsByAgent);
    for (const s of sessions) {
      if (here(s)) continue;
      const total = counts.get(s.agentId);
      if (total) counts.set(s.agentId, { ...total, active: Math.max(0, total.active - 1) });
      const folders = inFolders.get(s.agentId);
      const key = workspaceGroupKey(s.workspace, machineForSession(s.sessionId));
      const folder = folders?.[key];
      if (folder)
        inFolders.set(s.agentId, {
          ...folders,
          [key]: { ...folder, active: Math.max(0, folder.active - 1) },
        });
    }
    return {
      sessions: sessions.filter(here),
      byAgent: new Map([...byAgent].map(([agentId, own]) => [agentId, own.filter(here)])),
      countsByAgent: counts,
      workspaceCountsByAgent: inFolders,
    };
  }, [waiting, sessions, byAgent, countsByAgent, workspaceCountsByAgent]);

  return { ...scope, ...shown, placeOf, moving };
}
