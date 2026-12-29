/**
 * What a menu on a thing holds (`RowActionItem`) and how it is drawn (`RowMenuItems`).
 *
 * The entries are data, apart from the menu that shows them: a right-click on the thing (or a
 * press-and-hold, or Shift+F10) and its "…" button open the same entries, with the same keys, and
 * so does any other place that shows the thing. Each entry says which group it belongs to; the
 * menu puts the groups in their one order and a line between them (lib/menu-keys.ts holds the
 * order and the keys).
 */
import { Fragment, useState, type ReactNode } from "react";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
} from "@prismshadow/penguin-kit";

import { menuGroups, type MenuGroup } from "../../lib/menu-keys";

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

/** A row menu's width, from either way in: room for the keys, and the same box for both. */
export const ROW_MENU_WIDTH = "min-w-48";

/** A tab of the kit's `DockTabList` whose menu is open is filled while it is. */
export const TAB_MENU_MARK =
  "has-data-popup-open:text-foreground has-data-popup-open:not-has-data-active:bg-muted";
