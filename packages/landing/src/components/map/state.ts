/** What every part of the map's page knows: the places, and which one is chosen. */
import { createContext, useContext } from "react";
import type { AtlasIndex } from "../../../../docs/map/src/types";
import type { NodeIndex } from "../../lib/map/data";

export interface MapState {
  nodes: NodeIndex;
  /** What is written about each feature; none until the late chunk is there. */
  documents: AtlasIndex["documents"] | undefined;
  /** What each Skill is for, and what it is easily taken for; with the late chunk as well. */
  guide: AtlasIndex["guide"] | undefined;
  /** A place's id, or `<part>:<own id>` for something only a part draws (lib/map/items.ts). */
  selected: string | null;
  /** Chooses it, or lets go of it when it is chosen already. */
  toggle(id: string): void;
}

export const MapStateContext = createContext<MapState | null>(null);
export const useMapState = (): MapState => useContext(MapStateContext)!;
