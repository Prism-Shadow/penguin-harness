/**
 * The shapes a module implements to contribute to the sidebar's slots (web-app/sidebar/iface.ts):
 * a section, a work mode, a nav badge. They are a library file rather than WebApp's own so
 * a contributor writes the slot key and implements the shape without importing the shell — the
 * same split as state/user-events.ts for the sessions module's handlers.
 */
import type { ComponentType, ReactNode, RefObject } from "react";
import type { NavNote } from "./nav-note";

/** What the frame hands a section's scope. */
export interface SidebarScopeProps {
  children: ReactNode;
  /** Whether the section's mode is the current one. */
  current: boolean;
  onNavigate?: () => void;
  /** A pointer that can drag is present (HTML5 drag-and-drop never fires from touch). */
  canDrag: boolean;
  /** The column's root: hidden (`display: none`) below the `md` breakpoint while still mounted. */
  rootRef: RefObject<HTMLDivElement | null>;
}

export interface SidebarSection {
  /**
   * Mounted around the whole column for as long as it is mounted, whatever the mode: where a
   * section keeps what must survive a mode switch (a list's search, its open groups, its dialogs).
   */
  Scope?: ComponentType<SidebarScopeProps>;
  /** Mounted in the column's overlay slot for as long as the column is, inside every scope. */
  Overlays?: ComponentType;
  /**
   * The block itself, mounted only while its mode is current. `modes`, given to a `header`
   * section: the work mode's choice, a `DropdownMenuGroup` the switcher's menu ends with; absent
   * while there is only one mode.
   */
  Full: ComponentType<{ onNavigate?: () => void; modes?: ReactNode }>;
  /**
   * What stands in a `body` section's place while the sidebar is folded, icons on the icon column
   * (web-app/sidebar/fold-row.tsx); absent = nothing. A `header` section has none: its row is the
   * same row in both states.
   */
  Rail?: ComponentType;
  /**
   * The `body` section's own rows stay on screen folded, as their icons, where they stand open: they
   * are `SIDEBAR_ROW`s, and everything else in the section is an `OpenOnly`, whose place is kept
   * empty (web-app/sidebar/fold-row.tsx). In a mode with such a section nothing is drawn over the
   * lists: no `Rail`, no `RailTop`.
   */
  foldsInPlace?: boolean;
}

/** One nav row of a contributed mode, standing in for the page table's rows. */
export interface ModeNavItem {
  key: string;
  /** Where the row leads — null for a row with nowhere to lead, which renders disabled. */
  to: string | null;
  label: string;
  /** A name in the UI package's icon registry. */
  icon: string;
  /**
   * The rows this one carries below it (a contributed page's `parent`), drawn indented — the
   * expanded nav renders them; the collapsed rail draws no row for a child (its parent lights).
   */
  children?: readonly ModeNavItem[];
}

/** A contributed mode's state for one render. */
export interface ModeState {
  /** Offered to this user right now. */
  available: boolean;
  current: boolean;
  /** Enters (true) or leaves (false) the mode; answers where the app goes next, null to stay. */
  select(on: boolean): string | null;
  /** The mode's nav rows. */
  navItems: readonly ModeNavItem[];
}

export interface SidebarMode {
  /** A React hook: the mode's state. Called on every render of the column, the rail and the layout. */
  useMode(): ModeState;
  /**
   * The folded sidebar's way back while the mode is current, in the place of the last
   * conversation's entry; absent = none.
   */
  RailTop?: ComponentType;
  /** What the column lists while the mode is current: the drawer button's name. */
  listName(): string;
  /** A mark on the mode's option in the mode switch, and the words folded into its name. */
  badge?: { Node: ComponentType; name(): string };
}

export interface NavBadge {
  /** A React hook: what waits behind the anchor, which shows its count; null = nothing. */
  useNote?(): NavNote | null;
  /** Drawn at the anchor's trailing edge in the pinned column (the rail has no room for it). */
  Mark?: ComponentType;
}
