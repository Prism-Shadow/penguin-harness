/**
 * The Files panel's menus, as data: what can be done with one entry of the Workspace
 * (`fileMenu`: a tree row, or the preview of the file a tree row opened) and with a directory as
 * the place new things go (`newMenu`: the tree header's buttons, and the blank space under the
 * tree). Both surfaces act on one Workspace entry, so both take the same entries from one place
 * and cannot name the same action two ways; RowMenuItems draws them.
 *
 * Words selected in the preview come first: C copies them, and the file's path has L beside it.
 * The letters and the order are the app's (lib/menu-keys.ts). Rename and delete ask first, in the
 * panel's dialogs.
 */
import {
  CopyIcon,
  DownloadIcon,
  FileIcon,
  FilePlusIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  MessageSquarePlusIcon,
  PenLineIcon,
  QuoteIcon,
  RefreshCwIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { MENU_KEY, S } from "@prismshadow/penguin-web/internal";
import type { RowActionItem } from "@prismshadow/penguin-web/internal";

/** The one Workspace entry a menu is acting on. */
export interface FileMenuTarget {
  path: string;
  kind: "dir" | "file";
}

/** What the panel can do with the entry; what is left out is not offered. */
export interface FileMenuActs {
  /** Shows the file; left out where it is the one on screen. */
  onOpen?: ((path: string) => void) | undefined;
  /** Shows the file in the machine's file manager (the desktop app's own window). */
  onReveal?: ((path: string) => void) | undefined;
  onCopyPath: (target: FileMenuTarget) => void;
  /** Downloads the file through the app's downloader, which lists it with its progress; never asked for a directory. */
  onDownload: (path: string) => void;
  /** Adds the entry to the conversation's composer. */
  onAddToChat?: ((target: FileMenuTarget) => void) | undefined;
  /** Copies the text selected in the preview; given while there is one, as is the next. */
  onCopySelection?: (() => void) | undefined;
  /** Adds that text to the composer rather than the whole file. */
  onAddSelection?: (() => void) | undefined;
  /** What a folder takes in; given for a folder. */
  into?: ((dir: string) => NewMenuActs) | undefined;
  /** Renames or moves the entry — one action, the same write of a new path. A folder moves whole. */
  onRename?: ((target: FileMenuTarget) => void) | undefined;
  /** Deletes the file, behind a confirmation and the same precondition. */
  onDelete?: ((target: FileMenuTarget) => void) | undefined;
}

export interface NewMenuActs {
  onNewFile: () => void;
  onNewFolder: () => void;
  onUpload: () => void;
  /** An upload is running: another can't start, and the entry counts it. */
  uploading?: string | undefined;
  onRefresh?: (() => void) | undefined;
}

/** What goes into a directory: a text file, a folder, files from this device. */
export function newMenu(
  { onNewFile, onNewFolder, onUpload, uploading, onRefresh }: NewMenuActs,
  uploadLabel: string = S.files.upload,
): RowActionItem[] {
  return [
    {
      id: "new-file",
      label: S.files.newTextFile,
      icon: <FilePlusIcon />,
      group: "open",
      hotkey: MENU_KEY.new,
      onSelect: onNewFile,
    },
    {
      id: "new-folder",
      label: S.files.newFolder,
      icon: <FolderPlusIcon />,
      group: "open",
      hotkey: MENU_KEY.newFolder,
      onSelect: onNewFolder,
    },
    {
      id: "upload",
      label: uploadLabel,
      icon: <UploadIcon />,
      group: "open",
      hotkey: MENU_KEY.upload,
      ...(uploading !== undefined ? { disabled: uploading } : {}),
      onSelect: onUpload,
    },
    ...(onRefresh
      ? [
          {
            id: "refresh",
            label: S.files.refresh,
            icon: <RefreshCwIcon />,
            group: "change",
            hotkey: MENU_KEY.reload,
            onSelect: onRefresh,
          } satisfies RowActionItem,
        ]
      : []),
  ];
}

/** What can be done with one entry: a file is opened and fetched, a folder takes things in. */
export function fileMenu(target: FileMenuTarget, acts: FileMenuActs): RowActionItem[] {
  const { path } = target;
  const file = target.kind === "file";
  const entries: (RowActionItem | false | undefined)[] = [
    acts.onCopySelection && {
      id: "copy-selection",
      label: S.common.copy,
      icon: <CopyIcon />,
      group: "selection",
      hotkey: MENU_KEY.copy,
      onSelect: acts.onCopySelection,
    },
    acts.onAddSelection && {
      id: "add-selection",
      label: S.files.addSelectionToChat,
      icon: <QuoteIcon />,
      group: "selection",
      hotkey: MENU_KEY.quote,
      onSelect: acts.onAddSelection,
    },
    file &&
      acts.onOpen && {
        id: "open",
        label: S.common.open,
        icon: <FileIcon />,
        group: "open",
        hotkey: MENU_KEY.open,
        onSelect: () => acts.onOpen!(path),
      },
    file &&
      acts.onReveal && {
        id: "reveal",
        label: S.files.revealInFolder,
        icon: <FolderOpenIcon />,
        group: "open",
        hotkey: MENU_KEY.browse,
        onSelect: () => acts.onReveal!(path),
      },
    ...(!file && acts.into ? newMenu(acts.into(path), S.files.uploadHere) : []),
    acts.onAddToChat && {
      id: "add",
      label: S.files.addToChat,
      icon: <MessageSquarePlusIcon />,
      group: "copy",
      hotkey: MENU_KEY.addToChat,
      onSelect: () => acts.onAddToChat!(target),
    },
    {
      id: "copy-path",
      label: S.files.copyPath,
      icon: <CopyIcon />,
      group: "copy",
      hotkey: acts.onCopySelection ? MENU_KEY.copyLink : MENU_KEY.copy,
      onSelect: () => acts.onCopyPath(target),
    },
    file && {
      id: "download",
      label: S.files.download,
      icon: <DownloadIcon />,
      group: "copy",
      hotkey: MENU_KEY.download,
      onSelect: () => acts.onDownload(path),
    },
    acts.onRename && {
      id: "rename",
      label: S.files.renameTitle,
      icon: <PenLineIcon />,
      group: "change",
      hotkey: MENU_KEY.rename,
      onSelect: () => acts.onRename!(target),
    },
    file &&
      acts.onDelete && {
        id: "delete",
        label: S.common.delete,
        icon: <Trash2Icon />,
        group: "remove",
        hotkey: MENU_KEY.remove,
        danger: true,
        onSelect: () => acts.onDelete!(target),
      },
  ];
  return entries.filter((entry) => typeof entry === "object");
}
