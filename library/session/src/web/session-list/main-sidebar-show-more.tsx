import { S } from "@prismshadow/penguin-web/internal";
import { MotionList, SidebarMenu } from "@prismshadow/penguin-kit";
import { ListMoreRow } from "./list-parts";

import type { useMainSidebarRenderRows } from "./main-sidebar-render-rows";

/** The rows under a list: "Show the other N chats", which opens it to its end, and "Show less". */
export function useMainSidebarShowMore(scope: ReturnType<typeof useMainSidebarRenderRows>) {
  const {
    activeSessionId,
    setBroughtIn,
    setOpenLists,
    unreadLists,
    loadRest,
    releaseRest,
    fetchScope,
    pendingLoads,
  } = scope;
  const showRest = (listKey: string, agents: string[], canFetch: boolean) => {
    setOpenLists((prev) => new Set(prev).add(listKey));
    loadRest(listKey, agents, canFetch);
  };
  const showLess = (listKey: string, agents: string[]) => {
    setOpenLists((prev) => {
      const next = new Set(prev);
      next.delete(listKey);
      return next;
    });
    // Opened from the rows this folds away, it keeps its own while the next ones are opened.
    setBroughtIn(activeSessionId);
    releaseRest(agents, fetchScope(listKey));
  };
  const renderRevealRows = (
    listKey: string,
    plan: { hidden: number; canCollapse: boolean },
    /** The Agents whose streams hold the list's rows, and whether a server still has some. */
    agents: string[],
    canFetch: boolean,
    /** What the rows above show (their ids, the group's state): the reveal rows move only when it changes. */
    layoutDependency: string,
  ) => (
    // Always there, so "Show less" fading in under the revealed rows (and the reveal row
    // fading out) animates in a list that stays, and keeps its place on screen (hold-place.ts).
    <SidebarMenu compact data-list-more="" className="relative pt-0.5 empty:hidden">
      <MotionList>
        {plan.hidden > 0 && (
          <ListMoreRow
            key="more"
            label={
              unreadLists.has(listKey)
                ? S.chat.expandRestFailed(plan.hidden)
                : S.chat.expandRestSessions(plan.hidden)
            }
            pending={pendingLoads.has(listKey)}
            layoutDependency={layoutDependency}
            onClick={() => showRest(listKey, agents, canFetch)}
          />
        )}
        {plan.canCollapse && (
          <ListMoreRow
            key="less"
            label={S.chat.showLess}
            layoutDependency={layoutDependency}
            onClick={() => showLess(listKey, agents)}
          />
        )}
      </MotionList>
    </SidebarMenu>
  );
  return { ...scope, showRest, showLess, renderRevealRows };
}
