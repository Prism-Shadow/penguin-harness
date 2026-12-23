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
  /** The rows under a list, as they stand. */
  const revealOf = (
    listKey: string,
    plan: { hidden: number; canCollapse: boolean },
    agents: string[],
    canFetch: boolean,
  ): RevealShown => ({
    listKey,
    hidden: plan.hidden,
    canCollapse: plan.canCollapse,
    agents,
    canFetch,
    unread: unreadLists.has(listKey),
    pending: pendingLoads.has(listKey),
  });
  return { ...scope, showRest, showLess, revealOf };
}

export interface RevealShown {
  listKey: string;
  hidden: number;
  canCollapse: boolean;
  /** The Agents whose streams hold the list's rows, and whether a server still has some. */
  agents: string[];
  canFetch: boolean;
  /** A server did not answer for its rest: the row says so and asks again. */
  unread: boolean;
  /** Its rows are on their way. */
  pending: boolean;
}

export interface RevealActs {
  showRest: (listKey: string, agents: string[], canFetch: boolean) => void;
  showLess: (listKey: string, agents: string[]) => void;
}

export function RevealRows({
  shown,
  layoutDependency,
  acts,
}: {
  shown: RevealShown;
  /** What the rows above show (their ids, the group's state): the reveal rows move only when it changes. */
  layoutDependency: string;
  acts: RevealActs;
}) {
  const { listKey, hidden, agents } = shown;
  return (
    // Always there, so "Show less" fading in under the revealed rows (and the reveal row
    // fading out) animates in a list that stays, and keeps its place on screen (hold-place.ts).
    <SidebarMenu compact data-list-more="" className="relative pt-0.5 empty:hidden">
      <MotionList>
        {hidden > 0 && (
          <ListMoreRow
            key="more"
            label={
              shown.unread ? S.chat.expandRestFailed(hidden) : S.chat.expandRestSessions(hidden)
            }
            pending={shown.pending}
            layoutDependency={layoutDependency}
            onClick={() => acts.showRest(listKey, agents, shown.canFetch)}
          />
        )}
        {shown.canCollapse && (
          <ListMoreRow
            key="less"
            label={S.chat.showLess}
            layoutDependency={layoutDependency}
            onClick={() => acts.showLess(listKey, agents)}
          />
        )}
      </MotionList>
    </SidebarMenu>
  );
}
