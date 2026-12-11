import { S, SIDEBAR_PAGE_SIZE, revealStep } from "@prismshadow/penguin-web/internal";
import { SidebarMenu } from "@prismshadow/penguin-kit";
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
  ) =>
    plan.hidden > 0 || plan.canCollapse ? (
      <SidebarMenu>
        {plan.hidden > 0 && (
          <ListMoreRow
            label={S.chat.expandRestSessions(plan.hidden)}
            pending={pendingLoads.has(listKey)}
            onClick={onMore}
          />
        )}
        {plan.canCollapse && (
          <ListMoreRow label={S.chat.showLess} onClick={() => collapseRows(listKey)} />
        )}
      </SidebarMenu>
    ) : null;
  return { ...scope, showMore, collapseRows, renderRevealRows };
}
