/**
 * A group's "more" menu at the end of its row (the kit's `DropdownMenu` from the row's
 * `SidebarMenuAction`, shown on hover and focus): a new chat in the group first, then pin or
 * unpin, then what the group's kind offers — an Agent's settings; a Workspace's contributed
 * entries (browse its files), rename and delete. One menu instead of a row of buttons, so the row
 * keeps its room for the name; a pinned group says so at the row's end with a mark.
 */
import { useContext } from "react";
import {
  MoreHorizontalIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SquarePenIcon,
  TrashIcon,
} from "kubai-icons-react/line";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  SidebarMenuAction,
} from "@prismshadow/penguin-kit";
import { LineIcon, RegistryIcon, RowMenuItems, S } from "@prismshadow/penguin-web/internal";
import type {
  RowActionItem,
  WorkspaceEntryHost,
  WorkspaceTarget,
} from "@prismshadow/penguin-web/internal";

import { MainRowExtensions } from "./index";

/** The new chat a group's menu leads with: in its Workspace, or with its Agent. */
export function groupNewChatItem(label: string, onSelect: () => void): RowActionItem {
  return { id: "new-chat", label, icon: <LineIcon icon={SquarePenIcon} />, onSelect };
}

/** The pin toggle of every group's menu. */
export function groupPinItem(pinned: boolean, onToggle: () => void): RowActionItem {
  return {
    id: "pin",
    label: pinned ? S.nav.unpinGroup : S.nav.pinGroup,
    icon: <LineIcon icon={pinned ? PinOffIcon : PinIcon} />,
    onSelect: onToggle,
  };
}

export function GroupMenu({
  items,
  label = S.chat.workspaceMenu,
}: {
  items: readonly RowActionItem[];
  /** The trigger's name and tooltip. */
  label?: string;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<SidebarMenuAction showOnHover aria-label={label} />}>
        <LineIcon icon={MoreHorizontalIcon} />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="right" align="start" className="min-w-40">
        <RowMenuItems items={items} kind="dropdown" />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A Workspace group's menu: a new chat in it, pin, the contributed entries (browse its files), rename (naming an
 * unregistered group registers it) and delete (which archives its active conversations), last
 * and apart. The merged temporary group is no one directory, so it offers the new chat and pin alone.
 */
export function WorkspaceGroupMenu({
  onNewChat,
  pinned,
  onTogglePin,
  target,
  host,
  onRename,
  onDelete,
}: {
  /** A new chat in this Workspace, on its machine. */
  onNewChat: () => void;
  pinned: boolean;
  onTogglePin: () => void;
  /** Null for the merged temporary group. */
  target: WorkspaceTarget | null;
  host: WorkspaceEntryHost;
  onRename: () => void;
  onDelete: () => void;
}) {
  const extensions = useContext(MainRowExtensions);
  if (extensions === null) throw new Error("Workspace menu mounted outside contributed list");
  const items: RowActionItem[] = [
    groupNewChatItem(S.chat.newSessionInWorkspace, onNewChat),
    groupPinItem(pinned, onTogglePin),
  ];
  if (target !== null) {
    items.push(
      ...extensions.rows.workspaceEntries.map((entry, i) => ({
        id: entry.id,
        label: entry.label(),
        icon: <RegistryIcon name={entry.icon} />,
        ...(i === 0 ? { separated: true } : {}),
        onSelect: () => entry.run(target, host),
      })),
      {
        id: "rename",
        label: S.chat.renameWorkspace,
        icon: <LineIcon icon={PencilIcon} />,
        ...(extensions.rows.workspaceEntries.length === 0 ? { separated: true } : {}),
        onSelect: onRename,
      },
      {
        id: "delete",
        label: S.chat.deleteWorkspace,
        icon: <LineIcon icon={TrashIcon} />,
        danger: true,
        separated: true,
        onSelect: onDelete,
      },
    );
  }
  return <GroupMenu items={items} />;
}
