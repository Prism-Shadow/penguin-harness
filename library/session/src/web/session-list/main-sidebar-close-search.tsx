import {
  applyManualReorder,
  moveInSequence,
  saveSessionOrder,
} from "@prismshadow/penguin-web/internal";
import { commitGroupOrder, isOrderableGroupMode, saveGroupOrder } from "./group-order";

import type { useMainSidebarToggleGroup } from "./main-sidebar-toggle-group";

/** Consecutive live main statements 107..110, called once in original hook order. */
export function useMainSidebarCloseSearch(scope: ReturnType<typeof useMainSidebarToggleGroup>) {
  const {
    currentProjectId,
    groupMode,
    pinnedGroups,
    sessionOrder,
    setSessionOrder,
    groupOrder,
    setGroupOrder,
    setSearchOpen,
    setSearchQuery,
    canDrag,
    agentGroupSequence,
    workspaceGroupSequence,
    searching,
  } = scope;

  /** Close the search row and drop the filter (the toggle button, the clear ×, and Escape all land here). */
  const closeSearch = () => {
    setSearchOpen(false);
    setSearchQuery("");
  };

  /**
   * Drop of a manual drag: commit the reordered partition sequence into the stored
   * order (the sequence moves to the array's front; only relative order within a
   * co-rendered partition is ever read, so other groups' ids are unaffected).
   */
  const commitManualDrop = (
    partitionIds: readonly string[],
    id: string,
    targetId: string,
    after: boolean,
  ) => {
    const seq = moveInSequence(partitionIds, id, targetId, after);
    // Identity guard: a drop that changes nothing (self-drop, or landing where the row
    // already sat) must not rewrite and persist a fresh array.
    if (seq === partitionIds) return;
    const next = applyManualReorder(sessionOrder, seq);
    setSessionOrder(next);
    saveSessionOrder(currentProjectId, groupMode, next);
  };

  /**
   * Drop of a group drag: splice the dragged group in beside its target and persist.
   *
   * It splices in the mode's FULL key list — every group of the mode, whatever a search
   * shows of them — and commitGroupOrder folds it into the stored array
   * where those groups already render, so a Workspace whose Sessions have not paged in
   * yet keeps its stored place instead of being pushed behind the ones that have.
   *
   * Nothing prunes here. Deciding a stored key is DEAD needs the mode's complete live
   * key set, and this component cannot prove one — the per-Workspace counts that look
   * like a proof are filtered by the "show CLI sessions" preference, and a settled Agent
   * fetch may simply have failed. Stale keys are inert (group-order.ts), so the cost of
   * keeping them is a map entry; the cost of a wrong proof is an arrangement the user
   * cannot get back.
   */
  const commitGroupDrop = (key: string, targetKey: string, after: boolean) => {
    const sequence = groupMode === "agent" ? agentGroupSequence : workspaceGroupSequence;
    const next = commitGroupOrder(groupOrder, sequence, key, targetKey, after);
    // Identity guard, as for rows: a drop that changes nothing must not persist a fresh array.
    if (next === groupOrder) return;
    setGroupOrder(next);
    saveGroupOrder(currentProjectId, groupMode, next);
  };

  /**
   * Whether the groups can be dragged into an order. Only where they have one to change
   * (isOrderableGroupMode: time mode's buckets are a fixed chronological ladder), never on a
   * search-filtered view, and only where a pointer that can drag exists. A stored order still
   * APPLIES on a touch device: unlike the rows' global sort mode, a group order is per Project and
   * implicit, so there is nothing to degrade — a phone renders the arrangement its owner made at a
   * desk.
   */
  const canDragGroups = canDrag && !searching && isOrderableGroupMode(groupMode);
  return { ...scope, closeSearch, commitManualDrop, commitGroupDrop, canDragGroups };
}
