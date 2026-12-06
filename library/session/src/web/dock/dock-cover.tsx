/**
 * What stands over the dock's panels while the conversation's machine is out of reach: the chat
 * page decides it (the same reading its input box's cover takes, machine-cover.tsx) and provides
 * it around the dock area; each dock surface lays it over its panel bodies (`CoveredPane`), and
 * keeps its tab strip and its own controls usable. A conversation on this server, or on a machine
 * that is connected, provides none, and the dock is exactly as it was.
 *
 * The panel bodies stay mounted under it. The one thing a body may want to know is that it is
 * covered (`useDockCovered`): a body that would otherwise react to the outage itself — start a
 * terminal it cannot reach, drop a screen whose bytes stopped coming — holds still until the
 * cover goes. The context reaches every body, the ones the dock area portals into its surfaces
 * included: a portal keeps the context of where it is created.
 */
import { createContext, useContext, type ReactNode } from "react";

const DockCover = createContext<ReactNode>(null);

/** Provides the cover the dock's surfaces lay over their panel bodies; null for none. */
export function DockCoverProvider({ cover, children }: { cover: ReactNode; children: ReactNode }) {
  return <DockCover.Provider value={cover}>{children}</DockCover.Provider>;
}

/** The cover a dock surface lays over its panel bodies; null while there is none. */
export function useDockCover(): ReactNode {
  return useContext(DockCover);
}

/** Whether the panel body this is called from stands under the cover. */
export function useDockCovered(): boolean {
  const cover = useContext(DockCover);
  return cover !== null && cover !== undefined && cover !== false;
}
