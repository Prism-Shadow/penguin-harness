import type { ComponentType } from "react";
import { Interface, type Slot } from "@prismshadow/penguin-core/kernel";

import type { NavNote } from "../../lib/nav-note";
import type { NavBadge, SidebarMode, SidebarSection } from "../../lib/sidebar-contributions";

/**
 * The column's props: the app layout mounts it beside the page, open and folded alike (it reads
 * which from the kit's `useSidebar`, fold-row.tsx), and in the phone's drawer.
 */
export interface SidebarColumnProps {
  /** Called after a navigation from inside the column: the drawer closes on it. */
  onNavigate?: () => void;
}

/** What the layout around the column reads: the phone's drawer button, and which commands apply. */
export interface SidebarColumnState {
  /** The default mode is current: its New chat and session search are on screen. */
  inDefaultMode: boolean;
  /** What the column lists, the drawer button's name: conversations, or the current mode's list. */
  listName: string;
  /** What waits anywhere inside, for the drawer button that covers it all; null = nothing. */
  menuNote: NavNote | null;
  /** The same for the button of a hidden sidebar, with what waits in the current mode's list. */
  hiddenNote: NavNote | null;
}

@Interface()
export abstract class Sidebar {
  abstract readonly Column: ComponentType<SidebarColumnProps>;
  /** A React hook: the column's state for the layout around it. */
  abstract useColumnState(): SidebarColumnState;
}

export interface SidebarSlots {
  /** A block of the column, shown while its work mode is the current one. */
  sections: Slot<SidebarSectionData, SidebarSection>;
  /** A work mode beside the default; contributing one adds it to the mode switch. */
  modes: Slot<SidebarModeData, SidebarMode>;
  /** A mark on a page's nav row, the account row or the drawer button. */
  navBadges: Slot<NavBadgeData, NavBadge>;
}

export { DEFAULT_MODE } from "../../lib/sidebar-slot-data";
export type {
  SidebarSectionData,
  SidebarModeData,
  NavBadgeData,
} from "../../lib/sidebar-slot-data";
import type {
  SidebarSectionData,
  SidebarModeData,
  NavBadgeData,
} from "../../lib/sidebar-slot-data";
