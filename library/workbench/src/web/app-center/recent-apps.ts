/**
 * The App Center's "Recently used" row: the apps the viewer opened last, newest first, at most
 * {@link RECENT_MAX}, each named by its layout key (`<agentId>/<workbenchId>`, after
 * `<machineId>:` for a machine's).
 *
 * The list is this browser's, per account and Project, in `localStorage`
 * (`penguin.appCenterRecent.<userId>\0<projectId>`, an install-scoped key: lib/install-scope.ts),
 * never the account's App Center arrangement, whose stored shape stays as it is. Opening an app
 * puts it first and drops its earlier place; a key the grid no longer lists is skipped when the
 * row is drawn, not deleted, so an app that comes back (a machine reconnecting) returns to its
 * place.
 *
 * An app is recorded as it opens, and the row follows once its page is out of sight: opening the
 * first app adds the row, which would push every card down under the page's fade.
 */
import { useCallback, useLayoutEffect, useState } from "react";
import { usePageArrival } from "@prismshadow/penguin-web/internal";

/** How many apps the row holds: one row of the grid at its widest. */
export const RECENT_MAX = 8;

const PREFIX = "penguin.appCenterRecent.";

const storageKey = (userId: string, projectId: string) => `${PREFIX}${userId}\u0000${projectId}`;

/** The list after `key` was opened: first, once, and no longer than {@link RECENT_MAX}. */
export function withRecent(list: readonly string[], key: string): string[] {
  return [key, ...list.filter((k) => k !== key)].slice(0, RECENT_MAX);
}

function readRecent(key: string | null): string[] {
  if (key === null) return [];
  try {
    const parsed = JSON.parse(localStorage.getItem(key) ?? "[]") as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((k): k is string => typeof k === "string").slice(0, RECENT_MAX)
      : [];
  } catch {
    return [];
  }
}

/** The viewer's recent apps in this Project, and the way to record one opened. */
export function useRecentApps(
  userId: string | null,
  projectId: string | null,
  /** An app's window stands over the page: the list follows once it has gone. */
  covered = false,
): { recent: string[]; record: (key: string) => void } {
  const key = userId !== null && projectId !== null ? storageKey(userId, projectId) : null;
  const [held, setHeld] = useState(() => ({ key, list: readRecent(key) }));
  // Another account or Project reads its own list.
  const current = held.key === key ? held : { key, list: readRecent(key) };
  if (current !== held) setHeld(current);
  const record = useCallback(
    (app: string) => {
      if (key === null) return;
      try {
        localStorage.setItem(key, JSON.stringify(withRecent(readRecent(key), app)));
      } catch {
        // Storage refused: nothing is remembered.
      }
    },
    [key],
  );
  const follow = useCallback(() => {
    const list = readRecent(key);
    setHeld((prev) =>
      prev.key === key && prev.list.join() === list.join() ? prev : { key, list },
    );
  }, [key]);
  // On its return, before the first frame; and once it is hidden (the page's `<Activity>` ends its
  // effects), so that the return finds the row drawn.
  const arrival = usePageArrival();
  useLayoutEffect(() => {
    if (!covered) follow();
  }, [follow, arrival, covered]);
  useLayoutEffect(() => follow, [follow]);
  return { recent: current.list, record };
}
