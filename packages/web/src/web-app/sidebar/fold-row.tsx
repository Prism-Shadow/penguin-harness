/**
 * The parts of a sidebar that is one element open and folded (window-chrome.css has their rules).
 *
 * Folding never swaps a component. The content card's edge passes over the column's labels, and a
 * row the rail keeps is the same row in both states: its icon in the icon column, whose centre is
 * the rail's, and everything after it laid out once at the open width, so the row is cut by the
 * edge instead of being laid out again. What only one state shows says which:
 *
 * - `SidebarMenuButton icon`: such a row, a part of the kit.
 * - `OpenOnly`: gone from the folded sidebar. It comes after every row both states show, so
 *   nothing above it moves; or it keeps its place empty between them (a group's heading).
 * - `RailOnly`: the folded sidebar's own, over the place of what the open one shows there.
 *
 * The styles hide what a state does not show (`visibility`, which takes it out of the tab order and
 * the accessibility tree too), so neither needs `inert`, nor to render as the sidebar folds.
 */
import type { ComponentProps } from "react";
import { useSidebar } from "@prismshadow/penguin-kit";

/** Whether the sidebar on screen is folded to its icons (never in a phone's sheet). */
export function useSidebarFolded(): boolean {
  const { state, isMobile } = useSidebar();
  return state === "collapsed" && !isMobile;
}

/** Shown while the sidebar is open; it fades as the edge comes over it, and keeps its state. */
export function OpenOnly(props: ComponentProps<"div">) {
  return <div data-only="open" {...props} />;
}

/** Shown while the sidebar is folded. */
export function RailOnly(props: ComponentProps<"div">) {
  return <div data-only="rail" {...props} />;
}
