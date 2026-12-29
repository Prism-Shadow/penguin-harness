/**
 * What stands over the dock's panels while the conversation's machine is out of reach: the chat
 * page provides it, each dock lays it over its bodies (the kit's `CoveredPane`) and keeps its tabs
 * and buttons usable. The bodies stay mounted; one that would react to the outage itself (a
 * terminal) asks `useDockCovered` and holds still.
 */
import { createContext, useContext, useEffect, type ReactNode } from "react";

/** Whether a cover slot was handed something to show. */
function hasCover(cover: ReactNode): boolean {
  return cover !== undefined && cover !== null && cover !== false;
}

const DockCover = createContext<ReactNode>(null);

/**
 * The conversations whose dock is covered now, for code outside React that would say the outage a
 * second time in a toast. Counted: one can be on more than one page.
 */
const coveredSessions = new Map<string, number>();

/** Whether `sessionId`'s dock stands under the cover now. */
export function dockCoveredFor(sessionId: string): boolean {
  return (coveredSessions.get(sessionId) ?? 0) > 0;
}

/** Provides the cover (null for none) for the conversation `sessionId` (null: a draft). */
export function DockCoverProvider({
  cover,
  sessionId,
  children,
}: {
  cover: ReactNode;
  sessionId: string | null;
  children: ReactNode;
}) {
  const covered = hasCover(cover);
  useEffect(() => {
    if (!covered || sessionId === null) return;
    coveredSessions.set(sessionId, (coveredSessions.get(sessionId) ?? 0) + 1);
    return () => {
      const left = (coveredSessions.get(sessionId) ?? 1) - 1;
      if (left > 0) coveredSessions.set(sessionId, left);
      else coveredSessions.delete(sessionId);
    };
  }, [covered, sessionId]);
  return <DockCover.Provider value={cover}>{children}</DockCover.Provider>;
}

/** The cover a dock surface lays over its panel bodies; null while there is none. */
export function useDockCover(): ReactNode {
  return useContext(DockCover);
}

/** Whether the panel body this is called from stands under the cover. */
export function useDockCovered(): boolean {
  return hasCover(useContext(DockCover));
}
