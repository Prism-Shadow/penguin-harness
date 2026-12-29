/**
 * The company sidebar's Temporary group lists a conversation once per visit: from the moment the
 * reader comes to it until they leave it, for another page or another conversation. What they close
 * meanwhile stays closed. A reload goes on with the visit, so the conversation that was listed for
 * it is kept in the tab (`sessionStorage`); one that had not loaded yet by then is still to come.
 */
import { useEffect, useRef } from "react";
import { usePageArrival } from "@prismshadow/penguin-web/internal";

const KEY = "penguin.listedVisit";

let listed = keptOverReload();
let onScreen: string | null = null;

/**
 * Whether an address names the conversation: its own page, or a page in one of its panels, which
 * takes the address while the conversation stays beside it.
 */
function names({ pathname, searchParams }: URL, sessionId: string | null): boolean {
  if (sessionId === null) return false;
  if (pathname.endsWith(`/chat/${sessionId}`)) return true;
  const tool = /\/session-tools\/[^/]+\/?$/.test(pathname) ? searchParams.get("session") : null;
  return (searchParams.get("beside") ?? tool) === sessionId;
}

/** Only a reload of that conversation itself goes on with the visit. */
function keptOverReload(): string | null {
  try {
    const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
    const kept = sessionStorage.getItem(KEY);
    // The entry has the address the page was loaded at, wherever the app has gone since.
    const same = load?.type === "reload" && names(new URL(load.name), kept);
    if (same) return kept;
    // A visit of its own, also when it is reloaded before the conversation has loaded.
    sessionStorage.removeItem(KEY);
    return null;
  } catch {
    return null;
  }
}

function setListed(sessionId: string | null): void {
  listed = sessionId;
  try {
    if (sessionId === null) sessionStorage.removeItem(KEY);
    else sessionStorage.setItem(KEY, sessionId);
  } catch {
    // Blocked storage: a reload starts a visit.
  }
}

/**
 * The reader is on the conversation the address names, until the returned function runs: it has been
 * left then, or its page hidden. One whose page is only built anew is back in the same step.
 */
export function stayOn(sessionId: string | null): () => void {
  onScreen = sessionId;
  return () => {
    onScreen = null;
    queueMicrotask(() => {
      if (onScreen !== sessionId) leave(sessionId);
    });
  };
}

function leave(sessionId: string | null): void {
  if (listed === sessionId) setListed(null);
}

/**
 * Whether the window's address names this conversation, or a page in one of its panels, which
 * takes the address while the conversation stays beside it. On the way from another page to a
 * conversation, the workspace shows the last one for a moment first: nobody came to that one. The
 * page's own route can't tell, it still names the conversation it was left at.
 */
export function isAddressed(sessionId: string | null): boolean {
  return sessionId === null || names(new URL(window.location.href), sessionId);
}

/** Whether `sessionId` is still to be listed for this visit; it counts as listed from here on. */
export function startsVisit(sessionId: string): boolean {
  if (sessionId === listed) return false;
  setListed(sessionId);
  return true;
}

/**
 * Runs `list` once per visit of `sessionId`, null until it is known to belong to the list.
 * `routeSessionId` is the conversation the address names, known before it has loaded.
 */
export function useListedVisit(
  routeSessionId: string | null,
  sessionId: string | null,
  list: () => void,
): void {
  const arrival = usePageArrival();
  const arrivedAs = useRef<number | null>(null);
  useEffect(() => {
    if (!isAddressed(routeSessionId)) return;
    // Come back to while its page was still on its way out: left all the same.
    if (arrivedAs.current !== null && arrivedAs.current !== arrival) leave(routeSessionId);
    arrivedAs.current = arrival;
    return stayOn(routeSessionId);
  }, [routeSessionId, arrival]);

  useEffect(() => {
    if (sessionId !== null && isAddressed(routeSessionId) && startsVisit(sessionId)) list();
    // The visit is the conversation entered, not its caches or its title.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, arrival]);
}
