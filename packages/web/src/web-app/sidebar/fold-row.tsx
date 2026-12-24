/**
 * A row of the sidebar (window-chrome.css has its rules): what a `SidebarMenuButton` with
 * `className={SIDEBAR_ROW}` holds. Its icon stands in the icon column, under the buttons of the
 * window's top row, and its label on the one line every list's labels start on.
 */
import type { ReactNode } from "react";

/** The class of such a row, on its `SidebarMenuButton`. */
export const SIDEBAR_ROW = "sidebar-row";

/** The icon's cell: as wide in every row. */
export function RowIcon({ children }: { children: ReactNode }) {
  return <span className="sidebar-row-icon">{children}</span>;
}

/** A row's icon and the rest of it. */
export function RowFill({ icon, children }: { icon: ReactNode; children?: ReactNode }) {
  return (
    <span className="sidebar-row-fill">
      <RowIcon>{icon}</RowIcon>
      {children}
    </span>
  );
}
