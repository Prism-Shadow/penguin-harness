import { pageSessionId, type OpenPage } from "@prismshadow/penguin-web/internal";

/**
 * Maximum number of `kind === "session"` pages kept mounted at rest in `PageArea`.
 *
 * Keeping only the active session mounted at rest (while retaining an outgoing session during its
 * brief `SLOT_FADE` exit transition via `lingeringSessionId`) keeps V8 heap and DOM size bounded
 * at `main` parity regardless of how many sessions the user visits. Evicted sessions restore
 * their full UI state (composer draft, message-anchored scroll & follow, expanded blocks, open
 * panel focus, Files view) from the in-memory stores and reuse parked stream controllers on reopen.
 */
export const MAX_MOUNTED_SESSIONS = 1;

export interface MountedPageLayoutSlice {
  visible: readonly string[];
  focus: string | null;
  recent: readonly string[];
}

/**
 * Selects which pages `PageArea` mounts while preserving their original order so React sibling
 * keys never reorder.
 *
 * Non-session pages (running apps, system pages, catalog, workbenches) are always retained.
 * Session pages keep every currently visible/focused session plus any `lingeringSessionId`
 * finishing its exit fade, then fill up to `maxSessions` in `layout.recent` MRU order.
 */
export function selectMountedPages(
  pages: readonly OpenPage[],
  layout: MountedPageLayoutSlice,
  currentId: string | null,
  maxSessions: number = MAX_MOUNTED_SESSIONS,
  lingeringSessionIds: string | readonly string[] | ReadonlySet<string> | null = null,
): OpenPage[] {
  const sessionIds = new Set<string>();
  for (const page of pages) {
    if (page.kind === "session") sessionIds.add(page.id);
  }

  const keptSessions = new Set<string>();
  for (const id of layout.visible) {
    if (sessionIds.has(id)) keptSessions.add(id);
  }
  if (currentId !== null && sessionIds.has(currentId)) keptSessions.add(currentId);
  if (layout.focus !== null && sessionIds.has(layout.focus)) keptSessions.add(layout.focus);

  for (const id of layout.recent) {
    if (keptSessions.size >= maxSessions) break;
    if (sessionIds.has(id)) keptSessions.add(id);
  }

  if (keptSessions.size < maxSessions) {
    for (let i = pages.length - 1; i >= 0 && keptSessions.size < maxSessions; i -= 1) {
      const page = pages[i]!;
      if (page.kind === "session") keptSessions.add(page.id);
    }
  }

  // Keep outgoing sessions mounted only while each slot's SLOT_FADE exit opacity transition plays.
  if (typeof lingeringSessionIds === "string") {
    if (sessionIds.has(lingeringSessionIds)) keptSessions.add(lingeringSessionIds);
  } else if (lingeringSessionIds !== null) {
    for (const id of lingeringSessionIds) {
      if (sessionIds.has(id)) keptSessions.add(id);
    }
  }

  if (keptSessions.size === sessionIds.size) return [...pages];
  return pages.filter((page) => page.kind !== "session" || keptSessions.has(page.id));
}

/**
 * Whether a page stays as it is when the Project's config file can be read again: a conversation
 * someone may be reading, and an app at work. A draft starts over, since what it starts with comes
 * from that file.
 */
export const staysOpen = (page: OpenPage): boolean =>
  page.kind === "window" || (page.kind === "session" && pageSessionId(page) !== "new");
