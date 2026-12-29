import { loadSessionOrder, storeGroupMode } from "@prismshadow/penguin-web/internal";
import type { GroupMode } from "@prismshadow/penguin-web/internal";
import { loadGroupOrder } from "./group-order";

import type { useMainSidebarCanDrag } from "./main-sidebar-can-drag";

/** Consecutive live main statements 77..81, called once in original hook order. */
export function useMainSidebarSetGroupMode(scope: ReturnType<typeof useMainSidebarCanDrag>) {
  const {
    currentProjectId,
    setGroupModeState,
    setSessionOrder,
    setGroupOrder,
    setOpenLists,
    setUnreadLists,
  } = scope;

  const setGroupMode = (mode: GroupMode) => {
    storeGroupMode(mode);
    setGroupModeState(mode);
    // The modes have unrelated group lists: drop what is revealed, and take this mode's own manual
    // order.
    setSessionOrder(loadSessionOrder(currentProjectId, mode));
    setGroupOrder(loadGroupOrder(currentProjectId, mode));
    setOpenLists(new Set());
    setUnreadLists(new Set());
  };
  return {
    ...scope,
    setGroupMode,
  };
}
