import { pageSessionId, type OpenPage } from "@prismshadow/penguin-web/internal";

/**
 * The pages `PageArea` mounts, in their order. Apps and the other pages stay; of the conversations
 * only what is on screen and those still `lingering` behind it, so memory and the document don't
 * grow with every conversation visited. One come back to is rebuilt from what the stores keep.
 */
export function selectMountedPages(
  pages: readonly OpenPage[],
  layout: { visible: readonly string[]; focus: string | null; recent: readonly string[] },
  currentId: string | null,
  lingering: readonly string[] = [],
): OpenPage[] {
  const sessions = pages.filter((page) => page.kind === "session").map((page) => page.id);
  const isSession = (id: string | null): id is string => id !== null && sessions.includes(id);
  const kept = [...layout.visible, currentId, layout.focus].filter(isSession);
  // None is on screen (an app is): the one used last.
  if (kept.length === 0) kept.push(layout.recent.find(isSession) ?? sessions.at(-1) ?? "");
  return pages.filter(
    (page) => page.kind !== "session" || kept.includes(page.id) || lingering.includes(page.id),
  );
}

/**
 * Whether a page stays as it is when the Project's config file can be read again: a conversation
 * someone may be reading, and an app at work. A draft starts over, since what it starts with comes
 * from that file.
 */
export const staysOpen = (page: OpenPage): boolean =>
  page.kind === "window" || (page.kind === "session" && pageSessionId(page) !== "new");
