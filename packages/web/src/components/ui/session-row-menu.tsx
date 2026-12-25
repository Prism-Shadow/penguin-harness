/**
 * What a menu on a thing holds (`RowActionItem`), how it is drawn (`RowMenuItems`), and the
 * actions of a Session.
 *
 * The entries are data, apart from the menu that shows them: a right-click on the thing (or a
 * press-and-hold, or Shift+F10) and its "…" button open the same entries, with the same keys, and
 * so does any other place that shows the thing. Each entry says which group it belongs to; the
 * menu puts the groups in their one order and a line between them (lib/menu-keys.ts holds the
 * order and the keys).
 */
import { Fragment, useCallback, useState, type ReactNode, type SyntheticEvent } from "react";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  ArchiveIcon,
  CopyIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SendIcon,
  TrashIcon,
} from "kubai-icons-react/line";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
  SidebarMenuAction,
} from "@prismshadow/penguin-kit";

import { isElectronRenderer } from "../../lib/desktop-renderer";
import { MENU_KEY, menuGroups, type MenuGroup } from "../../lib/menu-keys";
import { S } from "../../lib/strings";
import { LineIcon } from "./group-list";

/** One thing a Session row can do to its Session. */
export type SessionRowAction =
  "separate" | "pin" | "rename" | "messaging" | "fork" | "copy" | "archive" | "delete";

/**
 * What the entries read off the row. A row the sidebar draws is never archived — an archived
 * Session is listed on the archive page — so archive is always the action, never its undo.
 */
export interface SessionRowState {
  /** The pin entry says Unpin. */
  pinned: boolean;
  /** Why it can't be forked now, in words; absent when it can. */
  forkBlocked?: string;
}

/** A Session's menu, whole. A caller leaves out what it cannot do (`separate` without windows). */
export const CONTEXT_MENU_ACTIONS = [
  "separate",
  "pin",
  "rename",
  "messaging",
  "fork",
  "copy",
  "archive",
  "delete",
] as const satisfies readonly SessionRowAction[];

/**
 * A company desk row's menu (library/organization/src/web/company/org-session-groups.tsx). A
 * desk's title and its lifecycle belong to the organization — the employee names it, hiring and
 * firing open and close it — so rename, archive, delete and pin are not its reader's to run.
 * What is left is which Session this is and what it is bound to.
 */
export const DESK_ROW_ACTIONS: readonly SessionRowAction[] = ["copy", "messaging"];

/** A Kubai line icon: the sidebar's controls (DESIGN.md §Iconography). */
type RowIcon = KubaiIconComponent;

export interface SessionRowMenuItem {
  /** Label in the action's current state, and the icon-only buttons' accessible name. */
  label: string;
  icon: RowIcon;
  group: MenuGroup;
  hotkey: string;
  /** Destructive: the destructive menu row. */
  danger: boolean;
  disabled?: string;
}

/** What opening a page apart gives: a window of the desktop app, a tab in a browser. */
export function separateLabel(): string {
  return isElectronRenderer(navigator.userAgent)
    ? S.pageWorkspace.separate
    : S.pageWorkspace.separateTab;
}

/** Everything about one action but what it runs, given the state of the row it sits on. */
export function sessionRowMenuItem(
  action: SessionRowAction,
  state: SessionRowState,
): SessionRowMenuItem {
  const entry = (
    label: string,
    icon: RowIcon,
    group: MenuGroup,
    hotkey: string,
    more: { danger?: boolean; disabled?: string } = {},
  ) => ({ label, icon, group, hotkey, danger: false, ...more });
  switch (action) {
    case "separate":
      return entry(separateLabel(), ExternalLinkIcon, "open", MENU_KEY.newWindow);
    case "pin":
      return state.pinned
        ? entry(S.chat.unpinSession, PinOffIcon, "change", MENU_KEY.pin)
        : entry(S.chat.pinSession, PinIcon, "change", MENU_KEY.pin);
    case "rename":
      return entry(S.common.rename, PencilIcon, "change", MENU_KEY.rename);
    case "messaging":
      // Same paper plane the session row flies when it is actually relaying: the menu entry
      // and the mark it produces are one feature, and a reader should not have to learn two
      // shapes for it.
      return entry(S.messaging.bindAction, SendIcon, "change", MENU_KEY.remote);
    case "fork":
      return entry(
        S.chat.forkSessionConfirmAction,
        GitBranchIcon,
        "copy",
        MENU_KEY.fork,
        state.forkBlocked !== undefined ? { disabled: state.forkBlocked } : {},
      );
    case "copy":
      return entry(S.chat.copyId, CopyIcon, "copy", MENU_KEY.copy);
    case "archive":
      return entry(S.chat.archiveSession, ArchiveIcon, "remove", MENU_KEY.archive);
    case "delete":
      return entry(S.common.delete, TrashIcon, "remove", MENU_KEY.remove, { danger: true });
  }
}

/** One thing a row can do to what it stands for, as its hover button or its menu row draw it. */
export interface RowActionItem {
  /** Stable within the row. */
  id: string;
  /** The label in the row's current state: the menu row's words, the hover button's name. */
  label: string;
  /** The icon, at the menu's size (a `LineIcon`, or a contribution's `RegistryIcon`). */
  icon: ReactNode;
  /** The group it stands in; entries without one lead the menu, in the order given. */
  group?: MenuGroup;
  /** The key that runs it while the menu is open (`MENU_KEY`). */
  hotkey?: string;
  /** The shortcut it has with no menu open, as it is printed (⇧⌘N), in a letter's place. */
  shortcut?: string;
  /** Destructive: the destructive menu row. */
  danger?: boolean;
  /** What it does, where the words alone don't say: a small line under them. */
  hint?: string;
  /**
   * It can't be done now, and why: the entry is grey and says this where its key stands, or, in
   * more than a few words, under its own. An entry that can never be done here is left out.
   */
  disabled?: string;
  onSelect: () => void;
}

/**
 * The given actions as a row's items: each with its label and icon for the row's state, and
 * `run` as what choosing it does.
 */
export function sessionRowActions(
  actions: readonly SessionRowAction[],
  state: SessionRowState,
  run: (action: SessionRowAction) => void,
): RowActionItem[] {
  return actions.map((action) => {
    const item = sessionRowMenuItem(action, state);
    return {
      ...item,
      id: action,
      icon: <LineIcon icon={item.icon} />,
      onSelect: () => run(action),
    };
  });
}

/** The longest reason that stands at the key's place; a longer one goes under the entry's words. */
const REASON_AT_END = 20;

/**
 * A menu's body: its entries in words, each with its key at the end, a line between the groups.
 * No icons: the words are few and the keys already stand in a column of their own. The same items
 * serve the right-click menu (`kind="context"`) and the ellipsis menu.
 */
export function RowMenuItems({
  items,
  kind,
}: {
  items: readonly RowActionItem[];
  kind: "context" | "dropdown";
}) {
  const Item = kind === "context" ? ContextMenuItem : DropdownMenuItem;
  const Separator = kind === "context" ? ContextMenuSeparator : DropdownMenuSeparator;
  const End = kind === "context" ? ContextMenuShortcut : DropdownMenuShortcut;
  return (
    <>
      {menuGroups(items).map((group, i) => (
        <Fragment key={group[0]!.id}>
          {i > 0 && <Separator />}
          {group.map(({ id, label, hotkey, shortcut, hint, danger, disabled, onSelect }) => {
            const under = (disabled?.length ?? 0) > REASON_AT_END ? disabled : hint;
            return (
              <Item
                key={id}
                data-action={id}
                variant={danger === true ? "destructive" : "default"}
                disabled={disabled !== undefined}
                hotkey={disabled === undefined ? hotkey : undefined}
                onClick={onSelect}
              >
                {under === undefined ? (
                  label
                ) : (
                  <span className="flex max-w-56 flex-col">
                    {label}
                    <span
                      className={
                        // A grey entry is dimmed as a whole, so its reason starts from full ink.
                        disabled === undefined ? "text-xs text-muted-foreground" : "text-xs"
                      }
                    >
                      {under}
                    </span>
                  </span>
                )}
                {disabled !== undefined && under !== disabled && (
                  <End className="tracking-normal text-popover-foreground">{disabled}</End>
                )}
                {disabled === undefined && shortcut !== undefined && <End>{shortcut}</End>}
              </Item>
            );
          })}
        </Fragment>
      ))}
    </>
  );
}

/**
 * The right-click menu of a row, around the row that holds its `ContextMenuTrigger`: opened by a
 * right-click, a press-and-hold or Shift+F10. The entries are built as it opens, and it is on the
 * page only from then until it has closed, so a long list carries no menus.
 */
export function RowContextMenu({
  getItems,
  onShownChange,
  children,
}: {
  getItems: () => readonly RowActionItem[];
  /** The menu is on the page (until its closing has ended). */
  onShownChange?: (shown: boolean) => void;
  children: ReactNode;
}) {
  const [shown, setShown] = useState(false);
  const show = (next: boolean) => {
    setShown(next);
    onShownChange?.(next);
  };
  return (
    <ContextMenu
      onOpenChange={(open) => open && show(true)}
      onOpenChangeComplete={(open) => !open && show(false)}
    >
      {children}
      {shown && (
        <ContextMenuContent className={ROW_MENU_WIDTH}>
          <RowMenuItems items={getItems()} kind="context" />
        </ContextMenuContent>
      )}
    </ContextMenu>
  );
}

/** The menu of a row that stands for a page: the page in a window of its own. */
export function pageMenu(path: string): RowActionItem[] {
  return [
    {
      id: "separate",
      label: separateLabel(),
      icon: <LineIcon icon={ExternalLinkIcon} />,
      group: "open",
      hotkey: MENU_KEY.newWindow,
      onSelect: () => window.open(path, "_blank", "noopener"),
    },
  ];
}

/**
 * A sidebar row's "more" menu: the ellipsis at the row's end (the kit's `SidebarMenuAction`,
 * shown on the row's hover and focus) that opens the row's whole menu from itself, so every
 * action is one visible click away rather than right-click only. Inside a `SidebarMenuItem`.
 */
export function RowActionsMenu({
  items,
  getItems,
  hasItems,
  label = S.chat.moreActions,
  onOpenChange,
  className,
}: {
  items?: readonly RowActionItem[];
  /** Classes for the "more" button (its place on a row with other actions). */
  className?: string;
  /** Lazy menu builder: invoked only once the user opens the menu. */
  getItems?: () => readonly RowActionItem[];
  /** Whether any menu item exists when using `getItems`. Defaults to true. */
  hasItems?: boolean;
  label?: string;
  onOpenChange?: (open: boolean) => void;
}) {
  const [engaged, setEngaged] = useState(false);
  /** The plain button had the focus as the menu's own took its place: pressed out of a field, it has none. */
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  // Until the menu has faded out: the entry that was pressed has the focus, and would take it along.
  const [shown, setShown] = useState(false);
  const handleOpenChange = useCallback(
    (next: boolean) => {
      setOpen(next);
      if (next) setShown(true);
      onOpenChange?.(next);
    },
    [onOpenChange],
  );
  const available = getItems ? (hasItems ?? true) : (items?.length ?? 0) > 0;
  if (!available) return null;
  // Defer mounting Base UI's DropdownMenu root/portal/menu tree until this row's ellipsis
  // button is actually interacted with, avoiding 40+ idle dropdown instances in the sidebar.
  if (!engaged) {
    const openNow = (e: SyntheticEvent) => {
      setEngaged(true);
      setFocused(document.activeElement === e.currentTarget);
      handleOpenChange(true);
    };
    return (
      <SidebarMenuAction
        showOnHover
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={false}
        onClick={openNow}
        // A right-click on the button asks for the same menu.
        onContextMenu={(e) => {
          e.preventDefault();
          openNow(e);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            openNow(e);
          }
        }}
      >
        <LineIcon icon={MoreHorizontalIcon} />
      </SidebarMenuAction>
    );
  }
  const resolved = shown ? (getItems ? getItems() : (items ?? [])) : EMPTY_ITEMS;
  return (
    <DropdownMenu
      open={open}
      onOpenChange={handleOpenChange}
      onOpenChangeComplete={(isOpen) => !isOpen && setShown(false)}
    >
      <DropdownMenuTrigger
        onContextMenu={(e) => {
          e.preventDefault();
          handleOpenChange(true);
        }}
        // It stands in for the plain button that was pressed, and takes over its focus: a dialog
        // the menu opens gives the focus back to a button that is on the page.
        render={
          <SidebarMenuAction
            autoFocus={focused}
            showOnHover
            className={className}
            aria-label={label}
          />
        }
      >
        <LineIcon icon={MoreHorizontalIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" className={ROW_MENU_WIDTH}>
        <RowMenuItems items={resolved} kind="dropdown" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const EMPTY_ITEMS: readonly RowActionItem[] = [];

/** A row menu's width, from either way in: room for the keys, and the same box for both. */
export const ROW_MENU_WIDTH = "min-w-48";

/**
 * A row whose menu is open, from either way in, is filled while it is: this is what the menu acts
 * on. A step over the hover's fill, which alone is hard to make out beside an open menu in dark.
 */
export const ROW_MENU_MARK =
  "data-popup-open:not-data-active:bg-sidebar-foreground/8 has-[~[data-popup-open],~*>[data-popup-open]]:not-data-active:bg-sidebar-foreground/8";

/** The same for a tab of the kit's `DockTabList`. */
export const TAB_MENU_MARK =
  "has-data-popup-open:text-foreground has-data-popup-open:not-has-data-active:bg-muted";
