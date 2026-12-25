/**
 * What stands over the dock's panels while the conversation's machine is out of reach: the chat
 * page decides it (the same reading its input box's cover takes, machine-cover.tsx) and provides
 * it around the dock area; each dock surface lays it over its panel bodies (the kit's `CoveredPane`),
 * and keeps its tab strip and its own controls usable. A conversation on this server, or on a machine
 * that is connected, provides none, and the dock is exactly as it was.
 *
 * The panel bodies stay mounted under it. The one thing a body may want to know is that it is
 * covered (`useDockCovered`): a body that would otherwise react to the outage itself — start a
 * terminal it cannot reach, drop a screen whose bytes stopped coming — holds still until the
 * cover goes. The context reaches every body, the ones the dock area portals into its surfaces
 * included: a portal keeps the context of where it is created.
 */
import { createContext, useContext, useEffect, type ReactNode } from "react";

/** Whether a cover slot was handed something to show. */
export function hasCover(cover: ReactNode): boolean {
  return cover !== undefined && cover !== null && cover !== false;
}

const DockCover = createContext<ReactNode>(null);

/**
 * The conversations whose dock stands under the cover now, for the module-scope code that acts
 * for a conversation with no React context to read (starting a shell from a command): the outage
 * the cover explains is not said again in a toast. Counted, as a conversation can be on more
 * than one page at once.
 */
const coveredSessions = new Map<string, number>();

/** Whether `sessionId`'s dock stands under the cover now. */
export function dockCoveredFor(sessionId: string): boolean {
  return (coveredSessions.get(sessionId) ?? 0) > 0;
}

/**
 * Provides the cover the dock's surfaces lay over their panel bodies — null for none — for the
 * conversation `sessionId` (null: a draft).
 */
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
