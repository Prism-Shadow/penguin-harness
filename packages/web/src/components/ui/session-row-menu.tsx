/**
 * Actions on a sidebar Session row, and the two surfaces that offer them.
 *
 * The row carries a **pared-back hover affordance** and a **full context menu**, and this
 * module owns which actions belong to each so the two cannot drift:
 *
 * - Hovering or focusing a row reveals its "more" button, which opens the row's menu from
 *   itself: the menu carries configuration actions (messaging binding) that right-click
 *   alone would leave undiscoverable, so the pointer entry is the ellipsis.
 * - Right-clicking a row (or holding it on touch, Shift+F10 on the keyboard, or clicking
 *   the ellipsis) opens the whole set — pin, rename, messaging, archive, copy id, delete —
 *   as a labelled menu.
 *
 * Rename therefore keeps a home: every Session must stay renamable, archivable and
 * deletable, and paring the hover affordance down would otherwise have dropped rename
 * off the row entirely.
 *
 * The surfaces are the kit's, as its session-list block draws them: a `ContextMenu` on the row
 * and a `DropdownMenu` from the row's `SidebarMenuAction`; this module says which actions they
 * carry, in what words and with which icons.
 */
import { Fragment, type ReactNode } from "react";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  ArchiveIcon,
  CopyIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SendIcon,
  TrashIcon,
} from "kubai-icons-react/line";
import {
  ContextMenuItem,
  ContextMenuSeparator,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  SidebarMenuAction,
} from "@prismshadow/penguin-kit";
// p4: legacy — the two exports at the end of this file keep the company desk rows
// (library/organization, slice 4) on the UI package until they move to the kit parts above them.
import {
  ICONS,
  MenuItem,
  RowHoverActions as UiRowHoverActions,
  type AnchorRect,
} from "@prismshadow/penguin-ui";

import { S } from "../../lib/strings";
import { LineIcon } from "./group-list";

/** One thing a Session row can do to its Session. */
export type SessionRowAction = "pin" | "rename" | "copy" | "messaging" | "archive" | "delete";

/**
 * Row state the labels read (the pin toggle flips on it). A row the sidebar draws is never
 * archived — an archived Session is listed on the archive page — so archive is always the
 * action, never its undo.
 */
export interface SessionRowState {
  pinned: boolean;
}

/**
 * The context menu's actions. The order runs from the actions that change the Session to the
 * one that ends it: pin, rename and the messaging binding first, then archive, then copying
 * the id — the one row that changes nothing, kept between archive and delete — and delete
 * last.
 */
export const CONTEXT_MENU_ACTIONS = [
  "pin",
  "rename",
  "messaging",
  "archive",
  "copy",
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
  /** Destructive: the destructive menu row. */
  danger: boolean;
}

/** Label + icon for one action, given the state of the row it sits on. */
export function sessionRowMenuItem(
  action: SessionRowAction,
  state: SessionRowState,
): SessionRowMenuItem {
  switch (action) {
    case "pin":
      return {
        label: state.pinned ? S.chat.unpinSession : S.chat.pinSession,
        icon: state.pinned ? PinOffIcon : PinIcon,
        danger: false,
      };
    case "rename":
      return { label: S.chat.renameSession, icon: PencilIcon, danger: false };
    case "copy":
      // The same icon and label the details card's Session id row carries: one copy
      // affordance for one value, wherever the reader meets it.
      return { label: S.chat.copySessionId, icon: CopyIcon, danger: false };
    case "messaging":
      // Same paper plane the session row flies when it is actually relaying: the menu entry
      // and the mark it produces are one feature, and a reader should not have to learn two
      // shapes for it.
      return { label: S.messaging.bindAction, icon: SendIcon, danger: false };
    case "archive":
      return { label: S.chat.archiveSession, icon: ArchiveIcon, danger: false };
    case "delete":
      return { label: S.chat.deleteSession, icon: TrashIcon, danger: true };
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
  /** Destructive: the destructive menu row. */
  danger?: boolean;
  /** Starts another group in the menu: a rule is drawn above its row. */
  separated?: boolean;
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
      id: action,
      label: item.label,
      icon: <LineIcon icon={item.icon} />,
      danger: item.danger,
      onSelect: () => run(action),
    };
  });
}

/**
 * A row's menu body: one labelled item per action, a rule above each that starts a group. The
 * same items serve the right-click menu (`kind="context"`) and the ellipsis menu.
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
  return (
    <>
      {items.map((item) => (
        <Fragment key={item.id}>
          {item.separated === true && <Separator />}
          <Item
            variant={item.danger === true ? "destructive" : "default"}
            onClick={item.onSelect}
          >
            {item.icon}
            <span>{item.label}</span>
          </Item>
        </Fragment>
      ))}
    </>
  );
}

/**
 * A sidebar row's "more" menu: the ellipsis at the row's end (the kit's `SidebarMenuAction`,
 * shown on the row's hover and focus) that opens the row's whole menu from itself, so every
 * action is one visible click away rather than right-click only. Inside a `SidebarMenuItem`.
 */
export function RowActionsMenu({
  items,
  label = S.chat.moreActions,
}: {
  items: readonly RowActionItem[];
  label?: string;
}) {
  if (items.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<SidebarMenuAction showOnHover aria-label={label} />}>
        <LineIcon icon={MoreHorizontalIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start">
        <RowMenuItems items={items} kind="dropdown" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ------------------------------------------------------------------------------------ legacy

/** The UI package's glyph per action, for the legacy surfaces below. */
const LEGACY_GLYPH: Record<SessionRowAction, string> = {
  pin: ICONS.pin,
  rename: ICONS.pencil,
  copy: ICONS.copy,
  messaging: ICONS.paperPlane,
  archive: ICONS.archive,
  delete: ICONS.trash,
};

/**
 * The context menu's body on the UI package's menu: one labelled row per action, in the given
 * order. Legacy: the company desk rows' menu until it moves to `RowMenuItems`.
 */
export function SessionRowMenuRows({
  actions,
  state,
  onRun,
}: {
  actions: readonly SessionRowAction[];
  state: SessionRowState;
  onRun: (action: SessionRowAction) => void;
}) {
  return (
    <>
      {actions.map((action) => {
        const item = sessionRowMenuItem(action, state);
        return (
          <MenuItem
            key={action}
            density="sm"
            glyph={LEGACY_GLYPH[action]}
            label={item.label}
            danger={item.danger}
            onSelect={() => onRun(action)}
          />
        );
      })}
    </>
  );
}

/**
 * The hover affordance on the UI package, for a company desk row. Legacy: until those rows move
 * to `RowHoverActions` above.
 */
export function SessionRowHoverActions({
  actions,
  state,
  onRun,
  onMore,
}: {
  actions: readonly SessionRowAction[];
  state: SessionRowState;
  onRun: (action: SessionRowAction) => void;
  /** Opens the row's context menu anchored at the ellipsis button's own box. */
  onMore: (anchor: AnchorRect) => void;
}) {
  return (
    <UiRowHoverActions
      actions={actions.map((action) => {
        const item = sessionRowMenuItem(action, state);
        return {
          id: action,
          label: item.label,
          glyph: LEGACY_GLYPH[action],
          danger: item.danger,
          onSelect: () => onRun(action),
        };
      })}
      moreLabel={S.chat.moreActions}
      onMore={onMore}
    />
  );
}
