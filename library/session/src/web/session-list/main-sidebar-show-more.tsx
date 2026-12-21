import { S, SIDEBAR_PAGE_SIZE, revealStep } from "@prismshadow/penguin-web/internal";
import { MotionList, SidebarMenu } from "@prismshadow/penguin-kit";
import { ListMoreRow } from "./list-parts";

import type { useMainSidebarRenderRows } from "./main-sidebar-render-rows";
export function useMainSidebarShowMore(scope: ReturnType<typeof useMainSidebarRenderRows>) {
  const { groupCaps, setGroupCaps, trackedLoadMore, pendingLoads } = scope;
  const showMore = (
    listKey: string,
    agents: string[],
    { shown, loaded, canFetch }: { shown: number; loaded: number; canFetch: boolean },
  ) => {
    const cap = groupCaps.get(listKey) ?? SIDEBAR_PAGE_SIZE;
    const step = revealStep({ cap, shown, loaded, canFetch });
    setGroupCaps((prev) => new Map(prev).set(listKey, step.cap));
    if (step.fetch) trackedLoadMore(listKey, agents);
  };
  const collapseRows = (listKey: string) => {
    setGroupCaps((prev) => {
      if (!prev.has(listKey)) return prev;
      const next = new Map(prev);
      next.delete(listKey);
      return next;
    });
  };
  const renderRevealRows = (
    listKey: string,
    plan: { hidden: number; canCollapse: boolean },
    onMore: () => void,
    /** What the rows above show (their ids, the group's state): the reveal rows move only when it changes. */
    layoutDependency: string,
  ) => (
    // Always there, so "Show less" fading in under the revealed rows (and the last "Show more"
    // fading out) animates in a list that stays.
    <SidebarMenu compact className="relative pt-0.5 empty:hidden">
      <MotionList>
        {plan.hidden > 0 && (
          <ListMoreRow
            key="more"
            label={S.chat.expandRestSessions(plan.hidden)}
            pending={pendingLoads.has(listKey)}
            layoutDependency={layoutDependency}
            onClick={onMore}
          />
        )}
        {plan.canCollapse && (
          <ListMoreRow
            key="less"
            label={S.chat.showLess}
            layoutDependency={layoutDependency}
            onClick={() => collapseRows(listKey)}
          />
        )}
      </MotionList>
    </SidebarMenu>
  );
  return { ...scope, showMore, collapseRows, renderRevealRows };
}
