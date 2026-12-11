/**
 * The Files panel's menu rows: what a secondary click offers on a tree row and on the preview of
 * the file a tree row opened (`FileMenuItems`), and the New rows of the tree header's New menu and
 * of the blank space under the tree (`NewMenuItems`). Both surfaces act on one Workspace entry, so
 * both draw the same rows from one place and cannot name the same action two ways.
 *
 * The two entries that hold for either kind come first — copy the relative path, add a reference
 * to the conversation — and the kind-specific ones follow: a folder takes a new text file, a new
 * folder and an upload, a file gives a download. Download is an `<a download>`: the browser's own
 * save, not a fetch the app has to run. Rename comes last for either kind, and delete, for a file,
 * after it, in the destructive variant.
 *
 * The rows are drawn with the menu's own item part (`Item`: the kit's `ContextMenuItem` or
 * `DropdownMenuItem`), which closes the menu as it acts.
 */
import type { ComponentType, ReactElement, ReactNode } from "react";
import {
  CopyIcon,
  DownloadIcon,
  FilePlusIcon,
  FolderPlusIcon,
  MessageSquarePlusIcon,
  PenLineIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";

/** The one Workspace entry a menu is acting on. */
export interface FileMenuTarget {
  path: string;
  kind: "dir" | "file";
}

/** The rows' words, from the caller's dictionary. */
export interface FileMenuLabels {
  newTextFile: string;
  newFolder: string;
  copyPath: string;
  addToChat: string;
  addSelectionToChat: string;
  uploadHere: string;
  download: string;
  rename: string;
  delete: string;
}

/** The menu's item part: the kit's `ContextMenuItem` or `DropdownMenuItem`. */
export type MenuItemPart = ComponentType<{
  onSelect?: (event: Event) => void;
  variant?: "default" | "destructive";
  render?: ReactElement;
  children?: ReactNode;
}>;

/** The two New rows: a text file and a folder, both created where the caller says. */
export function NewMenuItems({
  Item,
  labels,
  onNewFile,
  onNewFolder,
}: {
  Item: MenuItemPart;
  labels: Pick<FileMenuLabels, "newTextFile" | "newFolder">;
  onNewFile: () => void;
  onNewFolder: () => void;
}) {
  return (
    <>
      <Item onSelect={onNewFile}>
        <FilePlusIcon />
        {labels.newTextFile}
      </Item>
      <Item onSelect={onNewFolder}>
        <FolderPlusIcon />
        {labels.newFolder}
      </Item>
    </>
  );
}

export function FileMenuItems({
  Item,
  target,
  labels,
  downloadHref,
  downloadName,
  onCopyPath,
  onAddToChat,
  onUploadInto,
  onNewFile,
  onNewFolder,
  onAddSelection,
  onRename,
  onDelete,
}: {
  Item: MenuItemPart;
  target: FileMenuTarget;
  labels: FileMenuLabels;
  /** The file's download URL; never asked for a directory. */
  downloadHref: (path: string) => string;
  downloadName: (path: string) => string;
  onCopyPath: (target: FileMenuTarget) => void;
  /** Adds the entry to the conversation's composer; offered when given. */
  onAddToChat?: (target: FileMenuTarget) => void;
  onUploadInto: (dir: string) => void;
  /** Creates an empty text file inside a folder; offered on folders when given. */
  onNewFile?: (dir: string) => void;
  /** Creates a folder inside a folder; offered on folders when given. */
  onNewFolder?: (dir: string) => void;
  /** Adds the text selected in the preview rather than the whole file; offered while there is one. */
  onAddSelection?: () => void;
  /** Renames or moves the entry — one action, the same write of a new path. A folder moves whole. */
  onRename?: (target: FileMenuTarget) => void;
  /** Deletes the file, behind a confirmation and the same precondition. */
  onDelete?: (target: FileMenuTarget) => void;
}) {
  return (
    <>
      <Item onSelect={() => onCopyPath(target)}>
        <CopyIcon />
        {labels.copyPath}
      </Item>
      {onAddToChat !== undefined && (
        <Item onSelect={() => onAddToChat(target)}>
          <MessageSquarePlusIcon />
          {labels.addToChat}
        </Item>
      )}
      {onAddSelection !== undefined && (
        <Item onSelect={onAddSelection}>
          <MessageSquarePlusIcon />
          {labels.addSelectionToChat}
        </Item>
      )}
      {target.kind === "dir" ? (
        <>
          {onNewFile !== undefined && onNewFolder !== undefined && (
            <NewMenuItems
              Item={Item}
              labels={labels}
              onNewFile={() => onNewFile(target.path)}
              onNewFolder={() => onNewFolder(target.path)}
            />
          )}
          <Item onSelect={() => onUploadInto(target.path)}>
            <UploadIcon />
            {labels.uploadHere}
          </Item>
          {onRename !== undefined && (
            <Item onSelect={() => onRename(target)}>
              <PenLineIcon />
              {labels.rename}
            </Item>
          )}
        </>
      ) : (
        <>
          <Item
            render={<a href={downloadHref(target.path)} download={downloadName(target.path)} />}
          >
            <DownloadIcon />
            {labels.download}
          </Item>
          {/* The two that change the Workspace come last, after everything that only reads it,
              and the destructive one is last of all. */}
          {onRename !== undefined && (
            <Item onSelect={() => onRename(target)}>
              <PenLineIcon />
              {labels.rename}
            </Item>
          )}
          {onDelete !== undefined && (
            <Item variant="destructive" onSelect={() => onDelete(target)}>
              <Trash2Icon />
              {labels.delete}
            </Item>
          )}
        </>
      )}
    </>
  );
}
