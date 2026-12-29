/**
 * The menus of the things the sidebar lists: a conversation, a folder (a Workspace), an Agent.
 *
 * One definition per kind, as data: it takes the thing and what the caller can do, and returns the
 * entries with their words, keys and state (`RowActionItem`). A right-click on the row, the row's
 * "…" button and any other place that shows the same thing (search) open these same entries.
 */
import type { ComponentProps } from "react";
import {
  CopyIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  SettingsIcon,
  SquarePenIcon,
  TrashIcon,
} from "kubai-icons-react/line";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import {
  CONTEXT_MENU_ACTIONS,
  LineIcon,
  MENU_KEY,
  RegistryIcon,
  S,
  sessionRowActions,
} from "@prismshadow/penguin-web/internal";
import type {
  RowActionItem,
  SessionRowAction,
  SessionRowEntry,
  WorkspaceEntryHost,
  WorkspaceGroupEntry,
  WorkspaceTarget,
} from "@prismshadow/penguin-web/internal";

/**
 * A conversation's menu. `run` says what each action does here; an action left out is not in the
 * menu. A contributed entry (messaging's remote control) stands where the built-in of its id
 * stands, else with the ones that change the conversation.
 */
export function conversationMenu(
  session: SessionInfo,
  {
    pinned,
    run,
    entries = [],
    onEntry,
  }: {
    pinned: boolean;
    run: Partial<Record<SessionRowAction, () => void>>;
    entries?: readonly SessionRowEntry[];
    /** Opens a contributed entry's dialog on this conversation. */
    onEntry?: (id: string) => void;
  },
): RowActionItem[] {
  const contributed = new Map(
    entries.map((entry): [string, RowActionItem] => [
      entry.id,
      {
        id: entry.id,
        label: entry.label(),
        icon: <RegistryIcon name={entry.icon} />,
        group: "change",
        ...(entry.hotkey !== undefined ? { hotkey: entry.hotkey } : {}),
        onSelect: () => onEntry?.(entry.id),
      },
    ]),
  );
  // A fork is cut at a finished reply, while nothing is being written.
  const blocked =
    session.status === "running"
      ? S.chat.statusRunning
      : session.status === "compacting"
        ? S.chat.statusCompacting
        : session.hasTrace
          ? undefined
          : S.chat.forkNoReply;
  const builtIn = sessionRowActions(
    CONTEXT_MENU_ACTIONS.filter((action) => run[action] !== undefined || contributed.has(action)),
    { pinned, ...(blocked !== undefined ? { forkBlocked: blocked } : {}) },
    (action) => run[action]?.(),
  ).map((item) => {
    const replacement = contributed.get(item.id);
    contributed.delete(item.id);
    return replacement ?? item;
  });
  return [...builtIn, ...contributed.values()];
}

/** An entry the menus below have built in. */
const entryOf = (
  id: string,
  label: string,
  icon: ComponentProps<typeof LineIcon>["icon"],
  group: RowActionItem["group"],
  hotkey: string,
  onSelect: () => void,
): RowActionItem => ({ id, label, icon: <LineIcon icon={icon} />, group, hotkey, onSelect });

/** What a folder's and an Agent's menu lead with. */
const newChatAndPin = (pinned: boolean, onNewChat: () => void, onTogglePin: () => void) => [
  entryOf("new-chat", S.chat.newSessionMenu, SquarePenIcon, "open", MENU_KEY.new, onNewChat),
  entryOf(
    "pin",
    pinned ? S.chat.unpinSession : S.chat.pinSession,
    pinned ? PinOffIcon : PinIcon,
    "change",
    MENU_KEY.pin,
    onTogglePin,
  ),
];

const deleteEntry = (label: string, onDelete: () => void): RowActionItem => ({
  ...entryOf("delete", label, TrashIcon, "remove", MENU_KEY.remove, onDelete),
  danger: true,
});

/**
 * A folder's menu. The merged temporary group is no one directory (`target` null), so it offers
 * the new chat and the pin alone. Renaming names it in the sidebar, and deleting takes it off the
 * list and archives its conversations: the files on disk stay, which its words say.
 */
export function folderMenu({
  pinned,
  target,
  host,
  entries = [],
  onNewChat,
  onTogglePin,
  onRename,
  onCopyPath,
  onDelete,
}: {
  pinned: boolean;
  target: WorkspaceTarget | null;
  host: WorkspaceEntryHost;
  /** The contributed entries (browse its files). */
  entries?: readonly WorkspaceGroupEntry[];
  /** A new chat in this folder, on its machine. */
  onNewChat: () => void;
  onTogglePin: () => void;
  onRename: () => void;
  onCopyPath: () => void;
  onDelete: () => void;
}): RowActionItem[] {
  const items = newChatAndPin(pinned, onNewChat, onTogglePin);
  if (target === null) return items;
  return [
    ...items,
    ...entries.map((entry): RowActionItem => ({
      id: entry.id,
      label: entry.label(),
      icon: <RegistryIcon name={entry.icon} />,
      group: "open",
      ...(entry.hotkey !== undefined ? { hotkey: entry.hotkey } : {}),
      onSelect: () => entry.run(target, host),
    })),
    entryOf("rename", S.common.rename, PencilIcon, "change", MENU_KEY.rename, onRename),
    entryOf("copy-path", S.chat.copyWorkspacePath, CopyIcon, "copy", MENU_KEY.copy, onCopyPath),
    deleteEntry(S.chat.deleteWorkspace, onDelete),
  ];
}

/** A parked draft's menu. A click on the row opens it, so what is left is to discard it. */
export function draftMenu({ onDelete }: { onDelete: () => void }): RowActionItem[] {
  return [deleteEntry(S.chat.deleteDraft, onDelete)];
}

/** An Agent's menu in the list: a new chat with it, its pin, its settings. */
export function agentMenu({
  pinned,
  onNewChat,
  onTogglePin,
  onSettings,
}: {
  pinned: boolean;
  onNewChat: () => void;
  onTogglePin: () => void;
  onSettings: () => void;
}): RowActionItem[] {
  return [
    ...newChatAndPin(pinned, onNewChat, onTogglePin),
    entryOf("settings", S.common.settings, SettingsIcon, "change", MENU_KEY.settings, onSettings),
  ];
}
