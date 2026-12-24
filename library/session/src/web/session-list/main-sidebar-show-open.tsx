import { useEffect, useLayoutEffect, useRef } from "react";
import type { LaidOutSession } from "@prismshadow/penguin-web/internal";
import {
  groupSessionsByTime,
  machineForSession,
  workspaceGroupKey,
} from "@prismshadow/penguin-web/internal";

import type { useMainSidebarOpenSession } from "./main-sidebar-open-session";
import { bringIntoView } from "./bring-into-view";

/** A list moved by hand this shortly before a conversation opens is still being moved. */
const STILL_MOVING_MS = 600;

/**
 * Shows where the open conversation is: when it changes by anything but a click on its row (the
 * search, a link, a new conversation), its folder opens and its row comes into view. A list the
 * reader is moving, or has moved since, stays where they have it, and so does one they deleted the
 * open conversation from: the next one opened by itself. At the start only the scrolling happens: a
 * folder found closed is one the reader closed.
 */
export function useMainSidebarShowOpen(scope: ReturnType<typeof useMainSidebarOpenSession>) {
  const {
    rootRef,
    sessions,
    placeOf,
    isDeleted,
    activeSessionId,
    groupMode,
    searching,
    collapsedGroups,
    toggleGroup,
    setBroughtIn,
    clickedRowRef,
    heldRef,
  } = scope;
  /** The conversation whose row is still to be shown: it may not be loaded or drawn yet. */
  const wanted = useRef<{ id: string; unfold: boolean; since: number } | null>(null);
  const atStart = useRef(activeSessionId);
  const open = useRef(activeSessionId);
  const movedAt = useRef(-Infinity);
  const arriving = useRef(true);
  // As this render begins: the list may come back with it.
  const away = rootRef.current?.closest('[data-sidebar="collapsed"]') != null;

  useEffect(() => {
    const root = rootRef.current;
    if (root === null) return;
    const moved = (e: Event) => {
      const list = (e.target as Element).closest('[data-slot="sidebar-content"]');
      // A press on the list itself, not on something in it, is one on its scrollbar.
      if (list === null || (e.type === "pointerdown" && e.target !== list)) return;
      movedAt.current = performance.now();
    };
    const kinds = ["wheel", "touchmove", "pointerdown"];
    for (const kind of kinds) root.addEventListener(kind, moved, { passive: true });
    return () => {
      for (const kind of kinds) root.removeEventListener(kind, moved);
    };
  }, [rootRef]);

  useLayoutEffect(() => {
    const clicked = clickedRowRef.current === activeSessionId;
    clickedRowRef.current = null;
    const unfold = atStart.current !== activeSessionId;
    if (unfold) atStart.current = null;
    wanted.current = null;
    const deleted = open.current !== null && isDeleted(open.current);
    open.current = activeSessionId;
    if (activeSessionId === null || clicked) return;
    setBroughtIn(activeSessionId);
    if (deleted) return;
    wanted.current = { id: activeSessionId, unfold, since: performance.now() };
  }, [activeSessionId, clickedRowRef, setBroughtIn, isDeleted]);

  // Every render until the list holds it: a page or the conversation's own read brings it.
  useLayoutEffect(() => {
    const first = arriving.current || away;
    arriving.current = false;
    const want = wanted.current;
    if (want === null || searching) return;
    const session = sessions.find((s) => s.sessionId === want.id);
    if (session === undefined) return;
    const group = groupKeyOf(session, groupMode, placeOf);
    if (collapsedGroups.has(group)) {
      if (want.unfold) toggleGroup(group);
      else wanted.current = null;
      return;
    }
    wanted.current = null;
    const row = `[data-session-id="${CSS.escape(want.id)}"]`;
    bringIntoView(
      () => rootRef.current?.querySelector<HTMLElement>(row) ?? null,
      () => open.current !== want.id || movedAt.current > want.since - STILL_MOVING_MS,
      { arriving: first, keep: () => heldRef.current?.hold() },
    );
  });
  return scope;
}

/** The key of the group a conversation stands in. */
function groupKeyOf(
  session: LaidOutSession,
  mode: "workspace" | "agent" | "time",
  usedAt: (s: LaidOutSession) => string,
): string {
  if (mode === "agent") return session.agentId;
  if (mode === "time") return groupSessionsByTime([session], Date.now(), usedAt)[0]!.key;
  return workspaceGroupKey(session.workspace, machineForSession(session.sessionId));
}
