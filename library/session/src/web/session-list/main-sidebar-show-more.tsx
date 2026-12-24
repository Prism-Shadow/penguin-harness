import { useLayoutEffect, useRef } from "react";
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
  const list = useRef<HTMLUListElement>(null);
  /** The conversation above the reveal row while the focus is on it, as last drawn. */
  const above = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    const focused = document.activeElement;
    if (focused === null || !list.current!.contains(focused)) return;
    const rows = rowsAbove(list.current!);
    const last = above.current;
    above.current = rows.at(-1)?.dataset.sessionId;
    // `motion` makes a leaving row inert; the browser takes its focus only with the next frame.
    if (!focused.matches(":focus-visible") || focused.closest("[inert]") === null) return;
    let to = rows.at(-1);
    const other = list.current!.querySelector<HTMLElement>("li:not([inert]) button");
    // Opened, the rest begins where the row was. Folded, "show the rest" is back in its place. With
    // neither row left the count has gone down to a page.
    if (other !== null)
      to = focused.closest("[data-reveals]")
        ? (rows[rows.findIndex((row) => row.dataset.sessionId === last) + 1] ?? to)
        : other;
    to?.focus({ preventScroll: true });
  });
  return (
    // Always there, so "Show less" fading in under the revealed rows (and the reveal row
    // fading out) animates in a list that stays, and keeps its place on screen (hold-place.ts).
    // Not positioned: `motion` places a leaving row by the scale of its positioned parent, box by
    // rounded size. This list is two pixels high once its only row leaves, and the row would slide
    // down over the next folder as it fades.
    <SidebarMenu
      ref={list}
      compact
      data-list-more=""
      className="pt-0.5 empty:hidden"
      onFocus={() => (above.current = rowsAbove(list.current!).at(-1)?.dataset.sessionId)}
    >
      <MotionList>
        {hidden > 0 && (
          <ListMoreRow
            key="more"
            reveals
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

/** The conversations drawn above `list` that are there to stay. */
function rowsAbove(list: HTMLElement): HTMLElement[] {
  const scope = list.closest("[data-session-group]") ?? list.parentElement!;
  return Array.from(scope.querySelectorAll<HTMLElement>("[data-session-id]")).filter(
    (row) => row.closest("[inert]") === null,
  );
}
