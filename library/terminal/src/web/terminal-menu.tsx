/**
 * The right-click menus of a terminal, as data: what is on its screen, and its tab.
 */
import {
  ClipboardPasteIcon,
  CopyIcon,
  ExternalLinkIcon,
  LinkIcon,
  PlusIcon,
  TextSelectIcon,
  XIcon,
} from "lucide-react";
import { MENU_KEY, S, type RowActionItem } from "@prismshadow/penguin-web/internal";

export interface TerminalMenuActs {
  /** Given on a link the program printed. */
  link?: { external: boolean; open: () => void; copy: () => void };
  /** Given while something is selected; a Mac selects the word under a right-click. */
  onCopy?: () => void;
  /** Given where the page may read the clipboard. */
  onPaste?: () => void;
  onSelectAll: () => void;
}

/** What a right-click on the screen offers. The program that owns the mouse gets the click instead. */
export function terminalMenu({
  link,
  onCopy,
  onPaste,
  onSelectAll,
}: TerminalMenuActs): RowActionItem[] {
  const items: (RowActionItem | false)[] = [
    link !== undefined && {
      id: "open-link",
      label: link.external ? S.chat.linkMenu.openExternal : S.chat.linkMenu.openInNewTab,
      icon: <ExternalLinkIcon />,
      group: "open",
      hotkey: MENU_KEY.newWindow,
      onSelect: link.open,
    },
    onCopy !== undefined && {
      id: "copy",
      label: S.common.copy,
      icon: <CopyIcon />,
      group: "copy",
      hotkey: MENU_KEY.copy,
      onSelect: onCopy,
    },
    onPaste !== undefined && {
      id: "paste",
      label: S.terminal.touchKeys.paste,
      icon: <ClipboardPasteIcon />,
      group: "copy",
      hotkey: MENU_KEY.paste,
      onSelect: onPaste,
    },
    link !== undefined && {
      id: "copy-link",
      label: S.chat.linkMenu.copyLink,
      icon: <LinkIcon />,
      group: "copy",
      hotkey: MENU_KEY.copyLink,
      onSelect: link.copy,
    },
    {
      id: "select-all",
      label: S.archivedSessions.selectAll,
      icon: <TextSelectIcon />,
      group: "copy",
      hotkey: MENU_KEY.selectAll,
      onSelect: onSelectAll,
    },
  ];
  return items.filter((item) => item !== false);
}

/** What a right-click on a terminal's tab offers. Closing ends the shell, so it asks first. */
export function terminalTabMenu(acts: {
  onNew: () => void;
  onCopyPath: () => void;
  onClose: () => void;
}): RowActionItem[] {
  return [
    {
      id: "new",
      label: S.terminal.newShell,
      icon: <PlusIcon />,
      group: "open",
      hotkey: MENU_KEY.new,
      onSelect: acts.onNew,
    },
    {
      id: "copy-path",
      label: S.chat.copyWorkspacePath,
      icon: <CopyIcon />,
      group: "copy",
      hotkey: MENU_KEY.copy,
      onSelect: acts.onCopyPath,
    },
    {
      id: "close",
      label: S.terminal.killShell,
      icon: <XIcon />,
      group: "remove",
      hotkey: MENU_KEY.close,
      danger: true,
      onSelect: acts.onClose,
    },
  ];
}
