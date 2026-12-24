/** What every part of the map's page knows: the places, and which one is chosen. */
import { createContext, useContext } from "react";
import type { NodeIndex } from "../../lib/map/data";

export interface MapState {
  nodes: NodeIndex;
  /** A place's id, or `<part>:<own id>` for something only a part draws (lib/map/items.ts). */
  selected: string | null;
  /** Chooses it, or lets go of it when it is chosen already. */
  toggle(id: string): void;
  /** The steps of the open example: a place's id to its number or numbers. */
  marks: ReadonlyMap<string, string> | null;
}

export const MapStateContext = createContext<MapState | null>(null);
export const useMapState = (): MapState => useContext(MapStateContext)!;
