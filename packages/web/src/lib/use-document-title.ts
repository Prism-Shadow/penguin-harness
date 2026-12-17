/**
 * Sync the browser tab title (document.title): "{title} · PenguinHarness" when a page title is
 * set, falling back to the app name otherwise.
 *
 * Two sources, so every page has a title without each one having to call for it
 * (p4-r1-a11y-015):
 *
 * - The router names every shell page that has a name in the page table (`useRouteTitle`, from
 *   its contribution's `title` / `titleZh`): App Center, Task Manager…
 * - A page that knows better says so at the top level of its component (`useDocumentTitle`): an
 *   Agent's name, a Session title delivered via a `session_title` event, a company's page. It wins
 *   over the route's name while it is mounted and has a title.
 *
 * Only the focused pane sets the title. The order the effects run in does not matter: each call
 * registers an entry, and the title is worked out from all of them.
 */
import { useEffect, useRef } from "react";
import { S } from "./strings";

import { usePaneFocus } from "./page-focus";

/** 0: a route's name from the page table; 1: a page's own title. */
type Level = 0 | 1;
const entries = new Map<object, { title: string; level: Level }>();

function apply(): void {
  if (typeof document === "undefined") return;
  let route: string | undefined;
  let page: string | undefined;
  // The last entry of each level wins: the most recently mounted or changed one.
  for (const { title, level } of entries.values()) {
    if (level === 1) page = title;
    else route = title;
  }
  const title = page ?? route;
  document.title = title ? `${title} · ${S.appName}` : S.appName;
}

function useTitleEntry(title: string | null | undefined, level: Level): void {
  const focused = usePaneFocus();
  const key = useRef<object>({}).current;
  useEffect(() => {
    if (!focused || !title) {
      // A focused page with no title yet still settles the tab on the route's name or the app's.
      if (focused) apply();
      return;
    }
    entries.delete(key);
    entries.set(key, { title, level });
    apply();
    return () => {
      entries.delete(key);
      apply();
    };
  }, [title, focused, level, key]);
}

/** A page's own title. Wins over the route's name while it is set. */
export function useDocumentTitle(title: string | null | undefined): void {
  useTitleEntry(title, 1);
}

/** The name the page table gives a route: the title a page falls back to (web-app/router.tsx). */
export function useRouteTitle(title: string | null | undefined): void {
  useTitleEntry(title, 0);
}
