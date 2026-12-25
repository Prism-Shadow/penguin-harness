/**
 * The sidebar is one element open and folded, the kit's `SidebarColumn`. Folding never swaps a
 * component: the content card's edge passes over the column's labels, and a row the rail keeps is
 * the same row in both states (`SidebarMenuButton icon`). What only one state shows says which:
 * `SidebarOpenOnly` comes after every row both states show, so nothing above it moves, or keeps its
 * place empty between them (a group's heading); `SidebarRailOnly` lies over the place of what the
 * open sidebar shows there. Neither needs `inert`, nor to render as the sidebar folds.
 */
import { useSidebar } from "@prismshadow/penguin-kit";

/** Whether the sidebar on screen is folded to its icons (never in a phone's sheet). */
export function useSidebarFolded(): boolean {
  const { state, isMobile } = useSidebar();
  return state === "collapsed" && !isMobile;
}
