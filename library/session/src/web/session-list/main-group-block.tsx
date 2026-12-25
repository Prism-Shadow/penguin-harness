/**
 * One group of the sidebar's list (a Workspace folder, an Agent, a time bucket, the drafts), drawn
 * as a plain row: the kit's `SidebarMenuButton` as the fold's `CollapsibleTrigger`, holding the
 * leading icon (the folder, open while the group is; an Agent's avatar) and the name, with no
 * count. Its conversations follow as plain rows one icon in, rendered only while the group is open
 * or closing (`CollapsibleContent`).
 *
 * The row's end box shows a pinned group's pin at rest, else for a group whose leading visual does
 * not fold (an Agent, a time bucket, the drafts) a small chevron that turns with the fold; on
 * hover, keyboard focus or an open menu the group's "more" button takes that box. The button and a
 * right-click anywhere on the row open one menu (`menu`: its entries, asked for as it opens).
 *
 * The row sticks under the list's heading while its conversations scroll past (sticky-heads.tsx),
 * so the rows on screen always say which group they belong to. It doubles as the drag handle when
 * the caller makes it draggable (a manual group order), so the row costs no width.
 */
import {
  Fragment,
  cloneElement,
  useCallback,
  useContext,
  type DragEvent as ReactDragEvent,
  type ReactNode,
  type Ref,
} from "react";
import { ChevronDownIcon, PinIcon } from "kubai-icons-react/line";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ContextMenuTrigger,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import {
  LineIcon,
  ROW_MENU_MARK,
  RowActionsMenu,
  RowContextMenu,
  S,
} from "@prismshadow/penguin-web/internal";
import type { RowActionItem } from "@prismshadow/penguin-web/internal";

import { MainRowExtensions } from "./index";
import type { RowExtensions } from "./row-actions";
import { GROUP_HEAD_STICKY, HeadCut } from "./sticky-heads";
import { FadeMark } from "./list-motion";

/** The drag wiring `groupDragProps` hands a group's header. */
export interface GroupHeaderDrag {
  draggable?: boolean;
  onDragStart?: (e: ReactDragEvent) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: ReactDragEvent) => void;
  onDragLeave?: (e: ReactDragEvent) => void;
  onDrop?: (e: ReactDragEvent) => void;
}

/**
 * The group's rows, built only while the panel is mounted: the kit's `CollapsibleContent` keeps
 * them through its closing animation and drops them after, so the fold animates whole rows and a
 * closed group costs nothing.
 */
function GroupRows({ children }: { children: () => ReactNode }) {
  return children();
}

/** A path that breaks after its separators, and inside a name only when the name alone is too long. */
function PathText({ path }: { path: string }) {
  return path.split(/(?<=[/\\])/).map((part, i) => (
    <Fragment key={i}>
      {part}
      <wbr />
    </Fragment>
  ));
}

/**
 * The row's two ways into its menu: the right-click on it (or a press-and-hold, or Shift+F10) and
 * its "more" button. The entries are built as either opens and dropped once it has closed.
 */
function GroupHeadMenu({
  menu,
  label,
  children,
}: {
  menu: (contributed: RowExtensions) => RowActionItem[];
  label?: string;
  /** The row, holding the `ContextMenuTrigger`. */
  children: ReactNode;
}) {
  const extensions = useContext(MainRowExtensions);
  if (extensions === null) throw new Error("Group menu mounted outside contributed list");
  const { rows } = extensions;
  const getItems = useCallback(() => menu(rows), [menu, rows]);
  return (
    <RowContextMenu getItems={getItems}>
      {children}
      <RowActionsMenu getItems={getItems} {...(label !== undefined ? { label } : {})} />
    </RowContextMenu>
  );
}

export function GroupBlock({
  ref,
  groupKey,
  open,
  onToggle,
  icon,
  label,
  title,
  pinned = false,
  foldCue = false,
  menu,
  menuLabel,
  header,
  dropEdge = null,
  rows,
  children,
}: {
  /** The group's root, for a caller that fades the whole group in and out. */
  ref?: Ref<HTMLDivElement>;
  /** The group's key, for the list to find it by (a folder just added is scrolled to). */
  groupKey?: string;
  open: boolean;
  onToggle: () => void;
  /** The leading visual: an avatar, or a line icon. */
  icon?: ReactNode;
  label: string;
  /** A tooltip that says what the label does not (a full path, an employee's organizations). */
  title?: string;
  /** Pinned groups sort first and say so at the row's end. */
  pinned?: boolean;
  /**
   * A small chevron at the row's end that turns as the group folds, for a group whose leading
   * visual does not change with the fold (an Agent's avatar, a time bucket with none); a
   * Workspace folder's own icon opens and closes instead.
   */
  foldCue?: boolean;
  /** The group's menu (menus.tsx), built when it opens; the contributed entries are handed in. */
  menu?: (contributed: RowExtensions) => RowActionItem[];
  /** The "more" button's name. */
  menuLabel?: string;
  /** The header's drag wiring, under a manual group order. */
  header?: GroupHeaderDrag;
  /** Which edge of this group a drop would land on while a group drag hovers it. */
  dropEdge?: "above" | "below" | null;
  /** How many rows it has, those still to come with them. */
  rows: number;
  /** The rows, rendered only while the group is open (and while it closes). */
  children: () => ReactNode;
}) {
  const button = (
    <SidebarMenuButton
      size="compact"
      // The "more" button takes the end box (as on a conversation's row without a mark).
      className={cn(
        // A right-click where there is no menu selects no word of the heading either.
        "select-none",
        menu !== undefined && ["max-md:pe-7 md:pe-1 pointer-coarse:pe-10", ROW_MENU_MARK],
      )}
    />
  );
  const content = (
    <>
      {icon !== undefined && (
        <span aria-hidden className="flex shrink-0 items-center">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <span
        className={cn(
          "flex w-5 shrink-0 items-center justify-center text-muted-foreground transition-opacity",
          // It gives way to the "more" button, where the group has one.
          menu !== undefined &&
            "md:opacity-[calc(1-max(var(--menu-item-focused,0),var(--group-menu-open,0)))] md:group-hover/menu-item:opacity-0",
        )}
      >
        {pinned || !foldCue ? (
          <FadeMark show={pinned} className="flex items-center">
            <LineIcon icon={PinIcon} box={14} />
            <span className="sr-only">{S.chat.pinnedSession}</span>
          </FadeMark>
        ) : (
          <LineIcon
            icon={ChevronDownIcon}
            box={14}
            className={cn("motion-chevron", !open && "-rotate-90")}
          />
        )}
      </span>
    </>
  );
  const press = <CollapsibleTrigger render={button} />;
  // What a right-click lands on is the row itself, so the menu's trigger is the innermost part.
  const trigger = menu === undefined ? press : <ContextMenuTrigger render={press} />;
  const head =
    title !== undefined ? (
      <Tooltip>
        <TooltipTrigger render={trigger}>{content}</TooltipTrigger>
        {/* Beside the sidebar, so it covers no row of the list. */}
        <TooltipContent side="right" className="max-w-96 wrap-anywhere">
          <PathText path={title} />
        </TooltipContent>
      </Tooltip>
    ) : (
      cloneElement(trigger, undefined, content)
    );
  const draggable = header?.draggable === true;
  return (
    <Collapsible
      ref={ref}
      data-group-key={groupKey}
      open={open}
      onOpenChange={() => onToggle()}
      // Clear of the list's heading, which sticks over the top of the scroller.
      className="scroll-mt-8 pointer-coarse:scroll-mt-11"
    >
      <SidebarGroup data-session-group="" className="relative p-0 pt-0.5">
        {dropEdge !== null && (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-primary",
              dropEdge === "above" ? "top-0" : "bottom-0",
            )}
          />
        )}
        {/* The sticky wrapper bleeds to the sidebar's edges for its rule; the row inside it is the
            rows' own box and radius. */}
        <div
          data-session-group-head
          className={cn(GROUP_HEAD_STICKY, draggable && "cursor-grab")}
          {...(draggable ? header : {})}
        >
          <HeadCut of="head">
            <SidebarMenu>
              <SidebarMenuItem className="has-[[data-sidebar=menu-action][aria-expanded=true]]:[--group-menu-open:1]">
                {menu === undefined ? (
                  head
                ) : (
                  <GroupHeadMenu menu={menu} label={menuLabel}>
                    {head}
                  </GroupHeadMenu>
                )}
              </SidebarMenuItem>
            </SidebarMenu>
          </HeadCut>
        </div>
        <CollapsibleContent>
          <HeadCut of="rows" rows={rows}>
            {/* Clear of both pinned headings when the keyboard goes up to a row under them. */}
            <SidebarGroupContent className="pt-0.5 [&_button]:scroll-mt-15 pointer-coarse:[&_button]:scroll-mt-22">
              <GroupRows>{children}</GroupRows>
            </SidebarGroupContent>
          </HeadCut>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}
