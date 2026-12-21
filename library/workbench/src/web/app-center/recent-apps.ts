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
 */
import { useCallback, useState } from "react";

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
): { recent: string[]; record: (key: string) => void } {
  const key = userId !== null && projectId !== null ? storageKey(userId, projectId) : null;
  const [held, setHeld] = useState(() => ({ key, list: readRecent(key) }));
  // Another account or Project reads its own list.
  const current = held.key === key ? held : { key, list: readRecent(key) };
  if (current !== held) setHeld(current);
  const record = useCallback(
    (app: string) => {
      if (key === null) return;
      const next = withRecent(readRecent(key), app);
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Storage refused: the row still follows in this page.
      }
      setHeld((prev) =>
        prev.key === key &&
        prev.list.length === next.length &&
        prev.list.every((item, i) => item === next[i])
          ? prev
          : { key, list: next },
      );
    },
    [key],
  );
  return { recent: current.list, record };
}
