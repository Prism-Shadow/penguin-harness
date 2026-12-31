/**
 * The company sidebar's Temporary group lists a conversation once per visit: from the moment the
 * reader comes to it until they leave it. What they close meanwhile stays closed, over a reload
 * too, which runs no cleanup and so leaves the mark in the tab's `sessionStorage`.
 */
import { useEffect } from "react";

const KEY = "penguin.listedVisit";

try {
  const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  // Another address loaded in this tab: the visit is over.
  if (load?.type !== "reload") sessionStorage.removeItem(KEY);
} catch {
  // Blocked storage: a reload starts a visit.
}

/** Runs `list` once per visit of `sessionId`, null while that is not known or not for the list. */
export function useListedVisit(sessionId: string | null, list: () => void): void {
  useEffect(() => {
    // On the way to another conversation the workspace shows the last one for a moment first. The
    // page's own route still names that one, but the window's address does not.
    if (sessionId === null || !window.location.href.includes(sessionId)) return undefined;
    let listed = false;
    try {
      listed = sessionStorage.getItem(KEY) === sessionId;
      sessionStorage.setItem(KEY, sessionId);
    } catch {
      // As above.
    }
    if (!listed) list();
    return () => {
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        // As above.
      }
    };
    // The visit is the conversation entered, not its caches or its title.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);
}
