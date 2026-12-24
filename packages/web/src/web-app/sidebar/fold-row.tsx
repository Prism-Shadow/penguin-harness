/**
 * The parts of a sidebar that is one element open and folded (window-chrome.css has their rules).
 *
 * Folding never swaps a component. The content card's edge passes over the column's labels, and a
 * row the rail keeps is the same row in both states: its icon in the icon column, whose centre is
 * the rail's, and everything after it laid out once at the open width, so the row is cut by the
 * edge instead of being laid out again. What only one state shows says which:
 *
 * - `RowIcon`, `RowFill`: what a `SidebarMenuButton` with `className={SIDEBAR_ROW}` holds.
 * - `OpenOnly`: gone from the folded sidebar. It comes after every row both states show, so
 *   nothing above it moves; or it keeps its place empty between them (a group's heading).
 * - `RailOnly`: the folded sidebar's own, over the place of what the open one shows there.
 *
 * The styles hide what a state does not show (`visibility`, which takes it out of the tab order and
 * the accessibility tree too), so neither needs `inert`, nor to render as the sidebar folds.
 */
import type { ComponentProps, ReactNode } from "react";
import { useSidebar } from "@prismshadow/penguin-kit";

/** The class of a row both states show, on its `SidebarMenuButton`. */
export const SIDEBAR_ROW = "sidebar-row";

/** Whether the sidebar on screen is folded to its icons (never in a phone's sheet). */
export function useSidebarFolded(): boolean {
  const { state, isMobile } = useSidebar();
  return state === "collapsed" && !isMobile;
}

/** The icon's cell: a row's height square, its centre on the rail's centre line. */
export function RowIcon({ children }: { children: ReactNode }) {
  return <span className="sidebar-row-icon">{children}</span>;
}

/** A row's icon and the rest of it, at the open sidebar's width whatever the row's own. */
export function RowFill({ icon, children }: { icon: ReactNode; children?: ReactNode }) {
  return (
    <span className="sidebar-row-fill">
      <RowIcon>{icon}</RowIcon>
      {children}
    </span>
  );
}

/** Shown while the sidebar is open; it fades as the edge comes over it, and keeps its state. */
export function OpenOnly(props: ComponentProps<"div">) {
  return <div data-only="open" {...props} />;
}

/** Shown while the sidebar is folded. */
export function RailOnly(props: ComponentProps<"div">) {
  return <div data-only="rail" {...props} />;
}
