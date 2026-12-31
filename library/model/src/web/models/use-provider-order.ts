/** How this browser arranges the providers: their order, favourites, sorts and the fold. */
import { useEffect, useState } from "react";
import {
  commitModelGroupOrder,
  loadModelGroupOrder,
  saveModelGroupOrder,
} from "@prismshadow/penguin-web/internal";
import {
  initialModelGroupPins,
  initialModelGroupsFolded,
  isModelGroupPinned,
  pinsAfterDrop,
  storeModelGroupPins,
  storeModelGroupsFolded,
  withModelGroupPinned,
  type ModelGroupPins,
} from "./model-group-pins";
import {
  initialModelGroupSorts,
  storeModelGroupSorts,
  withModelGroupSort,
  type ModelGroupSort,
} from "./model-sort";

export function useProviderOrder(projectId: string | null) {
  // The order is the Project's; favourites, sorts and the fold are this browser's.
  const [order, setOrder] = useState<readonly string[]>(() => loadModelGroupOrder(projectId));
  useEffect(() => setOrder(loadModelGroupOrder(projectId)), [projectId]);
  const [pins, setPins] = useState(initialModelGroupPins);
  const [sorts, setSorts] = useState(initialModelGroupSorts);
  const [folded, setFolded] = useState(initialModelGroupsFolded);

  const savePins = (next: ModelGroupPins) => {
    if (next === pins) return;
    storeModelGroupPins(next);
    setPins(next);
  };
  return {
    order,
    pins,
    sorts,
    folded,
    favourite: (id: string) => isModelGroupPinned(id, pins),
    toggleFavourite: (id: string) =>
      savePins(withModelGroupPinned(pins, id, !isModelGroupPinned(id, pins))),
    sort: (id: string, sort: ModelGroupSort) => {
      const next = withModelGroupSort(sorts, id, sort);
      if (next === sorts) return;
      storeModelGroupSorts(next);
      setSorts(next);
    },
    toggleFolded: () => {
      storeModelGroupsFolded(!folded);
      setFolded(!folded);
    },
    /** Puts a provider's row right after `beside`, or right before it, among all that can be shown. */
    reorder: (allKeys: readonly string[], id: string, beside: string, after: boolean) => {
      const next = commitModelGroupOrder(order, allKeys, id, beside, after);
      if (next !== order) {
        setOrder(next);
        if (projectId !== null) saveModelGroupOrder(projectId, next);
      }
      // Among those that can be used, it becomes a favourite beside one, and beside another it is none.
      savePins(pinsAfterDrop(pins, id, beside));
    },
  };
}
