/**
 * The Files panel's context-menu body: the rows a secondary click offers, shared by the two
 * surfaces that raise one — a tree row, and the preview of the file a tree row opened. Both
 * act on a single Workspace entry, so both draw the same rows from one place and cannot
 * drift into naming the same action two ways.
 *
 * The two entries that hold for either kind come first — copy the relative path, add a
 * reference to the conversation — and the kind-specific ones follow: a folder takes a new text
 * file, a new folder and an upload, a file gives a download. Download is an `<a download>` rather
 * than a button, the same shape the preview header already uses: it is the browser's own save,
 * not a fetch the app has to run. Rename comes last for either kind, and delete, for a file,
 * after it.
 *
 * `WorkspaceNewMenuRows` is the New menu on its own — the tree pane's New button and the blank
 * space under the tree, where there is no entry to copy or add, only somewhere to create.
 *
 * The rows are the Menu rows at the small density, the one every overflow and context menu in
 * the app uses, so they read the same as the Session row's menu.
 *
 * `held` says why the rows that reach the files themselves cannot run now (the machine they are
 * on is out of reach): those rows stay in their places, disabled, and the reason closes the menu;
 * copying the path and adding it to the conversation still work.
 */
import { useId } from "react";
import { ICONS } from "../../icons/icons";
import { Menu, MenuItem, MenuSeparator } from "../../overlays/menu/menu";

/** The one Workspace entry a menu is acting on. */
export interface FileMenuTarget {
  path: string;
  kind: "dir" | "file";
}

/** The New menu's words, from the caller's dictionary. */
export interface WorkspaceNewMenuLabels {
  newTextFile: string;
  newFolder: string;
}

/** The rows' words, from the caller's dictionary. */
export interface WorkspaceFileMenuLabels extends WorkspaceNewMenuLabels {
  copyPath: string;
  addToChat: string;
  addSelectionToChat: string;
  uploadHere: string;
  download: string;
  rename: string;
  delete: string;
}

/** The two New rows: a text file and a folder, both created in the directory the caller names. */
function NewRows({
  labels,
  onNewFile,
  onNewFolder,
  heldBy,
}: {
  labels: WorkspaceNewMenuLabels;
  onNewFile: () => void;
  onNewFolder: () => void;
  /** The id of the note saying why the rows are held; absent while they run. */
  heldBy: string | undefined;
}) {
  const held = { disabled: heldBy !== undefined, "aria-describedby": heldBy };
  return (
    <>
      <MenuItem glyph={ICONS.filePlus} label={labels.newTextFile} {...held} onSelect={onNewFile} />
      <MenuItem
        glyph={ICONS.folderPlus}
        label={labels.newFolder}
        {...held}
        onSelect={onNewFolder}
      />
    </>
  );
}

/** Why the disabled rows above cannot run now, under a rule at the menu's foot. */
function HeldNote({ id, held }: { id: string; held: string | null | undefined }) {
  if (held === undefined || held === null) return null;
  return (
    <>
      <MenuSeparator />
      <p id={id} role="presentation" className="max-w-64 px-3 py-1.5 text-xs text-fg-muted">
        {held}
      </p>
    </>
  );
}

/** The New menu on its own: the tree pane's New button, and the blank space under the tree. */
export function WorkspaceNewMenuRows({
  labels,
  onNewFile,
  onNewFolder,
  held,
}: {
  labels: WorkspaceNewMenuLabels;
  onNewFile: () => void;
  onNewFolder: () => void;
  /** Why nothing can be created now; absent while it can. */
  held?: string | null;
}) {
  const note = useId();
  return (
    <Menu density="sm">
      <NewRows
        labels={labels}
        onNewFile={onNewFile}
        onNewFolder={onNewFolder}
        heldBy={held ? note : undefined}
      />
      <HeldNote id={note} held={held} />
    </Menu>
  );
}

export function WorkspaceFileMenuRows({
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
  onClose,
  held,
}: {
  target: FileMenuTarget;
  labels: WorkspaceFileMenuLabels;
  /** The file's download URL; never asked for a directory. */
  downloadHref: (path: string) => string;
  downloadName: (path: string) => string;
  onCopyPath: (target: FileMenuTarget) => void;
  /** Adds the entry to the conversation's composer; offered when given (a browser with no conversation beside it offers nothing). */
  onAddToChat?: (target: FileMenuTarget) => void;
  onUploadInto: (dir: string) => void;
  /** Creates an empty text file inside a folder; offered on folders when given. */
  onNewFile?: (dir: string) => void;
  /** Creates a folder inside a folder; offered on folders when given. */
  onNewFolder?: (dir: string) => void;
  /**
   * Adds the text selected in the preview rather than the whole file. Offered only by the
   * preview, and only while a selection actually sits inside it — a tree row has nothing
   * selected to add.
   */
  onAddSelection?: () => void;
  /**
   * Renames or moves the entry — one action, because both are the same write of a new path, and
   * offering them separately would mean asking which one the user meant. A folder moves whole.
   */
  onRename?: (target: FileMenuTarget) => void;
  /** Deletes the file, behind a confirmation and the same precondition. */
  onDelete?: (target: FileMenuTarget) => void;
  /** Dismisses the panel. The button rows close through their own handlers; the download link, which acts by navigating, has only this. */
  onClose: () => void;
  /** Why the rows that reach the files cannot run now; absent while they can. */
  held?: string | null;
}) {
  const note = useId();
  const off = !!held;
  /** A row that reaches the files: disabled while held, and described by the reason. */
  const reach = off ? { disabled: true, "aria-describedby": note } : {};
  return (
    <Menu density="sm">
      <MenuItem glyph={ICONS.copy} label={labels.copyPath} onSelect={() => onCopyPath(target)} />
      {onAddToChat !== undefined && (
        <MenuItem
          glyph={ICONS.messagePlus}
          label={labels.addToChat}
          onSelect={() => onAddToChat(target)}
        />
      )}
      {onAddSelection !== undefined && (
        <MenuItem
          glyph={ICONS.messagePlus}
          label={labels.addSelectionToChat}
          onSelect={onAddSelection}
        />
      )}
      {target.kind === "dir" ? (
        <>
          {onNewFile !== undefined && onNewFolder !== undefined && (
            <NewRows
              labels={labels}
              onNewFile={() => onNewFile(target.path)}
              onNewFolder={() => onNewFolder(target.path)}
              heldBy={off ? note : undefined}
            />
          )}
          <MenuItem
            glyph={ICONS.upload}
            label={labels.uploadHere}
            {...reach}
            onSelect={() => onUploadInto(target.path)}
          />
          {onRename !== undefined && (
            <MenuItem
              glyph={ICONS.penLine}
              label={labels.rename}
              {...reach}
              onSelect={() => onRename(target)}
            />
          )}
        </>
      ) : (
        <>
          {/* A link cannot be disabled: held, the row is a disabled button with no target. */}
          <MenuItem
            glyph={ICONS.download}
            label={labels.download}
            {...(off
              ? reach
              : { href: downloadHref(target.path), download: downloadName(target.path) })}
            onSelect={onClose}
          />
          {/* The two that change the Workspace come last, after everything that only reads it,
              and the destructive one is last of all — the furthest row from where the pointer
              lands, in the red every other overflow menu gives a delete. */}
          {onRename !== undefined && (
            <MenuItem
              glyph={ICONS.penLine}
              label={labels.rename}
              {...reach}
              onSelect={() => onRename(target)}
            />
          )}
          {onDelete !== undefined && (
            <MenuItem
              glyph={ICONS.trash}
              label={labels.delete}
              danger
              {...reach}
              onSelect={() => onDelete(target)}
            />
          )}
        </>
      )}
      <HeldNote id={note} held={held} />
    </Menu>
  );
}
