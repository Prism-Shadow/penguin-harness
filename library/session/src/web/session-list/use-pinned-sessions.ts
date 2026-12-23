/**
 * The pinned conversations every surface of this page shares: the sidebar orders its rows by
 * them, a menu elsewhere pins or unpins, and both follow. A Project's set is read from storage as
 * it is asked for, so it is also right after another page of the app wrote it; where storage
 * is blocked the set lives as long as the page.
 */
import { useSyncExternalStore } from "react";

import {
  loadPinnedSessions,
  pinnedSessionsKey,
  savePinnedSessions,
  togglePinnedSession,
} from "./pinned-sessions";

const NONE: ReadonlySet<string> = new Set();
/** Each Project's set as last read or written, with the stored text it stands for. */
const read = new Map<string, { text: string | null; pinned: ReadonlySet<string> }>();
const listeners = new Set<() => void>();

const storedText = (projectId: string): string | null => {
  try {
    return localStorage.getItem(pinnedSessionsKey(projectId));
  } catch {
    return null;
  }
};

/** A Project's pinned conversations now; the same set for as long as nothing changed them. */
export function pinnedSessionsOf(projectId: string | null): ReadonlySet<string> {
  if (projectId === null) return NONE;
  const text = storedText(projectId);
  const last = read.get(projectId);
  if (last !== undefined && last.text === text) return last.pinned;
  const pinned = loadPinnedSessions(projectId);
  read.set(projectId, { text, pinned });
  return pinned;
}

/** Replaces a Project's pinned conversations and tells everything that shows them. */
export function setPinnedSessions(projectId: string | null, pinned: ReadonlySet<string>): void {
  if (projectId === null || pinned === pinnedSessionsOf(projectId)) return;
  savePinnedSessions(projectId, pinned);
  read.set(projectId, { text: storedText(projectId), pinned });
  for (const listener of listeners) listener();
}

/** Pins the conversation, or takes its pin away. */
export function toggleSessionPin(projectId: string | null, sessionId: string): void {
  setPinnedSessions(projectId, togglePinnedSession(pinnedSessionsOf(projectId), sessionId));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** A Project's pinned conversations, kept in step with every surface that pins. */
export function usePinnedSessions(projectId: string | null): ReadonlySet<string> {
  return useSyncExternalStore(subscribe, () => pinnedSessionsOf(projectId));
}
