/**
 * The menus of the things the sidebar lists: a conversation, a folder (a Workspace), an Agent.
 *
 * One definition per kind, as data: it takes the thing and what the caller can do, and returns the
 * entries with their words, keys and state (`RowActionItem`). A right-click on the row, the row's
 * "…" button and any other place that shows the same thing (search) open these same entries.
 */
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

/** The new chat a folder's or an Agent's menu leads with. */
const newChatEntry = (onSelect: () => void): RowActionItem => ({
  id: "new-chat",
  label: S.chat.newSessionMenu,
  icon: <LineIcon icon={SquarePenIcon} />,
  group: "open",
  hotkey: MENU_KEY.new,
  onSelect,
});

const pinEntry = (pinned: boolean, onSelect: () => void): RowActionItem => ({
  id: "pin",
  label: pinned ? S.chat.unpinSession : S.chat.pinSession,
  icon: <LineIcon icon={pinned ? PinOffIcon : PinIcon} />,
  group: "change",
  hotkey: MENU_KEY.pin,
  onSelect,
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
  const items = [newChatEntry(onNewChat), pinEntry(pinned, onTogglePin)];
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
    {
      id: "rename",
      label: S.common.rename,
      icon: <LineIcon icon={PencilIcon} />,
      group: "change",
      hotkey: MENU_KEY.rename,
      onSelect: onRename,
    },
    {
      id: "copy-path",
      label: S.chat.copyWorkspacePath,
      icon: <LineIcon icon={CopyIcon} />,
      group: "copy",
      hotkey: MENU_KEY.copy,
      onSelect: onCopyPath,
    },
    {
      id: "delete",
      label: S.chat.deleteWorkspace,
      icon: <LineIcon icon={TrashIcon} />,
      group: "remove",
      hotkey: MENU_KEY.remove,
      danger: true,
      onSelect: onDelete,
    },
  ];
}

/** A parked draft's menu. A click on the row opens it, so what is left is to discard it. */
export function draftMenu({ onDelete }: { onDelete: () => void }): RowActionItem[] {
  return [
    {
      id: "delete",
      label: S.chat.deleteDraft,
      icon: <LineIcon icon={TrashIcon} />,
      group: "remove",
      hotkey: MENU_KEY.remove,
      danger: true,
      onSelect: onDelete,
    },
  ];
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
    newChatEntry(onNewChat),
    pinEntry(pinned, onTogglePin),
    {
      id: "settings",
      label: S.common.settings,
      icon: <LineIcon icon={SettingsIcon} />,
      group: "change",
      hotkey: MENU_KEY.settings,
      onSelect: onSettings,
    },
  ];
}
