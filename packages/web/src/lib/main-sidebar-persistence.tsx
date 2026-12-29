import type { DragEvent as ReactDragEvent } from "react";
import { ICONS } from "@prismshadow/penguin-ui";

export const SESSION_DRAG_MIME = "application/x-penguin-session-id";

export const GROUP_DRAG_MIME = "application/x-penguin-group-key";

export const isGroupDrag = (e: ReactDragEvent): boolean =>
  e.dataTransfer.types.includes(GROUP_DRAG_MIME);

export const DRAG_POINTER_QUERY = "(hover: hover) and (pointer: fine)";

export const GROUP_ACTION_CLASS =
  "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-fg-subtle transition-colors duration-150 hover:bg-fg/7 hover:text-fg";

export const collapsedGroupsKey = (projectId: string) =>
  `penguin.sidebarCollapsedGroups.${projectId}`;

export const pinnedGroupsKey = (projectId: string) => `penguin.sidebarPinnedGroups.${projectId}`;

export function loadGroupSet(storageKey: string | null): ReadonlySet<string> {
  if (!storageKey) return new Set();
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return new Set(
      Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [],
    );
  } catch {
    return new Set();
  }
}

/**
 * `stored` with what turned `was` into `now`. All windows of a browser share one stored set, and
 * each writes only what it changed: what another window did meanwhile stays.
 */
export function withChange(
  stored: ReadonlySet<string>,
  was: ReadonlySet<string>,
  now: ReadonlySet<string>,
): Set<string> {
  const next = new Set(stored);
  for (const id of now) if (!was.has(id)) next.add(id);
  for (const id of was) if (!now.has(id)) next.delete(id);
  return next;
}

/** Stores what changed of a set of groups (withChange). */
export function saveGroupSet(
  storageKey: string | null,
  was: ReadonlySet<string>,
  now: ReadonlySet<string>,
): void {
  if (!storageKey) return;
  try {
    const next = withChange(loadGroupSet(storageKey), was, now);
    localStorage.setItem(storageKey, JSON.stringify([...next]));
  } catch {
    /* best-effort persistence (quota/private mode) */
  }
}

export const DRAFTS_GROUP_KEY = "\0drafts";

export const NEW_CHAT_ICON = ICONS.penLine;
