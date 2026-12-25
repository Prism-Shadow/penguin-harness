/**
 * Workspace file browser (the Files panel): a directory tree on the left, listing each
 * directory the first time it opens, and a preview of the selected file on the right —
 * Markdown / HTML rendered with a source toggle, text inline (highlighted), images inline
 * (click to zoom), PDF embedded, video and audio in the browser's own player (streamed from the
 * content URL, never read into the page), everything else offered as a download. Text files can
 * be edited in place: Edit — one button, in the path row, whichever view is on screen — swaps
 * the preview for a plain textarea, Save writes the file back
 * through the content endpoint, and unsaved changes are guarded wherever they could be
 * lost. The editor keeps its place as a code editor does — it opens where the preview was
 * scrolled, a save leaves it open with caret and scroll untouched, and when a finished turn
 * rewrote the file under an editor holding nothing unsaved, it takes the new text in place.
 * OS files dropped anywhere on the panel upload into the current directory — onto a folder
 * row, into that folder. New text files and folders are made from the tree header's New
 * menu, a folder's menu or the blank space under the tree; folders rename and move whole.
 *
 * The panel is addressed by its scope (api/workspace-files.ts): a Session's Workspace on the
 * chat page, or a directory named by its path on the new-chat draft, where no Session exists
 * yet. Everything below follows the scope; a new scope starts the panel over.
 *
 * A search box above the tree filters the rows the lazy tree has already loaded. The tree
 * can be hidden (toolbar toggle, shown by default), and the divider between the two panes
 * sets its width; both, and the editor's soft-wrap toggle, are browser preferences.
 * The panel's width is the dock's, which may be far narrower than the viewport, so the
 * layout follows a measured width rather than a viewport breakpoint: below
 * TREE_LAYOUT_MIN_WIDTH the panes stop sharing the row and the tree and the preview show
 * one at a time — selecting a file replaces the tree, Back returns to it, and the divider
 * has nothing to divide. Path scoping is the server's job (including creating missing
 * parent directories inside the sandbox).
 *
 * The toolbar is one row that never wraps: the breadcrumbs read the current path (the tree
 * beside them is what navigates), and when the path outgrows the space its leading segments
 * collapse into a single "…" so Refresh and Upload keep their places.
 *
 * A secondary click carries the panel's per-entry actions — copy the relative path, add a
 * `@path` reference to the conversation, upload into a folder, download a file — on the tree
 * rows and again on the preview body, where the file it acts on is the one being previewed
 * and a selection inside it can be added as a fenced block instead of the whole file. Two
 * gestures reach nothing and are left to the browser on purpose: inside the HTML and PDF
 * previews, which are iframes no handler on this side can hear, and inside the in-place
 * editor, where the native menu is how text gets pasted.
 *
 * A Workspace on another machine waits for that machine while it is out of reach rather than
 * failing: a read that never reached the machine says nothing of its own, the machine's cover
 * (`MachineCover`, the words a remote conversation's input box and dock use) stands over the
 * panel, which stays mounted under it with everything it holds — or the dock's own cover does,
 * in a remote conversation, and the panel adds none — and once the machine is back what is on
 * screen is read afresh in place, an editor's unsaved text untouched. Whether a read failed for
 * the machine or the machine answered is decided from the machines account and the failure's
 * code (`useMachineReach`); the machine's own answers, and every write, are said as before.
 *
 * This file is the container: it lists, fetches, edits, uploads and guards. What the panel looks
 * like is drawn on the kit in files/ — the tree pane (`TreePane` over `FileTree`), the preview pane
 * (`PreviewPane`, with `FileEditor` in it while a file is edited), the resizable split
 * between them and the path strip (`FilesPanes`, `FilesToolbar`), the drop feedback
 * (the kit's `FileUploadOverlay`), the file menus' entries (`fileMenu`) and the dialogs (`ConfirmDialog`,
 * `FormDialog`).
 */
import {
  startTransition,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent as ReactDragEvent,
  type ReactNode,
} from "react";

import {
  Button,
  CoveredPane,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Field,
  FieldDescription,
  FieldLabel,
  FileUploadOverlay,
  Input,
  Segmented,
  SegmentedItem,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  useCopyToClipboard,
} from "@prismshadow/penguin-kit";
import {
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  ExternalLinkIcon,
  FolderOpenIcon,
  MoreHorizontalIcon,
  PaperclipIcon,
  PenLineIcon,
  PlusIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
  WrapTextIcon,
} from "lucide-react";
import {
  LiveSize,
  keepReadingPlace,
  languageForFileName,
  readCodePlace,
  restoreCodePlace,
  toastError,
  toastInfo,
  toastSuccess,
  useMarkdownReader,
  type CodePlace,
  type KeptPlace,
  type ReadingPlace,
} from "@prismshadow/penguin-ui";
import type { Components } from "react-markdown";

import type {
  WorkspaceFileEntry,
  WorkspaceSearchHit,
} from "@prismshadow/penguin-library-workspace/types";
import {
  ApiError,
  apiErrorText,
  isPassingFailure,
  copyAndSay,
  filesApi,
  filesScopeKey,
  useAuth,
  ROW_MENU_WIDTH,
  RowMenuItems,
  S,
  isDesktopShellWindow,
  useReaderFind,
  isShortcut,
  currentPlatform,
  keymap,
  joinWorkspacePath,
  dropRegionAction,
  isFileDrag,
  MB_BYTES,
  splitBySize,
  DEFAULT_TEXT_FILE_NAME,
  TEXT_PREVIEW_LIMIT,
  WORKSPACE_UPLOAD_LIMIT_MB,
  ancestorDirs,
  baseName,
  canEditPreview,
  dropTargetDir,
  expandTo,
  searchRows,
  flattenTree,
  isDirty,
  isWithin,
  movedListings,
  movedPath,
  movedSet,
  needsDiscardConfirm,
  newEntryName,
  parentDir,
  pathReference,
  previewKindFor,
  readWrapLines,
  readTreeVisible,
  readTreeWidth,
  resolveRelative,
  selectionBlock,
  stemEnd,
  upsertEntry,
  withExpanded,
  writeWrapLines,
  writeTreeVisible,
  writeTreeWidth,
  fetchTextPreview,
  fileState,
  onSelection,
  restoreSelection,
  setCloseGuard,
  toastApiError,
  failureNode,
  useProjectIfAny,
  usePageWorkspace,
  startDownload,
} from "@prismshadow/penguin-web/internal";
import {
  QUIET_MS,
  MachineCover,
  currentDockScope,
  tabKey,
  useDockCovered,
  useMachineReach,
} from "@prismshadow/penguin-library-session/web";
import { isPanelOpen } from "@prismshadow/penguin-library-session/web/dock/dock-state";
import { useDockArea } from "@prismshadow/penguin-library-session/web/dock/dock-panel-bodies";
import { useOptionalDockPanel } from "@prismshadow/penguin-library-session/web/dock/panel-context";
import { dockBodyWidthFor } from "@prismshadow/penguin-library-session/web/dock/use-panel-width";
import type {
  FilesScope,
  DragSignal,
  ComposerReference,
  EditorState,
  Listings,
  TreeRow,
} from "@prismshadow/penguin-web/internal";

import { WorkspaceTreeView } from "./workspace-tree-view";
import { ConfirmDialog, FormDialog } from "./files/confirm-dialog";
import {
  fileMenu,
  newMenu,
  type FileMenuActs,
  type FileMenuTarget,
  type NewMenuActs,
} from "./files/file-menus";
import {
  FilesAction,
  FilesActionGroup,
  FilesMenuAction,
  FilesPanes,
  FilesPath,
  FilesToggle,
  FilesToolbar,
  useFilesLayout,
} from "./files/frame";
import { PreviewPane, type PreviewView } from "./files/preview-pane";
import {
  deleteFilesViewSnapshot,
  readFilesViewSnapshot,
  writeFilesViewSnapshot,
} from "./files/files-view-state";
import {
  discardPrefetchToken,
  registerMountedFilesScope,
  takePrefetchedDir,
  takePrefetchedTextPreview,
  unregisterMountedFilesScope,
} from "./files/files-prefetch";
import { useDrawnInSteps } from "./files/draw-in-steps";
import { afterSeenFor } from "./page-waits";
import {
  forgetPanel,
  keepPanel,
  keepPast,
  keptPanelKey,
  readKeptPanel,
} from "./files/files-kept-panel";
import { FileEditor } from "./files/source";
import { ReaderFind, ReaderFindBar, ReaderOutline } from "./files/reader-tools";
import { TreePane } from "./files/tree-pane";

/**
 * Above this, a Markdown file opens in the source view rather than rendered. Highlighting moved to
 * a worker and no longer needs a ceiling, but rendering Markdown is remark parsing plus a React
 * tree, both on the main thread — so this one is still a real cost and still has to be bounded.
 * The reader can switch to the rendered view themselves, which makes it their informed choice.
 */
const MD_RENDER_LIMIT = 64 * 1024;

/** How long the search box settles before the query is sent. A Workspace walk is not free, and nobody reads results for a prefix they are still typing. */
const SEARCH_DEBOUNCE_MS = 250;

/** An external reference with a scheme (http(s)/mailto/data, etc.), passed through as-is in the md rendered view. */
const EXTERNAL_REF_RE = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Storage shim injected into the HTML preview: when the sandbox lacks allow-same-origin, the
 * iframe has an opaque origin, and accessing localStorage/sessionStorage throws a SecurityError
 * that halts scripts. The shim runs before any page script and falls back to a synchronous
 * in-memory implementation (substituted only when the native access throws), preserving sandbox
 * isolation while letting the page's scripts run normally.
 */
const STORAGE_SHIM =
  "<script>(function(){function mk(){var m={};return{getItem:function(k){return k in m?m[k]:null}," +
  "setItem:function(k,v){m[k]=String(v)},removeItem:function(k){delete m[k]},clear:function(){m={}}," +
  "key:function(i){return Object.keys(m)[i]||null},get length(){return Object.keys(m).length}}}" +
  "['localStorage','sessionStorage'].forEach(function(n){try{window[n].length}catch(e){" +
  "Object.defineProperty(window,n,{value:mk(),configurable:true})}})})();</script>";

/** Injects the storage shim at the earliest possible script position in the HTML (right after <head>, otherwise right after <html>, otherwise at the very start). */
function withStorageShim(html: string): string {
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head[^>]*>/i, (m) => m + STORAGE_SHIM);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => m + STORAGE_SHIM);
  return STORAGE_SHIM + html;
}

/** Rows drawn above and below those in view: a listing may have changed by a few meanwhile. */
const ROWS_AROUND = 4;
/** Less than a row is high at any text size (px). */
const ROW_AT_LEAST = 24;

/** Which of `rows` the first draw of a list come back to has; `past`: how many are scrolled past. */
function rowsInView(past: number, rows: readonly TreeRow[]): { from: number; to: number } {
  let first = 0;
  // An open folder with nothing in it says so in a line of its own, which is about a row high.
  for (let at = 0; first < rows.length && at + 1 <= past; first += 1)
    at += rows[first]!.expanded && rows[first]!.empty ? 2 : 1;
  const shown = Math.ceil(window.innerHeight / ROW_AT_LEAST);
  // A list that got shorter is scrolled to its end at most.
  const from = Math.min(first, Math.max(0, rows.length - shown));
  return { from: from - ROWS_AROUND, to: from + shown + ROWS_AROUND };
}

/** Whether a folder read again says what it said: then nothing is drawn anew. */
const sameEntries = (
  was: readonly WorkspaceFileEntry[] | undefined,
  now: readonly WorkspaceFileEntry[],
): boolean =>
  was !== undefined &&
  was.length === now.length &&
  was.every(({ name, kind, sizeBytes, mtime }, i) => {
    const is = now[i]!;
    return name === is.name && kind === is.kind && sizeBytes === is.sizeBytes && mtime === is.mtime;
  });

interface Preview {
  path: string;
  name: string;
  kind: "text" | "md" | "image" | "html" | "pdf" | "video" | "audio" | "unsupported" | "gone";
  /** Content for kind=text/md/html (may be truncated). */
  content?: string;
  truncated?: boolean;
  /** The version the content was read at; travels with it and only ever set together. */
  version?: string;
  /** Bumped on every previewPath call; keys the isolated HTML iframe so re-opening the
   *  same path remounts it and refetches fresh content (its src alone would not change). */
  nonce: number;
}

/** Monotonic counter behind Preview.nonce. Doubles as the staleness guard: previewPath
 *  captures its value up front and publishes only while still the latest, so two rapid
 *  calls can't have the slower loser overwrite the winner. Module scope is fine — the
 *  panel mounts one browser per conversation on screen. */
let previewSeq = 0;

/**
 * Unsaved editor drafts by scope (a Session, or a directory — see filesScopeKey) and path,
 * kept for the app's lifetime and written through on every keystroke. Hiding the panel or its
 * dock keeps this component mounted, draft and all; what the map is for are the paths no
 * confirm dialog can intercept, where the body really is unmounted — a tab dragged to the
 * other edge, a Session switched from the sidebar. The draft outlives the component: opening
 * the same file again reopens the editor on it.
 */
const unsavedDrafts = new Map<string, string>();
const draftKey = (scopeKey: string, path: string): string => `${scopeKey}\n${path}`;

/**
 * The file's current version marker, without downloading it: the body is cancelled as soon
 * as the headers land. Null when the read did not get that far — the file is gone, or the
 * request failed; the caller says nothing in that case, because the save's own precondition
 * is what actually protects the file.
 */
async function fetchFileVersion(url: string): Promise<string | null> {
  const res = await fetch(url, { credentials: "same-origin" });
  await res.body?.cancel();
  return res.ok ? res.headers.get("etag") : null;
}

/** The content endpoint's payload: the base64 body of a data URL. A string Blob encodes as UTF-8, which is what a saved text file must be. */
function blobToBase64(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(new Error("read failed"));
    reader.readAsDataURL(blob);
  });
}

/**
 * The tree row under a pointer, read off the row's data attributes — the drop hit test and
 * the context menu both resolve their target this way rather than through a handler per row,
 * which a tree of hundreds of rows cannot afford. The element travels with the answer because
 * the menu anchors and returns focus to it.
 */
function hitRow(
  target: EventTarget | null,
): { kind: "dir" | "file"; path: string; el: HTMLElement } | null {
  if (!(target instanceof Element)) return null;
  // The keyboard's menu gesture lands on the focused treeitem, whose row is its own label.
  const row =
    target.closest<HTMLElement>("[data-tree-path]") ??
    (target.getAttribute("role") === "treeitem"
      ? target.querySelector<HTMLElement>(":scope > [data-tree-path]")
      : null);
  if (row === null) return null;
  const kind = row.dataset.treeKind;
  const path = row.dataset.treePath;
  return (kind === "dir" || kind === "file") && path !== undefined ? { kind, path, el: row } : null;
}

/**
 * The tree's blank space under the rows, or null: a gesture inside the tree pane's scroller that
 * lands on no row. The search box sits above the scroller, outside it, and so never counts.
 */
function hitBlank(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element) || hitRow(target) !== null) return null;
  return target.closest<HTMLElement>("[data-tree-scroll]");
}

/**
 * Why the confirm button is not offered yet. A file's action needs its current version, and
 * until that read lands there is nothing to refuse an overwrite with — so the dialog says which
 * of the two it is rather than leaving a dead button with no explanation. A folder has no
 * version to wait for.
 */
function FileActionVersionNote({ target }: { target: FileActionTarget | null }) {
  if (target === null || target.kind === "dir" || target.version !== null) return null;
  return (
    <p className={`text-xs ${target.reading ? "text-muted-foreground" : "text-destructive"}`}>
      {target.reading
        ? S.files.actionVersionReading
        : (target.failed ?? S.files.actionVersionFailed)}
    </p>
  );
}

/** An entry a rename or a delete has been asked about, and how far the read of its version got. */
interface FileActionTarget {
  path: string;
  /** A folder has no version marker: it is renamed whole, with nothing to read first. */
  kind: "file" | "dir";
  /** Non-null once a file's version is known; a file's action is refused until then. */
  version: string | null;
  /** True while the read is still in flight — which is what tells "not yet" from "could not". */
  reading: boolean;
  /** Why the read could not, said with its report; absent while it has not failed. */
  failed?: ReactNode;
}

/** Whether the dialog's action can run: a folder's at once, a file's once its version is known. */
function actionReady(target: FileActionTarget | null): boolean {
  return target !== null && (target.kind === "dir" || target.version !== null);
}

/** A selection the preview offered to the conversation, with the source lines it covers when they could be resolved. */
interface PreviewSelection {
  text: string;
  fromLine?: number;
  toLine?: number;
  /**
   * The selected range itself, cloned at the gesture. Handing the block to the composer
   * focuses its textarea, and focusing a text field drops whatever the document had
   * selected — so the highlight has to be put back by hand afterwards (restoreSelection).
   */
  range: Range;
}

/**
 * The text selected inside `host`, or null when there is none, when it lies elsewhere on the
 * page, or when it is only whitespace. `lines` are the rendered source lines to measure the
 * range against — empty for the rendered Markdown and HTML views, which have no line
 * structure to honestly report, so those give up the range and keep the text.
 */
function readSelection(
  host: HTMLElement | null,
  lines: readonly HTMLElement[],
): PreviewSelection | null {
  if (host === null) return null;
  const selection = window.getSelection();
  if (selection === null || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!host.contains(range.commonAncestorContainer)) return null;
  const text = selection.toString();
  if (text.trim() === "") return null;
  // Cloned, not held: the live range moves with the selection, and the selection is about to
  // be cleared by the composer taking focus.
  const captured = range.cloneRange();
  // Which lines the range actually touches, asked of the DOM rather than inferred from the
  // text: a selection that starts or ends on a line boundary lands on a node between the line
  // spans, where walking up from the boundary finds no line at all.
  let from = -1;
  let to = -1;
  for (const [i, line] of lines.entries()) {
    if (!range.intersectsNode(line)) continue;
    if (from < 0) from = i;
    to = i;
  }
  return from < 0
    ? { text, range: captured }
    : { text, range: captured, fromLine: from + 1, toLine: to + 1 };
}

/**
 * A drop's files, with dropped folders held out: the browser puts a directory into
 * `dataTransfer.files` as an unreadable pseudo-file, so uploading one gets as far as the
 * overwrite confirmation and then dies on a read error with nothing to say. Reading the
 * entries is the only way to tell the two apart; a browser that hands over no items at all
 * falls back to the plain file list.
 */
function pickDroppedFiles(data: DataTransfer): { files: File[]; dirs: string[] } {
  const files: File[] = [];
  const dirs: string[] = [];
  for (let i = 0; i < data.items.length; i += 1) {
    const item = data.items[i]!;
    const file = item.getAsFile();
    if (item.webkitGetAsEntry()?.isDirectory === true) {
      if (file !== null) dirs.push(file.name);
    } else if (file !== null) {
      files.push(file);
    }
  }
  return files.length + dirs.length > 0 ? { files, dirs } : { files: [...data.files], dirs };
}

export function WorkspaceBrowser({
  scope,
  openRequest,
  active,
  reloadSignal,
  onAddReference,
  protectedPaths,
  workspacePath = null,
  rootLabel: rootLabelProp,
  inDock = false,
}: {
  /** Hosted by a dock panel, under the dock's own header: the bars are the kit's compact sub-bars. A page (the handbook) keeps the pane-header height. */
  inDock?: boolean;
  /** What the path strip calls the top of the tree: the Workspace folder's own name unless a host names it (the handbook "Handbook"). */
  rootLabel?: string;
  /**
   * The Workspace on screen: a Session's (the chat page), or a directory named by its path (the
   * new-chat draft's chosen folder). Changing it starts the panel over, as a Session switch does.
   */
  scope: FilesScope;
  /** External navigation command (from clicking a file chip in a message): opens the tree
   *  down to that path and previews it. Triggers again whenever the object reference changes,
   *  even if path is the same as last time (clicking the same file again must still re-locate it). */
  openRequest?: { path: string } | null;
  /** Whether the panel is on screen — false for a covered tab and for a hidden dock, both of
   *  which keep the component mounted (at width 0) with everything it holds. The tree
   *  and the open file can go stale as the Agent writes files while it is away, so both are read
   *  again right at the moment it transitions from hidden to visible. */
  active?: boolean;
  /**
   * Bumped by the parent every time a Task settles on this session: the turn that just ended
   * is exactly when the Agent's writes land, so the tree — and whatever file is open in
   * the preview — is stale the moment it does. Any change of the number means "re-read",
   * so the initial value is irrelevant and no edge tracking is needed.
   */
  reloadSignal?: number;
  /**
   * Puts a Workspace reference into the conversation's composer at its caret — the context
   * menu's "add to conversation". The panel composes the text (a `@path`, or a fenced block
   * around a preview selection) and says how it should sit; where the caret is, and what is
   * already typed around it, are the composer's own business.
   */
  /**
   * Stages what the panel contributes in the composer as a chip: a file, a directory, or a
   * quoted range. All three are whole things rather than words in a sentence, so none of them
   * is spliced into the draft the user is writing.
   */
  onAddReference?: (reference: ComposerReference) => void;
  /**
   * Files the panel keeps in place: no rename, no move, no delete is offered on them (the
   * organization handbook's index, which every trigger tells an employee to read).
   */
  protectedPaths?: ReadonlySet<string>;
  /**
   * A Session's Workspace on its machine, kept out of every problem report the panel offers
   * (`<workspace>`); a directory scope names its own.
   */
  workspacePath?: string | null;
}) {
  // Whether the HTML preview lands on a separate origin. True routes both the in-app
  // rendered view and "open in new tab" through the preview origin; false downgrades
  // the new tab to the same-origin sandbox (which the link flags rather than failing
  // silently in the page) and the in-app rendered view to the srcDoc fallback.
  const { previewIsolated: serverPreviewIsolated, sessionVia, user } = useAuth();
  // The Markdown preview's reader: its outline and find buttons sit in the panel's header row,
  // and its find takes the find.open binding while it has the focus.
  const reader = useMarkdownReader(useReaderFind());
  // The desktop app's own window is the one page whose machine IS the server's, so it is the
  // only one offered "show in folder" — see lib/account-menu.ts for why a browser signed into
  // the same server, even on this machine, must not be.
  const isShellWindow = isDesktopShellWindow({ sessionVia });
  const scopeKey = filesScopeKey(scope);
  // The Workspace's path, read when a failure is reported: no report the panel offers holds it.
  const workspaceRoot = scope.kind === "workspace" ? scope.workspace : workspacePath;
  const privacyRef = useRef<{ privatePaths: readonly string[] }>({ privatePaths: [] });
  privacyRef.current = { privatePaths: workspaceRoot ? [workspaceRoot] : [] };
  // The top of the tree is called what the folder is called; a bare "." names nothing.
  const rootLabel =
    rootLabelProp ??
    (workspaceRoot
      ?.replace(/[\\/]+$/, "")
      .split(/[\\/]/)
      .pop() ||
      S.files.root);
  // Keyed by the scope's identity, not the object: the parent builds a fresh one every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const files = useMemo(() => filesApi(scope), [scopeKey]);
  const filesRef = useRef(files);
  filesRef.current = files;
  const scopeKeyRef = useRef(scopeKey);
  scopeKeyRef.current = scopeKey;
  // A directory scope has no separate preview origin (its tokens name a Session), so its HTML
  // takes the same-origin sandbox the panel falls back to whenever isolation is off.
  const previewIsolated = serverPreviewIsolated && files.isolatablePreviews;
  const previewIsolatedRef = useRef(previewIsolated);
  previewIsolatedRef.current = previewIsolated;
  // The machine the files are on (null: this server). Back from out of reach, the panel reads
  // what is on screen afresh (`backFromAway`, set once the loaders below exist). Under a remote
  // conversation's dock cover the panel lays none of its own: that cover already says it.
  const dockCovered = useDockCovered();
  const backFromAway = useRef<() => void>(() => {});
  const reach = useMachineReach(files.machineId, dockCovered, () => backFromAway.current());
  const reachRef = useRef(reach);
  reachRef.current = reach;
  const project = useProjectIfAny();
  const pageWorkspace = usePageWorkspace();
  const viewScopeKey =
    inDock && pageWorkspace ? `${pageWorkspace.accountScope}:${pageWorkspace.scope}` : null;
  const initialViewSnapshot = useRef(readFilesViewSnapshot(viewScopeKey, scopeKey));
  const keptKey =
    viewScopeKey === null ? null : keptPanelKey(user?.userId ?? "", viewScopeKey, scopeKey);
  // What this panel had read when it was last on screen: it starts whole, and reads anew behind it.
  const [restored] = useState(() => readKeptPanel(keptKey));
  const pendingRestoreViewRef = useRef<{
    scopeKey: string;
    selectedPath: string | null;
    /** Where that file was being read; `path` stays once `selectedPath` has been asked for. */
    place: { path: string; at: ReadingPlace } | null;
    treeScrollTop: number;
  } | null>(
    initialViewSnapshot.current
      ? {
          scopeKey,
          selectedPath: initialViewSnapshot.current.selectedPath,
          place:
            initialViewSnapshot.current.selectedPath !== null &&
            initialViewSnapshot.current.previewPlace !== null
              ? {
                  path: initialViewSnapshot.current.selectedPath,
                  at: initialViewSnapshot.current.previewPlace,
                }
              : null,
          treeScrollTop: initialViewSnapshot.current.treeScrollTop,
        }
      : null,
  );
  // Track whether this browser mounted while the Workspace tab was open in the dock, so closing
  // the tab (×) clears its persisted view state while a session switch preserves it.
  const wasOpenInDockRef = useRef(inDock && isPanelOpen("workspace"));
  useEffect(() => {
    if (inDock && isPanelOpen("workspace")) wasOpenInDockRef.current = true;
  }, [inDock, scopeKey]);
  // Track mounted scope so file-chip click prefetch skips already-listed ancestor directories.
  useEffect(() => {
    registerMountedFilesScope(scopeKey);
    return () => unregisterMountedFilesScope(scopeKey);
  }, [scopeKey]);
  const lastTreeScrollTopRef = useRef(initialViewSnapshot.current?.treeScrollTop ?? 0);

  // ------------------------------------------------------------------------------- tree
  const [listings, setListings] = useState<Listings>(() => {
    const open = new Set(["", ...(initialViewSnapshot.current?.expanded ?? [])]);
    return new Map([...(restored?.listings ?? [])].filter(([dir]) => open.has(dir)));
  });
  /** Open directories (the root is always open and never listed here). */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => {
    const base = new Set(initialViewSnapshot.current?.expanded ?? []);
    return openRequest?.path ? expandTo(base, openRequest.path) : base;
  });
  const [loadingDirs, setLoadingDirs] = useState<ReadonlySet<string>>(() => new Set());
  const [rootError, setRootError] = useState<ReactNode>(null);
  /** Nobody asked for the last read, and it failed: what an earlier one put here still stands. */
  const [rereadFailed, setRereadFailed] = useState(false);
  /** The directory the breadcrumbs name and uploads land in: the selected file's, or the last folder clicked. */
  const [currentDir, setCurrentDir] = useState(() =>
    openRequest?.path
      ? parentDir(openRequest.path)
      : (initialViewSnapshot.current?.currentDir ?? ""),
  );
  /** The file chosen in the tree; the preview follows it once loaded. */
  const [selectedPath, setSelectedPath] = useState<string | null>(
    () => openRequest?.path ?? initialViewSnapshot.current?.selectedPath ?? null,
  );
  // Let the initial dock-open frame finish painting before committing already-prefetched
  // tree listings and heavy Markdown/code previews so dock mount and preview render land in
  // separate < 50 ms frames instead of merging into a single jank frame.
  const mountPaintedRef = useRef(false);
  const mountPaintWaitersRef = useRef<(() => void)[]>([]);
  useEffect(() => {
    if (mountPaintedRef.current) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const raf = requestAnimationFrame(() => {
      timer = setTimeout(() => {
        timer = null;
        mountPaintedRef.current = true;
        const waiters = mountPaintWaitersRef.current.splice(0);
        for (const resolve of waiters) resolve();
      }, 0);
    });
    return () => {
      cancelAnimationFrame(raf);
      if (timer !== null) clearTimeout(timer);
    };
  }, []);
  const waitForMountPaint = useCallback((): Promise<void> => {
    if (mountPaintedRef.current) return Promise.resolve();
    return new Promise((resolve) => {
      mountPaintWaitersRef.current.push(resolve);
    });
  }, []);
  const [scrollTo, setScrollTo] = useState<{ path: string; focus?: string } | null>(null);
  /**
   * The search box's text. Kept with the panel, for the way back to it, but never stored: a search
   * is a thing you are doing, not a setting.
   */
  const [query, setQuery] = useState(openRequest?.path ? "" : (restored?.query ?? ""));
  /**
   * The server's answer for the query the box currently holds — null while none has arrived for
   * it, which is also how the tree tells "still looking" from "nothing there".
   */
  const [searchResult, setSearchResult] = useState<{
    hits: WorkspaceSearchHit[];
    truncated: boolean;
  } | null>(restored?.hits ?? null);
  const [searchError, setSearchError] = useState<ReactNode>(null);
  /** Bumped to send the query in the box again (the machine back from out of reach). */
  const [searchRound, setSearchRound] = useState(0);
  /** Which search each in-flight answer belongs to; an older one must not overwrite a newer. */
  const searchSeq = useRef(0);
  /** The query whose hits stand in the tree. */
  const hitsFor = useRef(restored?.hits ? restored.query.trim() : null);
  // -------------------------------------------------------------------- preview / editor
  const [preview, setPreview] = useState<Preview | null>(() => {
    const text = restored?.text ?? null;
    return text !== null && text.path === selectedPath ? { ...text, nonce: ++previewSeq } : null;
  });
  /** HTML / Markdown preview: rendered view (HTML via sandboxed iframe, Markdown via DocumentReader) / source toggle. */
  const [richView, setRichView] = useState<"rendered" | "source">(
    () => initialViewSnapshot.current?.richView ?? "rendered",
  );
  /** Error from the lazy source fetch of an isolated HTML preview: scoped to the source
   *  view — the rendered iframe keeps working no matter what happens to this fetch. */
  const [sourceError, setSourceError] = useState<ReactNode>(null);
  const [htmlDocument, setHtmlDocument] = useState<
    { nonce: number; html: string } | { nonce: number; error: ReactNode } | null
  >(null);
  const [editor, setEditor] = useState<EditorState | null>(() => {
    if (preview === null || preview.truncated === true) return null;
    const { path, content, version } = preview;
    if (content === undefined || version === undefined) return null;
    const draft = unsavedDrafts.get(draftKey(scopeKey, path));
    if (draft === undefined || draft === content) return null;
    return { path, baseline: content, draft, version };
  });
  const [saving, setSaving] = useState(false);
  /** A save the server refused because the file had changed (non-null shows the conflict dialog). */
  const [conflict, setConflict] = useState<{ name: string } | null>(null);
  /**
   * The file a rename or a delete is being asked about, and the version it carried when the
   * dialog opened.
   *
   * The version is read at the dialog rather than taken from whatever the preview last loaded:
   * what it guards is the Agent rewriting the file while the question is on screen, and a
   * marker from five minutes ago would refuse actions nobody needed warning about. Until it
   * arrives the action is not offered at all — an unconditional move or delete is exactly the
   * thing this is here to prevent.
   */
  const [renameTarget, setRenameTarget] = useState<FileActionTarget | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [removeTarget, setRemoveTarget] = useState<FileActionTarget | null>(null);
  const [fileActionBusy, setFileActionBusy] = useState(false);
  /** The open "discard unsaved changes?" question, resolving with the answer. */
  const [discardPrompt, setDiscardPrompt] = useState<{ resolve: (ok: boolean) => void } | null>(
    null,
  );
  // ------------------------------------------------------------------------ upload / drop
  const [uploading, setUploading] = useState<{ done: number; total: number } | null>(null);
  /** Picked files whose names collide with the target directory's listing (non-null shows the overwrite confirm). */
  const [pendingUpload, setPendingUpload] = useState<{
    files: File[];
    clashes: string[];
    dir: string;
  } | null>(null);
  const [drag, setDrag] = useState<{ active: boolean; targetDir: string }>({
    active: false,
    targetDir: "",
  });
  // ----------------------------------------------------------------------------- chrome
  const [treeVisible, setTreeVisible] = useState(() => readTreeVisible());
  /** The dragged tree width, or null while the user has never dragged it (the computed default stands). */
  const [treeWidth] = useState(() => new LiveSize(readTreeWidth()));
  /** Soft wrap, shared by the source view and the editor so Edit reflows nothing (see parseWrapLines). */
  const [wrapLines, setWrapLines] = useState(() => readWrapLines());
  /**
   * The preview's copy action. Driven by the kit's hook rather than a plain CopyButton so it
   * wears the panel's own action (tooltip and square) — the glyph swap and the live region are
   * the ones CopyButton uses.
   */
  const { copied, copy: copyText } = useCopyToClipboard();
  const rootRef = useRef<HTMLDivElement | null>(null);
  /** What of a panel that starts whole is drawn already: the tree's rows in view are. */
  const { file: fileDrawn, whole: treeWhole } = useDrawnInSteps(rootRef, restored !== null);
  // ----------------------------------------------------------------------- context menus
  // One menu per surface, not per row: the tree draws hundreds of rows. The row a gesture landed
  // on is resolved from the event instead, and held here for as long as its menu is up.
  const [treeMenuOpen, setTreeMenuOpen] = useState(false);
  /** A row the menu was opened on, or the blank space under the rows ("blank": the root). */
  const [treeMenuTarget, setTreeMenuTarget] = useState<FileMenuTarget | "blank" | null>(null);
  /** The tree header's New menu. */
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  /** The New dialog: what it creates, in which directory, and the name typed so far. */
  const [createTarget, setCreateTarget] = useState<{ kind: "file" | "dir"; dir: string } | null>(
    null,
  );
  const [createName, setCreateName] = useState("");
  const [creating, setCreating] = useState(false);
  const [previewMenuOpen, setPreviewMenuOpen] = useState(false);
  /** The selection the preview's menu was opened over; null when there was none inside it. */
  const [menuSelection, setMenuSelection] = useState<PreviewSelection | null>(null);
  /** What was selected as the last press in the preview began; `undefined` after a key. */
  const selectedAtPress = useRef<PreviewSelection | null | undefined>(undefined);
  const previewBodyRef = useRef<HTMLDivElement | null>(null);
  /** Where the source view was scrolled when Edit was pressed: the editor opens there. */
  const editorOpening = useRef<CodePlace | undefined>(undefined);
  /** The editor's scroll box, read on the way out of the editor. */
  const editorHost = useRef<HTMLDivElement | null>(null);
  /** Where the source view takes up once it is back on screen after the editor. */
  const bodyScrollOnReturn = useRef<CodePlace | null>(null);
  /** The directory the menu's own picker uploads into (the toolbar's picker always means the current one). */
  const menuUploadDir = useRef("");
  const menuUploadRef = useRef<HTMLInputElement | null>(null);
  /** The toolbar's picker, which always uploads into the current directory. */
  const toolbarUploadRef = useRef<HTMLInputElement | null>(null);
  const renameFieldId = useId();
  const createFieldId = useId();

  // Mirrors for the async flows and stable callbacks below, which must read the latest
  // value without re-creating themselves on every change.
  const listingsRef = useRef(listings);
  listingsRef.current = listings;
  const expandedRef = useRef(expanded);
  expandedRef.current = expanded;
  const editorRef = useRef(editor);
  editorRef.current = editor;
  const currentDirRef = useRef(currentDir);
  currentDirRef.current = currentDir;
  /** The version a file drawn from its URL had as preview `nonce` was made: nothing reads it here. */
  const servedVersion = useRef<{ nonce: number; version: string } | null>(null);
  const previewRef = useRef(preview);
  previewRef.current = preview;
  const selectedPathRef = useRef(selectedPath);
  selectedPathRef.current = selectedPath;
  const richViewRef = useRef(richView);
  richViewRef.current = richView;
  const uploadingRef = useRef(uploading);
  uploadingRef.current = uploading;
  /** Newest request per directory: only it may publish, so a slow older listing cannot overwrite a newer one. */
  const dirSeq = useRef(new Map<string, number>());
  /** Deduplicates concurrent identical directory loads (e.g. mount effect + openRequest locate on ""). */
  const inFlightDirsRef = useRef(new Map<string, Promise<boolean>>());

  const openRequestRef = useRef(openRequest);
  openRequestRef.current = openRequest;
  // Scope changed in place (another Session, or the draft's folder re-picked): start fresh at
  // the root with no preview, matching the base (never restoring an older snapshot on re-pick).
  // Reset during render (React's documented "adjust state when a prop changes"
  // pattern), not in an effect — an effect-based reset lets one frame commit in which the old
  // scope's preview renders against the new one, flipping the isolated iframe's src to the new
  // session + the old path and firing a doomed request. Bumping previewSeq also invalidates
  // any in-flight previewPath from the old scope (its present() guard fails). An editor draft
  // survives in unsavedDrafts and comes back when the file is opened again.
  const [renderedScopeKey, setRenderedScopeKey] = useState(scopeKey);
  if (renderedScopeKey !== scopeKey) {
    pendingRestoreViewRef.current = null;
    lastTreeScrollTopRef.current = 0;
    setRenderedScopeKey(scopeKey);
    setListings(new Map());
    setExpanded(new Set());
    setLoadingDirs(new Set());
    setRootError(null);
    setRereadFailed(false);
    setCurrentDir("");
    setSelectedPath(null);
    setRichView("rendered");
    setScrollTo(null);
    setQuery("");
    setPreview(null);
    setSourceError(null);
    setEditor(null);
    setConflict(null);
    setDiscardPrompt(null);
    // The upload and save flows finish against the Session they captured and skip their own
    // state updates once it is no longer the one on screen — so the chrome they left behind
    // has to be cleared here, or an "Uploading 2/5…" label and its disabled picker outlive
    // the Session forever. A staged overwrite confirmation is dropped for the same reason:
    // answering it after the switch would upload the old Session's files into this one.
    setUploading(null);
    setPendingUpload(null);
    setSaving(false);
    // An open menu points at a path in the Session that just left; its actions would run
    // against this one.
    setTreeMenuOpen(false);
    setPreviewMenuOpen(false);
    setTreeMenuTarget(null);
    setMenuSelection(null);
    setNewMenuOpen(false);
    setCreateTarget(null);
    setRenameTarget(null);
    setRemoveTarget(null);
    previewSeq++;
  }

  // ------------------------------------------------------------------ measured layout
  // The panel's own width decides the layout (files/frame.tsx): a viewport breakpoint
  // cannot know how much of the window the dock was given. The tree pane's width is the dragged
  // one if it ever was, otherwise the computed default, and either way within the bounds this
  // panel width allows. When hosted in a dock, seed the initial width from the same dock sizing
  // implementation (`dockBodyWidthFor` over `DockPanelArea`'s live host width + `panelWidth()`)
  // so Render 1 mounts the final layout mode directly without a flushSync narrow/wide remount.
  const dockPanel = useOptionalDockPanel();
  const dockArea = useDockArea();
  const [initialDockWidth] = useState(() =>
    inDock && dockPanel !== null
      ? dockBodyWidthFor({
          position: dockPanel.position,
          merged: dockPanel.merged,
          fullscreen: dockPanel.fullscreen,
          hostWidth: dockArea?.value ?? null,
        })
      : 0,
  );
  const layout = useFilesLayout(rootRef, treeWidth, initialDockWidth);
  const treeToggle = useRef<HTMLButtonElement>(null);
  const narrow = layout.narrow;

  // --------------------------------------------------------------------------- loading

  /**
   * Fetches one directory's listing into the tree. Resolves true when it published; false
   * when it failed or was superseded (a newer request for the same directory, or a Session
   * switch). The root's failure shows in the tree; a nested directory that fails to list
   * (deleted mid-turn) toasts and leaves the tree. A request that never reached the machine says
   * nothing of its own: the listing on screen stays, and the machine's cover says why.
   */
  const loadDir = useCallback(
    async (
      dir: string,
      opts?: {
        dedupe?: boolean;
        prefetchToken?: object | null;
        /**
         * Nobody asked for it: a listing on screen stands meanwhile, and also when the read fails
         * on its way. A folder that is gone just closes.
         */
        quiet?: boolean;
      },
    ): Promise<boolean> => {
      const key = scopeKey;
      const dedupe = opts?.dedupe === true;
      const inFlightKey = `${key}\0${dir}`;
      if (dedupe) {
        const existing = inFlightDirsRef.current.get(inFlightKey);
        if (existing) return existing;
      }
      const seq = (dirSeq.current.get(dir) ?? 0) + 1;
      dirSeq.current.set(dir, seq);
      const current = () => scopeKeyRef.current === key && dirSeq.current.get(dir) === seq;
      if (opts?.quiet !== true || !listingsRef.current.has(dir))
        setLoadingDirs((s) => new Set(s).add(dir));
      let run!: Promise<boolean>;
      run = (async (): Promise<boolean> => {
        try {
          const prefetched = dedupe ? takePrefetchedDir(key, dir, opts?.prefetchToken) : null;
          const res = await (prefetched ?? files.list(dir));
          if (prefetched !== null && !mountPaintedRef.current) await waitForMountPaint();
          if (!current()) return false;
          reachRef.current.answered();
          startTransition(() => {
            setListings((m) =>
              sameEntries(m.get(dir), res.entries) ? m : new Map(m).set(dir, res.entries),
            );
            if (dir === "") setRootError(null);
          });
          return true;
        } catch (err) {
          if (!current()) return false;
          // The machine never got the request: the cover says so, and the folder is listed once
          // it is back.
          if (reachRef.current.caught(err)) return false;
          reachRef.current.answered();
          if (opts?.quiet === true && listingsRef.current.has(dir) && isPassingFailure(err)) {
            setRereadFailed(true);
            return false;
          }
          const text = err instanceof ApiError ? apiErrorText(err) : S.files.loadFailed;
          if (dir === "") {
            setRootError(failureNode(err, { text, ...privacyRef.current }));
          } else {
            const gone = err instanceof ApiError && err.code === "path_not_found";
            if (opts?.quiet !== true || !gone) toastApiError(err, { text, ...privacyRef.current });
            setListings((m) => {
              if (!m.has(dir)) return m;
              const next = new Map(m);
              next.delete(dir);
              return next;
            });
            setExpanded((s) => withExpanded(s, dir, false));
          }
          return false;
        } finally {
          if (inFlightDirsRef.current.get(inFlightKey) === run) {
            inFlightDirsRef.current.delete(inFlightKey);
          }
          if (current()) {
            setLoadingDirs((s) => {
              const next = new Set(s);
              next.delete(dir);
              return next;
            });
          }
        }
      })();
      if (dedupe) inFlightDirsRef.current.set(inFlightKey, run);
      return run;
    },
    [scopeKey, files, waitForMountPaint],
  );

  /** The list on screen is being read again, and the answer takes its time. */
  const [rereading, setRereading] = useState(false);
  /** Reads the root and the open folders though nobody asked: what stands there stays meanwhile. */
  const reread = useCallback(
    (opts?: { dedupe: boolean; prefetchToken: object | null | undefined }) => {
      const slow = listingsRef.current.has("")
        ? afterSeenFor(QUIET_MS, () => setRereading(true))
        : undefined;
      const over = () => {
        slow?.();
        setRereading(false);
      };
      setRereadFailed(false);
      const dirs = new Set(["", ...expandedRef.current]);
      void Promise.all([...dirs].map((dir) => loadDir(dir, { ...opts, quiet: true }))).then(over);
      return over;
    },
    [loadDir],
  );
  useEffect(() => reread({ dedupe: true, prefetchToken: openRequestRef.current }), [reread]);

  /** Re-reads everything on screen: the root and every open directory that has a listing. */
  const refreshAll = useCallback(() => {
    setRereadFailed(false);
    void loadDir("");
    for (const dir of expandedRef.current) {
      if (dir !== "" && listingsRef.current.has(dir)) void loadDir(dir);
    }
  }, [loadDir]);

  // --------------------------------------------------------------------------- preview

  /**
   * Loads `filePath` into the preview. `refresh` re-reads a file already on screen (the
   * settled-turn refresh below): it must not touch the things that belong to the user's
   * hands — the rendered/source choice — and a failed re-read leaves what is on screen
   * alone instead of replacing a working preview with "unsupported". A file the machine is out
   * of reach for is not presented: what is on screen stays, and a file chosen then opens once
   * the machine is back (`backFromAway`).
   */
  const previewPath = useCallback(
    async (
      filePath: string,
      opts?: {
        refresh?: boolean;
        preserveRichView?: boolean;
        prefetchToken?: object | null;
        /** Kept from an earlier visit, so it may be gone: asked first, where nothing is read here. */
        kept?: boolean;
      },
    ) => {
      const refresh = opts?.refresh === true;
      const preserveRichView = refresh || opts?.preserveRichView === true;
      const prefetchToken = opts?.prefetchToken ?? null;
      const key = scopeKey;
      const name = baseName(filePath);
      const kind = previewKindFor(name);
      const nonce = ++previewSeq;
      /** Publishes this call's result unless a newer previewPath call has started since:
       *  two rapid calls interleave across the await, and the late loser must not
       *  overwrite the winner's preview. */
      const present = (p: Preview) => {
        if (nonce === previewSeq && scopeKeyRef.current === key) {
          startTransition(() => setPreview(p));
        }
      };
      if (!preserveRichView) {
        setRichView("rendered");
      }
      if (!refresh) {
        setSourceError(null);
      }
      // Served from the machine by URL, with nothing read here first: out of reach, there is
      // nothing to draw yet.
      const byUrl =
        kind === "image" ||
        kind === "pdf" ||
        kind === "video" ||
        kind === "audio" ||
        (kind === "html" && previewIsolatedRef.current);
      if (byUrl && reachRef.current.reading !== null) {
        discardPrefetchToken(prefetchToken);
        return;
      }
      // Video and audio stream into the browser's player from the content URL, a PDF and isolated
      // HTML are frames onto theirs: nothing is read here, so a long recording is never pulled
      // into the page, and a transient fetch failure can't downgrade a page the frame would serve
      // fine. The source text of HTML is fetched lazily on the first Source toggle (see the effect
      // below).
      if (byUrl) {
        discardPrefetchToken(prefetchToken);
        // The browser draws a file that is gone as a broken one, so the server is asked: beside
        // the file, or before it when it was kept and may be gone for long.
        if (opts?.kept !== true) present({ path: filePath, name, kind, nonce });
        const state = await fileState(files.fileUrl(filePath, true));
        if (state === "gone") {
          if (!refresh) present({ path: filePath, name, kind: "gone", nonce });
          return;
        }
        if (opts?.kept === true) present({ path: filePath, name, kind, nonce });
        // A late answer about an earlier file does not take the place of the newer one's.
        if (state !== null && nonce > (servedVersion.current?.nonce ?? 0))
          servedVersion.current = { nonce, version: state.version };
        return;
      }
      try {
        // The server downgrades html/svg served inline to text/plain (a same-origin XSS
        // defense); this fetches the raw content back for text/Markdown previews and for
        // the srcDoc fallback rendered view of non-isolated HTML. A name that says nothing
        // about the type is sniffed: text opens as text, anything else stays a download.
        const url = files.fileUrl(filePath);
        const sniff = kind === "unknown";
        const prefetched = !refresh ? takePrefetchedTextPreview(url, sniff, prefetchToken) : null;
        const result = await (prefetched ?? fetchTextPreview(url, sniff));
        if (prefetched !== null && !mountPaintedRef.current) await waitForMountPaint();
        reachRef.current.answered();
        if (result === null) {
          if (!refresh) present({ path: filePath, name, kind: "unsupported", nonce });
          return;
        }
        const { content, truncated, version } = result;
        // Oversized Markdown defaults to the source view: feeding the whole block to remark is a
        // main-thread cost the highlighting worker does nothing about (see MD_RENDER_LIMIT). The
        // reader can still switch to the rendered view, which makes it their informed choice.
        // Publish both `richView` and `preview` inside the same transition so the previous preview
        // never flashes in source mode.
        const forceSource = !preserveRichView && kind === "md" && content.length > MD_RENDER_LIMIT;
        if (nonce === previewSeq && scopeKeyRef.current === key) {
          const nextPreview: Preview = {
            path: filePath,
            name,
            kind: kind === "html" ? "html" : kind === "md" ? "md" : "text",
            content,
            truncated,
            version,
            nonce,
          };
          startTransition(() => {
            if (forceSource) setRichView("source");
            setPreview(nextPreview);
          });
        }
        // A draft left behind on this file (see unsavedDrafts) reopens the editor on it.
        if (
          !refresh &&
          !truncated &&
          nonce === previewSeq &&
          scopeKeyRef.current === key &&
          editorRef.current?.path !== filePath
        ) {
          const stashKey = draftKey(key, filePath);
          const stashed = unsavedDrafts.get(stashKey);
          if (stashed === content) unsavedDrafts.delete(stashKey);
          else if (stashed !== undefined) {
            editorOpening.current = undefined;
            setEditor({ path: filePath, baseline: content, draft: stashed, version });
            toastInfo(S.files.unsavedRestored(name));
          }
        }
      } catch (err) {
        if (reachRef.current.caught(err)) return;
        reachRef.current.answered();
        // A re-read that fails (the Agent deleted the file mid-turn, a blip) keeps the
        // preview the user is looking at; only a fresh open reports it.
        if (refresh) return;
        const gone = err instanceof ApiError && err.code === "path_not_found";
        present({ path: filePath, name, kind: gone ? "gone" : "unsupported", nonce });
      }
    },
    [scopeKey, files, waitForMountPaint],
  );

  // Lazy source fetch for isolated HTML previews: previewPath mounted the iframe without
  // downloading the text, so the first switch to the Source view fetches it here (as does
  // the rare case of previewIsolated flipping to false with such a preview open, which
  // strands the srcDoc fallback without content). Failure sets sourceError and touches
  // nothing else — a broken source fetch must not take down the rendered view.
  useEffect(() => {
    if (preview?.kind !== "html" || preview.content !== undefined) return;
    if (richView !== "source" && previewIsolated) return;
    const target = preview.path;
    let cancelled = false;
    setSourceError(null);
    void (async () => {
      try {
        const result = await fetchTextPreview(files.fileUrl(target), false);
        if (cancelled || result === null) return;
        // Functional update with its own guard (not `present`): this must only fill the
        // still-current, still-contentless HTML preview for the same path, never revive
        // a preview the user has since navigated away from.
        setPreview((p) =>
          p !== null && p.kind === "html" && p.path === target && p.content === undefined
            ? {
                ...p,
                content: result.content,
                truncated: result.truncated,
                version: result.version,
              }
            : p,
        );
      } catch (err) {
        if (!cancelled) {
          setSourceError(failureNode(err, { text: S.files.loadFailed, ...privacyRef.current }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [preview, richView, previewIsolated, files]);

  // The source and editor keep the bounded prefix. Only the active rendered view needs
  // another read when that prefix ends before the document's scripts or embedded assets.
  const requestedHtml =
    preview?.kind === "html" &&
    preview.truncated &&
    !previewIsolated &&
    richView === "rendered" &&
    !editor
      ? preview
      : null;
  useEffect(() => {
    setHtmlDocument(null);
    if (requestedHtml === null) return;
    const { path, nonce } = requestedHtml;
    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(files.fileUrl(path), {
          credentials: "same-origin",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(String(response.status));
        const html = await response.text();
        if (!controller.signal.aborted) setHtmlDocument({ nonce, html });
      } catch (err) {
        if (!controller.signal.aborted) {
          setHtmlDocument({
            nonce,
            error: failureNode(err, { text: S.files.loadFailed, ...privacyRef.current }),
          });
        }
      }
    })();
    return () => controller.abort();
  }, [requestedHtml, files]);

  // -------------------------------------------------------------- navigation and guards

  const promptDiscard = useCallback(
    () => new Promise<boolean>((resolve) => setDiscardPrompt({ resolve })),
    [],
  );

  const discardEditor = useCallback(() => {
    const current = editorRef.current;
    if (current !== null) unsavedDrafts.delete(draftKey(scopeKeyRef.current, current.path));
    setEditor(null);
  }, []);

  /**
   * Runs `action` unless it would abandon typed changes, in which case the user is asked
   * first and a "keep editing" answer drops the action. `nextPath` is the file the action
   * lands on (null: none); landing on the file being edited keeps the editor as it is, and
   * a clean editor simply closes.
   */
  const navigateGuarded = useCallback(
    async (nextPath: string | null, action: () => void, onCancel?: () => void) => {
      const current = editorRef.current;
      if (needsDiscardConfirm(current, nextPath)) {
        if (!(await promptDiscard())) {
          onCancel?.();
          return;
        }
        discardEditor();
      } else if (current !== null && current.path !== nextPath) {
        setEditor(null);
      }
      action();
    },
    [promptDiscard, discardEditor],
  );

  /**
   * Puts one of the two entry actions on screen and, for a file, starts reading its current
   * version.
   *
   * The dialog opens first and the version lands in it: waiting for a round trip before showing
   * anything would make a menu click feel broken. A dirty editor is asked about before either,
   * through the same guard navigation uses, when the action moves its file out from under it: a
   * file's always, a folder's when the file being edited lies inside it.
   */
  const beginFileAction = useCallback(
    (path: string, action: "rename" | "delete", kind: "file" | "dir" = "file") => {
      const open = () => {
        const opened: FileActionTarget = { path, kind, version: null, reading: kind === "file" };
        if (action === "rename") {
          setRenameDraft(path);
          setRenameTarget(opened);
        } else {
          setRemoveTarget(opened);
        }
        if (kind === "dir") return;
        const settle = (version: string | null, failed?: ReactNode) => {
          const next = (t: FileActionTarget | null): FileActionTarget | null =>
            t !== null && t.path === path ? { path, kind, version, reading: false, failed } : t;
          if (action === "rename") setRenameTarget(next);
          else setRemoveTarget(next);
        };
        void fetchFileVersion(filesRef.current.fileUrl(path))
          .then((version) => settle(version))
          .catch((err: unknown) =>
            settle(
              null,
              failureNode(err, { text: S.files.actionVersionFailed, ...privacyRef.current }),
            ),
          );
      };
      const editing = editorRef.current;
      if (kind === "dir" && (editing === null || !isWithin(editing.path, path))) open();
      else void navigateGuarded(null, open);
    },
    [navigateGuarded],
  );

  /**
   * Reports the failures the entry actions share. Nothing was changed, so this is a toast and
   * not a dialog: there is no decision left to take, only the same action again on the entry as
   * it now is.
   */
  const reportFileActionError = (err: unknown, path: string, to?: string): void => {
    if (err instanceof ApiError && err.code === "file_changed") {
      toastError(S.files.changedBeforeAction(baseName(path)));
    } else if (err instanceof ApiError && err.code === "target_exists" && to !== undefined) {
      toastError(S.files.targetExists(to));
    } else {
      toastApiError(err, privacyRef.current);
    }
  };

  /**
   * The entry did not stop existing, it moved, and the panel follows it rather than emptying:
   * the open folders, their loaded listings, the current directory and the selection carry over
   * to the new path, a file on screen is read again there, and a draft stashed for a file that
   * moved goes with it. The listings are re-read from the new paths — the refs are brought
   * forward first, since the refresh reads them before the state lands.
   */
  const followMove = (from: string, to: string): void => {
    const expandedNext = movedSet(expandedRef.current, from, to);
    const listingsNext = movedListings(listingsRef.current, from, to);
    expandedRef.current = expandedNext;
    listingsRef.current = listingsNext;
    setExpanded(expandedNext);
    setListings(listingsNext);
    const selectedNext = selectedPath === null ? null : movedPath(selectedPath, from, to);
    if (selectedNext !== null) {
      setSelectedPath(selectedNext);
      setCurrentDir(parentDir(selectedNext));
    } else {
      const dirNext = movedPath(currentDirRef.current, from, to);
      if (dirNext !== null) setCurrentDir(dirNext);
    }
    const open = previewRef.current?.path;
    const openNext = open === undefined ? null : movedPath(open, from, to);
    if (openNext !== null) void previewPath(openNext, { refresh: true });
    const prefix = draftKey(scopeKey, "");
    for (const [key, text] of [...unsavedDrafts]) {
      const next = key.startsWith(prefix) ? movedPath(key.slice(prefix.length), from, to) : null;
      if (next === null) continue;
      unsavedDrafts.delete(key);
      unsavedDrafts.set(draftKey(scopeKey, next), text);
    }
    refreshAll();
    void locate(selectedNext ?? to, null, to);
  };

  const applyRename = async (): Promise<void> => {
    const target = renameTarget;
    const to = newEntryName(renameDraft);
    if (target === null || !actionReady(target) || fileActionBusy) return;
    if (to === "" || to === target.path) {
      setRenameTarget(null);
      return;
    }
    setFileActionBusy(true);
    try {
      await files.move({
        from: target.path,
        to,
        ...(target.kind === "file" && target.version !== null ? { ifVersion: target.version } : {}),
      });
      setRenameTarget(null);
      followMove(target.path, to);
      toastSuccess(S.files.renamed(baseName(to)));
    } catch (err) {
      reportFileActionError(err, target.path, to);
    } finally {
      setFileActionBusy(false);
    }
  };

  const applyDelete = async (): Promise<void> => {
    const target = removeTarget;
    if (target === null || target.version === null || fileActionBusy) return;
    setFileActionBusy(true);
    try {
      await filesRef.current.remove(target.path, target.version);
      setRemoveTarget(null);
      if (selectedPath === target.path) setSelectedPath(null);
      refreshAll();
      toastSuccess(S.files.deleted(baseName(target.path)));
    } catch (err) {
      reportFileActionError(err, target.path);
    } finally {
      setFileActionBusy(false);
    }
  };

  /**
   * Opens every directory above `path` and makes sure each is listed — the file's own
   * directory re-read, since a located file was most likely just written and its cached
   * listing predates it — then scrolls the row into view.
   */
  const locate = useCallback(
    async (path: string, prefetchToken?: object | null, focus?: string) => {
      setExpanded((s) => {
        const next = expandTo(s, path);
        return next.size === s.size ? s : next;
      });
      const dir = parentDir(path);
      await Promise.all(
        ancestorDirs(path).map((d) =>
          d === dir || !listingsRef.current.has(d)
            ? loadDir(d, { dedupe: true, prefetchToken })
            : Promise.resolve(true),
        ),
      );
      if (scopeKeyRef.current === scopeKey) setScrollTo({ path, focus });
    },
    [loadDir, scopeKey],
  );

  /** Selects a file in the tree and previews it; `locate` additionally loads the way down to it (an external open request). */
  const openFile = useCallback(
    (path: string, opts?: { locate?: boolean; prefetchToken?: object | null }) => {
      const token = opts?.prefetchToken ?? null;
      void navigateGuarded(
        path,
        () => {
          setSelectedPath(path);
          setCurrentDir(parentDir(path));
          if (opts?.locate) void locate(path, token);
          else setExpanded((s) => expandTo(s, path));
          void previewPath(path, { prefetchToken: token });
        },
        () => discardPrefetchToken(token),
      );
    },
    [navigateGuarded, locate, previewPath],
  );

  // The same settled-turn signal re-reads whatever is open in the preview: watching a file
  // the Agent is editing is the reason this panel sits next to the conversation. Skipped on
  // the first run (the mount already read it) and while no preview is open. Reading the path
  // from a ref keeps this effect keyed on the signal alone.
  //
  // The file being edited is version-checked first. An editor holding nothing of the user's
  // follows the file the way a code editor does: it takes the Agent's text, and the editor
  // keeps the caret's line and the scroll (FileEditor). One with unsaved changes is
  // never re-read — that would put the Agent's text under the user's hands — but silence until
  // the save would leave the user typing into a file that has already moved, so the editor says
  // so as soon as the turn lands, and the save's precondition turns into the conflict question.
  const rereadOpen = useCallback(() => {
    const open = previewRef.current?.path ?? null;
    if (open === null) return;
    const editing = editorRef.current;
    if (editing?.path !== open) {
      void previewPath(open, { refresh: true });
      return;
    }
    const key = scopeKeyRef.current;
    const source = filesRef.current;
    const flagChanged = (version: string) =>
      // Compared against the editor as it stands now, not the one captured above: it may have
      // been closed and reopened on the Agent's own version while this was in flight, and that
      // editor is not stale.
      setEditor((e) =>
        e !== null && e.path === open && e.version !== version && scopeKeyRef.current === key
          ? { ...e, changedOnDisk: true }
          : e,
      );
    void (async () => {
      try {
        const version = await fetchFileVersion(source.fileUrl(open));
        if (version === null || editorRef.current?.version === version) return;
        if (isDirty(editorRef.current)) {
          flagChanged(version);
          return;
        }
        const result = await fetchTextPreview(source.fileUrl(open), false);
        if (scopeKeyRef.current !== key) return;
        // A file grown past what the editor can hold whole cannot be taken in: say it moved.
        if (result === null || result.truncated) {
          flagChanged(version);
          return;
        }
        setEditor((e) => {
          if (e === null || e.path !== open || e.version === result.version) return e;
          // Typed into while the read was in flight: the text is the user's now.
          if (isDirty(e)) return { ...e, changedOnDisk: true };
          return {
            ...e,
            baseline: result.content,
            draft: result.content,
            version: result.version,
            changedOnDisk: false,
          };
        });
        setPreview((p) =>
          p !== null && p.path === open
            ? { ...p, content: result.content, truncated: false, version: result.version }
            : p,
        );
      } catch {
        // A failed probe says nothing; the save's precondition is the guarantee.
      }
    })();
  }, [previewPath]);

  /**
   * The open file as it is on disk now, for a panel that comes back on screen. Only a file that
   * changed is drawn again: a video goes on where it was, and the text keeps its place. One that is
   * gone says so. A file being edited goes by what a finished turn does with it.
   */
  const followDisk = useCallback(async () => {
    const shown = previewRef.current;
    if (shown === null) return;
    const { path, name } = shown;
    // Another file was chosen and is still on its way: it takes this one's place.
    if (selectedPathRef.current !== path) return;
    if (editorRef.current?.path === path) return rereadOpen();
    const key = scopeKeyRef.current;
    const seq = previewSeq;
    /** Nothing else was opened, read again or taken into the editor meanwhile. */
    const still = () =>
      seq === previewSeq && scopeKeyRef.current === key && editorRef.current?.path !== path;
    const show = (next: Omit<Preview, "path" | "name" | "nonce">) => {
      const nonce = ++previewSeq;
      startTransition(() => setPreview({ path, name, nonce, ...next }));
      return nonce;
    };
    const kind = previewKindFor(name);
    const byUrl =
      kind === "image" ||
      kind === "pdf" ||
      kind === "video" ||
      kind === "audio" ||
      (kind === "html" && previewIsolatedRef.current);
    if (byUrl && reachRef.current.reading !== null) return;
    // The version is asked for first: a file that did not change is not read.
    const state = await fileState(files.fileUrl(path, true));
    if (state === null || !still()) return;
    if (state === "gone") {
      if (shown.kind !== "gone") show({ kind: "gone" });
      return;
    }
    const { version } = state;
    if (byUrl) {
      const drawn = servedVersion.current;
      if (shown.kind !== "gone" && drawn?.nonce !== shown.nonce) {
        // Not known at which version it was drawn: known from now on.
        servedVersion.current = { nonce: shown.nonce, version };
        return;
      }
      if (shown.kind !== "gone" && drawn?.version === version) return;
      // The source of a page, once read, is read again with it.
      const source =
        shown.content === undefined
          ? null
          : await fetchTextPreview(files.fileUrl(path), false).catch(() => null);
      if (still()) servedVersion.current = { nonce: show({ kind, ...source }), version };
      return;
    }
    if (version === shown.version) return;
    // A read that fails keeps what is on screen, as after a finished turn.
    const text = await fetchTextPreview(files.fileUrl(path), kind === "unknown").catch(
      () => undefined,
    );
    if (text === undefined || !still()) return;
    if (text !== null) show({ kind: kind === "html" || kind === "md" ? kind : "text", ...text });
    else if (shown.kind === "gone") show({ kind: "unsupported" });
  }, [files, rereadOpen]);

  // A panel that starts with the file it had, or whose page was kept off screen, asks after it.
  useEffect(() => void followDisk(), [followDisk]);

  // Edge-triggered refresh on the panel's hidden -> visible transition (doesn't count the
  // initial mount: mounting itself already fetches once).
  const prevActive = useRef(active);
  useEffect(() => {
    if (active && !prevActive.current) {
      reread();
      void followDisk();
    }
    prevActive.current = active;
  }, [active, reread, followDisk]);

  const lastReloadSignal = useRef(reloadSignal);
  useEffect(() => {
    if (reloadSignal === lastReloadSignal.current) return;
    lastReloadSignal.current = reloadSignal;
    refreshAll();
    rereadOpen();
  }, [reloadSignal, refreshAll, rereadOpen]);

  // Back from out of reach: everything on screen is read afresh in place — the listing and every
  // open folder (listed before, or asked for while the machine was away), the open file as a
  // finished turn re-reads it (an editor holding changes keeps them, and learns whether the file
  // moved meanwhile), a file chosen while the machine was away, and the search in the box.
  backFromAway.current = () => {
    void loadDir("");
    for (const dir of expandedRef.current) if (dir !== "") void loadDir(dir);
    rereadOpen();
    const chosen = selectedPathRef.current;
    if (chosen !== null && previewRef.current?.path !== chosen) void previewPath(chosen);
    setSearchRound((n) => n + 1);
  };

  // External navigation command (clicking a file chip in a message / a file card): opens
  // the tree down to the target and previews it.
  //
  // Each openRequest object is handled exactly once (the ref guard): this effect also
  // re-runs when openFile's identity changes with the session, at which point openRequest
  // is still the OLD session's request — the parent clears it only after child effects.
  // Replaying it against the new session would resurrect the preview the session-switch
  // reset just cleared. The parent creates a fresh object per click, so re-clicking the
  // same file still re-triggers.
  const handledOpenRequest = useRef<{ path: string } | null>(null);
  // Restore persisted Files panel selection when remounting an evicted session.
  useEffect(() => {
    const pending = pendingRestoreViewRef.current;
    if (!pending || pending.scopeKey !== scopeKey || pending.selectedPath === null) return;
    const savedPath = pending.selectedPath;
    if (openRequest && openRequest.path !== savedPath) {
      pending.selectedPath = null;
      return;
    }
    if (openRequest && openRequest.path === savedPath) {
      handledOpenRequest.current = openRequest;
    }
    pending.selectedPath = null;
    if (previewRef.current?.path !== savedPath) {
      void previewPath(savedPath, {
        preserveRichView: true,
        prefetchToken: openRequest,
        kept: true,
      });
    } else if (openRequest && openRequest.path === savedPath) {
      discardPrefetchToken(openRequest);
    }
  }, [scopeKey, openRequest, previewPath]);

  useEffect(() => {
    if (!openRequest || handledOpenRequest.current === openRequest) return;
    handledOpenRequest.current = openRequest;
    openFile(openRequest.path, { locate: true, prefetchToken: openRequest });
  }, [openRequest, openFile]);

  // Persist Files panel view state for lossless session unmount (only when mounted in a dock
  // inside PageWorkspace).
  useEffect(() => {
    if (viewScopeKey === null) return;
    writeFilesViewSnapshot(viewScopeKey, scopeKey, {
      expanded: [...expanded],
      currentDir,
      selectedPath,
      richView,
      treeScrollTop: lastTreeScrollTopRef.current,
    });
  }, [viewScopeKey, scopeKey, expanded, currentDir, selectedPath, richView]);

  /**
   * A rendered Markdown file is about to be drawn, or is and the reader has yet to take it up (the
   * commit after): the head has its buttons all along.
   */
  const readerCame = useRef(restored === null);
  if (reader.attached) readerCame.current = true;
  const readerExpected =
    !readerCame.current && preview?.kind === "md" && richView === "rendered" && editor === null;
  const outline = readerExpected
    ? restored?.outline === true
    : reader.attached && reader.hasOutline && !reader.rail;
  // What was read stays with them, for as long as the window lives.
  useEffect(() => {
    if (keptKey === null) return;
    const text =
      (preview?.kind === "text" || preview?.kind === "md") && preview.content !== undefined
        ? {
            path: preview.path,
            name: preview.name,
            kind: preview.kind,
            content: preview.content,
            truncated: preview.truncated === true,
            version: preview.version,
          }
        : null;
    keepPanel(keptKey, { listings, text, outline, query, hits: searchResult });
  }, [keptKey, listings, preview, outline, query, searchResult]);

  // Capture the tree's scroll offset passively so even an <Activity> hide before unmount
  // preserves the last visible one. When unmounting because the user closed the
  // Workspace tab (×) in this session's dock scope, clear the snapshot so re-adding starts fresh.
  const scopeSessionId = scope.kind === "session" ? scope.sessionId : null;
  useEffect(() => {
    if (viewScopeKey === null) return;
    const host = rootRef.current;
    if (!host) return;
    const onScroll = (event: Event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.hasAttribute("data-tree-scroll")) return;
      lastTreeScrollTopRef.current = target.scrollTop;
      const row = target.querySelector("[data-tree-path]")?.getBoundingClientRect().height;
      // A list with no rows, as a search has until its answer, stands at its top.
      keepPast(keptKey, row ? target.scrollTop / row : 0);
      writeFilesViewSnapshot(viewScopeKey, scopeKey, { treeScrollTop: target.scrollTop });
    };
    host.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      host.removeEventListener("scroll", onScroll, true);
      // In-place scope change (e.g. re-picking a draft's folder): drop the old folder's snapshot
      // rather than writing back to it so re-picking it later starts fresh, matching the base.
      if (scopeKeyRef.current !== scopeKey) {
        deleteFilesViewSnapshot(viewScopeKey, scopeKey);
        forgetPanel(keptKey);
        return;
      }
      const dockScopeMatches = scopeSessionId === null || currentDockScope() === scopeSessionId;
      if (wasOpenInDockRef.current && dockScopeMatches && !isPanelOpen("workspace")) {
        deleteFilesViewSnapshot(viewScopeKey, scopeKey);
        forgetPanel(keptKey);
        return;
      }
      writeFilesViewSnapshot(viewScopeKey, scopeKey, {
        treeScrollTop: lastTreeScrollTopRef.current,
      });
    };
  }, [viewScopeKey, scopeKey, scopeSessionId, keptKey]);

  // Restore saved tree scroll position once the root listing arrives, before it is painted.
  const hasRootListing = listings.has("");
  useLayoutEffect(() => {
    const pending = pendingRestoreViewRef.current;
    if (!pending || pending.scopeKey !== scopeKey || !hasRootListing) return;
    const top = pending.treeScrollTop;
    if (top <= 0) return;
    pending.treeScrollTop = 0;
    const treeScroller = rootRef.current?.querySelector<HTMLElement>("[data-tree-scroll]");
    if (treeScroller) treeScroller.scrollTop = top;
  }, [scopeKey, hasRootListing]);

  // What is being read in the open file stays there: while the panel's width changes, and in a
  // panel mounted anew (the other dock, a conversation come back to), which takes the file up at
  // that place before it is first drawn. Checked on each commit and with each scroll box that
  // arrives, as it is another element with each file, view and editor.
  const kept = useRef<KeptPlace | null>(null);
  const keepPlace = (): void => {
    const box = preview === null ? null : (editorHost.current ?? previewBodyRef.current);
    if (box === (kept.current?.box ?? null)) return;
    kept.current?.release();
    kept.current = null;
    if (box === null || preview === null) return;
    const pending = pendingRestoreViewRef.current;
    const saved = pending !== null && pending.scopeKey === scopeKey ? pending.place : null;
    if (pending !== null) pending.place = null;
    kept.current = keepReadingPlace(box, {
      at: saved?.path === preview.path ? saved.at : null,
      onRest: (previewPlace) => writeFilesViewSnapshot(viewScopeKey, scopeKey, { previewPlace }),
    });
  };
  useLayoutEffect(keepPlace);
  useLayoutEffect(
    () => () => {
      kept.current?.release();
      kept.current = null;
    },
    [],
  );

  // Unsaved changes: the browser's leave-page prompt (reload, tab close — the only text the
  // browser shows is its own), and the dock's close guard for the tab's ×, the one gesture
  // that unmounts this body. Hiding the panel's dock only puts the surface away, draft and
  // all, so it asks nothing.
  const dirty = isDirty(editor);
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Older engines show the prompt only for a set returnValue.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);
  useEffect(() => {
    if (!dirty) return;
    const key = tabKey({ kind: "panel", panel: "workspace" });
    setCloseGuard(key, async () => {
      const ok = await promptDiscard();
      if (ok) discardEditor();
      return ok;
    });
    return () => setCloseGuard(key, null);
  }, [dirty, promptDiscard, discardEditor]);

  // ------------------------------------------------------------------ tree interactions

  /** Opens or closes a directory and makes it the current one; a first open fetches its listing. */
  const toggleDir = useCallback(
    (dir: string) => {
      setCurrentDir(dir);
      const open = !expandedRef.current.has(dir);
      setExpanded((s) => withExpanded(s, dir, open));
      if (open && !listingsRef.current.has(dir)) void loadDir(dir);
    },
    [loadDir],
  );

  /**
   * A directory row's click while the search box holds a query. Every listed directory is
   * already shown open there, so a click cannot mean "collapse this" — it makes the
   * directory current and, when it has never been listed, lists it, which is how the search
   * is extended past what the tree has loaded so far.
   */
  /**
   * The search runs on the server, over the whole Workspace — not over the rows the lazy tree
   * happens to have loaded, which made a match reachable only if its ancestors were already
   * open. Debounced because every keystroke would otherwise walk the tree again, and sequenced
   * because a slower answer for a shorter query must not land on top of a newer one.
   */
  useEffect(() => {
    const needle = query.trim();
    if (needle === "") {
      searchSeq.current += 1;
      hitsFor.current = null;
      setSearchResult(null);
      setSearchError(null);
      return;
    }
    const run = (searchSeq.current += 1);
    const timer = setTimeout(() => {
      void files
        .search(needle)
        .then((res) => {
          if (searchSeq.current !== run) return;
          reachRef.current.answered();
          hitsFor.current = needle;
          setSearchResult({ hits: res.hits, truncated: res.truncated });
          setSearchError(null);
        })
        .catch((e: unknown) => {
          if (searchSeq.current !== run) return;
          // The same search sent again, as on the way back: its hits stand as the listings do.
          if (hitsFor.current === needle && isPassingFailure(e)) {
            if (!reachRef.current.caught(e)) setRereadFailed(true);
            return;
          }
          hitsFor.current = null;
          setSearchResult(null);
          // Out of reach, the search waits with the rest and is sent again once it is back.
          if (reachRef.current.caught(e)) {
            setSearchError(null);
            return;
          }
          reachRef.current.answered();
          setSearchError(failureNode(e, privacyRef.current));
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query, files, searchRound]);

  const openDirForFilter = useCallback(
    (dir: string) => {
      setCurrentDir(dir);
      setExpanded((s) => withExpanded(s, dir, true));
      if (!listingsRef.current.has(dir)) void loadDir(dir);
    },
    [loadDir],
  );

  /** A directory hit is somewhere to go, not something to unfold: opening one leaves the search behind and lands the tree there. */
  const openDirFromSearch = useCallback(
    (dir: string) => {
      setQuery("");
      openDirForFilter(dir);
    },
    [openDirForFilter],
  );

  const backToTree = (): void => {
    void navigateGuarded(null, () => {
      setSelectedPath(null);
      setPreview(null);
    });
  };

  const setTree = (visible: boolean): void => {
    setTreeVisible(visible);
    writeTreeVisible(visible);
  };

  const setWrap = (wrap: boolean): void => {
    setWrapLines(wrap);
    writeWrapLines(wrap);
  };

  // ----------------------------------------------------------------------------- editing

  /**
   * Opens the editor on the file in the preview, where the preview was: the source view's
   * scroll is read before anything awaits, and the editor opens at it with the caret at the
   * start of the first line in view (FileEditor), so Edit moves nothing on screen.
   */
  const startEdit = async (): Promise<void> => {
    const current = previewRef.current;
    if (current === null || !canEditPreview(current)) return;
    const body = previewBodyRef.current;
    const at = body === null ? undefined : readCodePlace(body);
    // Content and version are read together and stored together, so one missing means both
    // are: an isolated HTML preview mounted without its text. Read it now, and refuse a
    // file the bounded read cannot hold whole — saving a partial text back would truncate
    // the file.
    let content = current.content;
    let version = current.version;
    if (content === undefined || version === undefined) {
      try {
        const result = await fetchTextPreview(files.fileUrl(current.path), false);
        if (result === null || result.truncated) {
          toastError(S.files.editTooLarge(TEXT_PREVIEW_LIMIT / 1024));
          return;
        }
        ({ content, version } = result);
        setPreview((p) =>
          p !== null && p.path === current.path
            ? { ...p, content: result.content, truncated: false, version: result.version }
            : p,
        );
      } catch (err) {
        toastApiError(err, { text: S.files.loadFailed, ...privacyRef.current });
        return;
      }
    }
    if (previewRef.current?.path !== current.path) return;
    editorOpening.current = at;
    setEditor({ path: current.path, baseline: content, draft: content, version });
  };

  // A file the New dialog just made: the editor opens on it as soon as its preview lands. Read
  // off the committed preview, since that is what startEdit opens the editor on.
  const editOnOpen = useRef<string | null>(null);
  useEffect(() => {
    if (preview === null || editOnOpen.current !== preview.path) return;
    editOnOpen.current = null;
    if (editorRef.current === null) void startEdit();
    // startEdit is this render's own; the preview landing is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview]);

  const updateDraft = (draft: string): void => {
    const current = editorRef.current;
    if (current === null) return;
    setEditor({ ...current, draft });
    const key = draftKey(scopeKey, current.path);
    if (draft === current.baseline) unsavedDrafts.delete(key);
    else unsavedDrafts.set(key, draft);
  };

  /**
   * Whether the save under way leaves the editor once it lands: the header's ✓ is "done" and
   * returns to the preview, the save shortcut keeps the editor open, as a code editor's does.
   * Read when the write lands, so it outlives the conflict dialog in between.
   */
  const leaveOnSave = useRef(false);

  /** The header's Edit, where the keyboard picks up once the editor is gone. */
  const editButtonRef = useRef<HTMLButtonElement | null>(null);
  const focusAfterLeave = useRef(false);

  /**
   * Back to the source view, the draft dropped without asking: the header's ✗ is the discard
   * itself, and a save that has just landed has nothing left to lose. The source view comes
   * back where the editor was scrolled, not where it was before Edit, and the focus goes to Edit
   * (or the preview) rather than falling to the page with the button that had it.
   */
  const leaveEditor = (): void => {
    const host = editorHost.current;
    bodyScrollOnReturn.current = host === null ? null : readCodePlace(host);
    focusAfterLeave.current = true;
    discardEditor();
  };
  useEffect(() => {
    if (editor !== null || !focusAfterLeave.current) return;
    focusAfterLeave.current = false;
    (editButtonRef.current ?? previewBodyRef.current)?.focus({ preventScroll: true });
  }, [editor]);

  /** A save asked for: by the ✓ (`leave`, back to the preview once written) or by the shortcut. */
  const requestSave = (leave = false): void => {
    const current = editorRef.current;
    if (current === null || saving) return;
    if (!isDirty(current)) {
      // Nothing to write: ✓ is done all the same, while the shortcut says why nothing happened.
      if (leave) leaveEditor();
      else toastInfo(S.common.noChangesToSave);
      return;
    }
    leaveOnSave.current = leave;
    // The press is the decision, so an ordinary save writes at once. Already known to have
    // moved under the editor, it asks the conflict question instead — sending the stale
    // precondition first would only earn the same dialog a round trip later.
    if (current.changedOnDisk === true) setConflict({ name: baseName(current.path) });
    else void save();
  };

  /**
   * Writes the draft back. The save carries the version the editor opened with, so the
   * server refuses it (409) if the file has been rewritten since — the conflict dialog then
   * offers `overwrite`, which is the same write with no precondition. The draft is never
   * dropped on a refusal: the editor stays exactly as the user left it.
   *
   * A save from the ✓ returns to the preview once it lands — unless something was typed while
   * the write was in flight, which stays in the editor, unsaved. A save from the shortcut
   * leaves the editor open, as a code editor does: nothing remounts it, so
   * the caret, the selection and the scroll stay where they were. What was written becomes the
   * baseline — anything typed while the write was in flight stays unsaved on top of it — and
   * the version the write produced is the next save's precondition. A server that reports no
   * version leaves nothing safe to save against, so there the editor closes and the next Edit
   * reads the file again.
   */
  const save = async (opts?: { overwrite?: boolean }): Promise<void> => {
    setConflict(null);
    const current = editorRef.current;
    if (current === null) return;
    const sent = current.draft;
    const blob = new Blob([sent]);
    if (blob.size > WORKSPACE_UPLOAD_LIMIT_MB * MB_BYTES) {
      toastError(S.files.saveTooLarge(WORKSPACE_UPLOAD_LIMIT_MB));
      return;
    }
    const key = scopeKey;
    setSaving(true);
    try {
      const written = await files.write(
        current.path,
        await blobToBase64(blob),
        opts?.overwrite ? undefined : current.version,
      );
      if (scopeKeyRef.current !== key) return;
      const stash = draftKey(key, current.path);
      if (leaveOnSave.current && editorRef.current?.draft === sent) {
        leaveEditor();
      } else if (written === null) {
        unsavedDrafts.delete(stash);
        setEditor(null);
      } else {
        setEditor((e) =>
          e !== null && e.path === current.path
            ? { ...e, baseline: sent, version: written, changedOnDisk: false }
            : e,
        );
        if (editorRef.current?.draft === sent) unsavedDrafts.delete(stash);
      }
      // The preview holds what was written; a fresh nonce remounts an HTML iframe onto it.
      const nonce = ++previewSeq;
      setPreview((p) =>
        p !== null && p.path === current.path
          ? { ...p, content: sent, truncated: false, version: written ?? undefined, nonce }
          : p,
      );
      const dir = parentDir(current.path);
      setListings((m) =>
        upsertEntry(m, dir, {
          name: baseName(current.path),
          kind: "file",
          sizeBytes: blob.size,
          mtime: new Date().toISOString(),
        }),
      );
      void loadDir(dir);
      toastSuccess(S.common.saved);
    } catch (err) {
      if (scopeKeyRef.current !== key) return;
      // The write precondition refused it: the file is no longer the one that was opened.
      // Ask rather than report — overwriting is a legitimate answer, it just has to be the
      // user's, and neither answer costs them their text.
      if (err instanceof ApiError && err.code === "file_changed") {
        setEditor((e) => (e === null ? e : { ...e, changedOnDisk: true }));
        setConflict({ name: baseName(current.path) });
        return;
      }
      toastApiError(err, privacyRef.current);
    } finally {
      if (scopeKeyRef.current === key) setSaving(false);
    }
  };

  // ------------------------------------------------------------------------------ upload

  const doUpload = async (picked: File[], dir: string): Promise<void> => {
    const key = scopeKey;
    setUploading({ done: 0, total: picked.length });
    const uploaded: string[] = [];
    try {
      for (const [i, file] of picked.entries()) {
        const b64 = await blobToBase64(file);
        await files.write(joinWorkspacePath(dir, file.name), b64);
        if (scopeKeyRef.current !== key) return;
        uploaded.push(file.name);
        // The row appears as each file lands; the listing is re-read afterwards for the
        // server's own size and time.
        setListings((m) =>
          upsertEntry(m, dir, {
            name: file.name,
            kind: "file",
            sizeBytes: file.size,
            mtime: new Date().toISOString(),
          }),
        );
        setUploading({ done: i + 1, total: picked.length });
      }
      toastSuccess(S.files.uploadedCount(uploaded.length));
    } catch (err) {
      toastApiError(err, privacyRef.current);
    } finally {
      if (scopeKeyRef.current === key) setUploading(null);
    }
    if (scopeKeyRef.current !== key || uploaded.length === 0) return;
    setExpanded((s) => withExpanded(s, dir, true));
    void loadDir(dir);
    // The first uploaded file opens, unless the editor holds typed changes — an upload is
    // no reason to ask about those.
    if (!isDirty(editorRef.current)) openFile(joinWorkspacePath(dir, uploaded[0]!));
  };

  /**
   * Size-checks a picked or dropped batch against the endpoint's ceiling (oversize files are
   * named and skipped, nothing is uploaded to earn the refusal), then confirms overwrites:
   * names already present in the target directory — listed on demand, so the check is
   * against the real directory, not a stale or missing listing.
   */
  const stageUpload = async (picked: File[], dir: string): Promise<void> => {
    if (uploadingRef.current !== null) return;
    const { accepted, rejected } = splitBySize(picked, WORKSPACE_UPLOAD_LIMIT_MB);
    if (rejected.length > 0) {
      toastError(
        S.files.uploadTooLarge(rejected.map((f) => f.name).join(", "), WORKSPACE_UPLOAD_LIMIT_MB),
      );
    }
    if (accepted.length === 0) return;
    const key = scopeKey;
    if (!listingsRef.current.has(dir) && !(await loadDir(dir))) return;
    if (scopeKeyRef.current !== key) return;
    const existing = new Set((listingsRef.current.get(dir) ?? []).map((entry) => entry.name));
    const clashes = accepted.filter((f) => existing.has(f.name)).map((f) => f.name);
    if (clashes.length > 0) setPendingUpload({ files: accepted, clashes, dir });
    else void doUpload(accepted, dir);
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>): void => {
    const picked = e.target.files ? [...e.target.files] : [];
    e.target.value = "";
    if (picked.length > 0) void stageUpload(picked, currentDirRef.current);
  };

  /** The menu's own picker: same staging, but into the folder that was right-clicked. */
  const onMenuPick = (e: ChangeEvent<HTMLInputElement>): void => {
    const picked = e.target.files ? [...e.target.files] : [];
    e.target.value = "";
    if (picked.length > 0) void stageUpload(picked, menuUploadDir.current);
  };

  // --------------------------------------------------------------------------------- new

  /**
   * Opens the New dialog for a text file or a folder in `dir`. A text file starts as
   * `untitled.txt` with the stem selected, so typing replaces the name and keeps the extension;
   * a folder starts empty.
   */
  const beginCreate = (kind: "file" | "dir", dir: string): void => {
    setCreateName(kind === "file" ? DEFAULT_TEXT_FILE_NAME : "");
    setCreateTarget({ kind, dir });
  };

  /**
   * Creates what the dialog names. An existing name is refused by the server with nothing
   * written, and the dialog stays open on the name so it can be changed. A new folder opens in
   * the tree and becomes the current directory, so the next upload or New lands in it. A new
   * text file opens in the editor — unless the editor holds typed changes, which a new file is
   * no reason to ask about (the rule uploads follow): then it is only shown in the tree.
   */
  const applyCreate = async (): Promise<void> => {
    const target = createTarget;
    const name = newEntryName(createName);
    if (target === null || name === "" || creating) return;
    const path = joinWorkspacePath(target.dir, name);
    const key = scopeKey;
    setCreating(true);
    try {
      await files.create({ path, kind: target.kind });
      if (scopeKeyRef.current !== key) return;
      setCreateTarget(null);
      toastSuccess(S.files.created(baseName(path)));
      if (target.kind === "dir") {
        setCurrentDir(path);
        setExpanded((s) => withExpanded(s, path, true));
        await locate(path);
        if (scopeKeyRef.current === key) void loadDir(path);
        return;
      }
      if (isDirty(editorRef.current)) {
        await locate(path);
        return;
      }
      editOnOpen.current = path;
      openFile(path, { locate: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === "target_exists") {
        toastError(S.files.targetExists(path));
      } else {
        toastApiError(err, privacyRef.current);
      }
    } finally {
      if (scopeKeyRef.current === key) setCreating(false);
    }
  };

  /**
   * Asks the server to show the file in the machine's file manager. Only the shell's own
   * window offers this, so a refusal here is a real failure — no file manager on the box, or
   * a command that would not start — and it is reported rather than swallowed. Nothing on
   * screen changes either way: the window that opens is not this one.
   */
  const revealInFolder = async (filePath: string): Promise<void> => {
    try {
      await files.reveal(filePath);
    } catch (err) {
      toastApiError(err, privacyRef.current);
    }
  };

  /** Downloads a file through the app's downloader, which lists it with its progress. */
  const downloadFile = (filePath: string): void => {
    void startDownload({ url: files.fileUrl(filePath, true), name: baseName(filePath) });
  };

  // ------------------------------------------------------------------------ context menus

  const copyPath = (target: FileMenuTarget): void => void copyAndSay(target.path);

  const addToChat = (target: FileMenuTarget): void => {
    onAddReference?.({
      kind: target.kind,
      path: target.path,
      text: pathReference(target.path, target.kind),
    });
  };

  const uploadInto = (dir: string): void => {
    menuUploadDir.current = dir;
    menuUploadRef.current?.click();
  };

  /** Dismisses the row menu. Every action closes it first, so nothing runs under a panel still on screen. */
  const closeTreeMenu = (): void => {
    setTreeMenuOpen(false);
  };

  /**
   * The tree's context menu (the kit's, on the scroller that holds the rows): a right-click, a
   * press-and-hold, or Shift+F10 / the ContextMenu key on the focused row. A row opens the menu
   * for its entry, and the blank space under the rows opens the New menu for the Workspace root.
   * The target is read off the gesture that opens it; the search box sits outside the scroller,
   * so the browser's own menu stands there, which is what it needs to be pasteable into.
   */
  const onTreeMenuOpenChange = (open: boolean, details: { event?: Event }): void => {
    if (!open) {
      setTreeMenuOpen(false);
      return;
    }
    const target = details.event?.target ?? null;
    const row = hitRow(target);
    const blank = row === null ? hitBlank(target) : null;
    if (row === null && blank === null) return;
    setTreeMenuTarget(row === null ? "blank" : { path: row.path, kind: row.kind });
    setTreeMenuOpen(true);
  };

  /**
   * The rendered source lines a preview selection can be measured against — the source view's
   * own, and deliberately none in the rendered Markdown and HTML views. A Markdown body draws
   * code blocks of its own, whose line spans would answer with a line number belonging to some
   * other file; no range at all is the honest reading there.
   */
  const sourceLines = (host: HTMLElement | null): HTMLElement[] => {
    const p = previewRef.current;
    const source = p !== null && (p.kind === "text" || richViewRef.current === "source");
    return source && host !== null ? [...host.querySelectorAll<HTMLElement>(".line")] : [];
  };

  /**
   * Reads the selection the gesture landed on, and puts it back.
   *
   * Both halves are needed. Read, because focusing the menu can collapse the live selection,
   * so what the menu acts on has to be captured before the panel opens. Put back, because
   * that collapse is also visible: a right-click inside selected text would clear the
   * highlight the user made, on a gesture that was only asking what could be done with it.
   *
   * A Mac selects the word under a right-click before it asks for the menu. Nobody chose that word:
   * what counts is what was selected as the press began, and only under a press that is on it.
   */
  const captureMenuSelection = (event: Event | undefined): void => {
    const pressed = selectedAtPress.current;
    const kept = pressed === undefined ? selectedInPreview() : pressed;
    const meant =
      pressed === undefined ||
      kept === null ||
      !(event instanceof MouseEvent) ||
      onSelection(kept.range, event.clientX, event.clientY);
    setMenuSelection(meant ? kept : null);
    if (kept !== null) restoreSelection(kept.range);
    else if (pressed !== undefined) window.getSelection()?.removeAllRanges();
  };
  const selectedInPreview = (): PreviewSelection | null => {
    const host = previewBodyRef.current;
    return window.getSelection()?.isCollapsed === false
      ? readSelection(host, sourceLines(host))
      : null;
  };

  /**
   * The preview's context menu. Its target is always the file on screen, so the only thing to
   * resolve is whether a selection sits inside the preview: as the press that opens the menu
   * began, or, for the keyboard, now.
   */
  const onPreviewMenuOpenChange = (open: boolean, details: { event?: Event }): void => {
    if (open) captureMenuSelection(details.event);
    setPreviewMenuOpen(open);
  };

  const addSelectionToChat = (p: Preview, selection: PreviewSelection): void => {
    onAddReference?.({
      path: p.path,
      text: selectionBlock({
        path: p.path,
        language: languageForFileName(p.name),
        selection: selection.text,
        fromLine: selection.fromLine,
        toLine: selection.toLine,
      }),
      kind: "quote",
      ...(selection.fromLine === undefined || selection.toLine === undefined
        ? {}
        : { fromLine: selection.fromLine, toLine: selection.toLine }),
    });
    // The text stays selected: contributing a quote to the conversation is not an edit to the
    // preview, and losing the highlight would cost the reader their place in the file.
    restoreSelection(selection.range);
  };

  // -------------------------------------------------------------------------------- drop
  // The panel is its own drop region, decided by the same stateless rule as the chat
  // area's (dropRegionAction): every event re-derives whether a file drag is over the panel,
  // so no missed event can strand the overlay. Claiming the drag here (preventDefault on
  // dragover) is what makes the app-shell guard stand aside and the browser deliver the
  // drop; the chat area's zone tests events against its own region and ignores these.
  const applyDrag = (
    signal: DragSignal,
    e: ReactDragEvent<HTMLDivElement>,
    inside: boolean,
  ): { accept: boolean; targetDir: string } => {
    const action = dropRegionAction(signal, isFileDrag(e.dataTransfer.types), inside);
    const targetDir =
      action.active || action.accept ? dropTargetDir(hitRow(e.target), currentDirRef.current) : "";
    if (action.claim) {
      e.preventDefault();
      e.dataTransfer.dropEffect = "copy";
    }
    const shown = action.active ? targetDir : "";
    // dragover fires tens of times a second; only a real change is routed through state.
    setDrag((d) =>
      d.active === action.active && d.targetDir === shown
        ? d
        : { active: action.active, targetDir: shown },
    );
    return { accept: action.accept, targetDir };
  };
  const onDragOver = (e: ReactDragEvent<HTMLDivElement>): void => {
    applyDrag("over", e, true);
  };
  // `relatedTarget` is where the drag is going: still inside the panel means an internal
  // element boundary was crossed and nothing changed.
  const onDragLeave = (e: ReactDragEvent<HTMLDivElement>): void => {
    const root = rootRef.current;
    applyDrag(
      "leave",
      e,
      root !== null && e.relatedTarget instanceof Node && root.contains(e.relatedTarget),
    );
  };
  const onDrop = (e: ReactDragEvent<HTMLDivElement>): void => {
    const { accept, targetDir } = applyDrag("drop", e, true);
    if (!accept) return;
    const dropped = pickDroppedFiles(e.dataTransfer);
    if (dropped.dirs.length > 0) toastError(S.files.folderDropSkipped(dropped.dirs.join(", ")));
    if (dropped.files.length > 0) void stageUpload(dropped.files, targetDir);
  };

  // ------------------------------------------------------------------------------ render

  const filter = query.trim();
  const rows = useMemo(
    () => (filter === "" ? flattenTree(listings, expanded) : searchRows(searchResult?.hits ?? [])),
    [listings, expanded, filter, searchResult],
  );
  /** The rows the panel came with: another listing has others at the place that was kept. */
  const [firstRows] = useState(rows);
  const rootListing = listings.get("");
  /**
   * What the path strip names: the open file, or the current directory when none is open.
   * One strip rather than a directory row above a filename row — they are one fact, and the
   * two rows spent a whole line of a panel that can be very narrow saying it twice. The strip
   * fits tail first, so the file's own name is the last thing to go and the leading directories
   * collapse into a single "…" ahead of it.
   */
  const crumbTarget = selectedPath ?? currentDir;
  const crumbSegments = crumbTarget === "" ? [rootLabel] : [rootLabel, ...crumbTarget.split("/")];
  const crumbPath = crumbTarget === "" ? rootLabel : `${rootLabel}/${crumbTarget}`;
  const showTree = narrow ? selectedPath === null : treeVisible;
  const treeAlone = narrow && showTree;
  const canEdit = preview !== null && editor === null && canEditPreview(preview);
  /** The source view is on screen: a text file, or Markdown/HTML with the toggle on Source. */
  const sourceShown =
    preview !== null &&
    (preview.kind === "text" ||
      ((preview.kind === "md" || preview.kind === "html") && richView === "source"));
  /** The file's text is on screen to read or to edit. Both present it the same way, so both take the Wrap toggle. */
  const textShown =
    sourceShown || (preview !== null && editor !== null && editor.path === preview.path);
  const copyableText =
    preview !== null && editor !== null && editor.path === preview.path
      ? editor.draft
      : sourceShown && preview !== null
        ? preview.content
        : undefined;
  /** The upload picker's one name — its accessible name and its tooltip both — carrying the running count while an upload is in flight. */
  const uploadLabel =
    uploading !== null ? S.files.uploading(uploading.done, uploading.total) : S.files.upload;
  /** Likewise for the preview's external link, which folds the sandboxing caveat into its name when there is one. */
  const openInNewTabLabel = previewIsolated
    ? S.files.openInNewTab
    : `${S.files.openInNewTab}: ${S.files.previewNotIsolatedHint}`;
  const dirLabel = (dir: string): string => (dir === "" ? rootLabel : dir);
  /** What the tree's buttons put into the current directory: the one the path names. */
  const newHere = (onRefresh?: () => void) =>
    newMenu(
      {
        onNewFile: () => beginCreate("file", currentDirRef.current),
        onNewFolder: () => beginCreate("dir", currentDirRef.current),
        onUpload: () => toolbarUploadRef.current?.click(),
        uploading: uploading !== null ? `${uploading.done}/${uploading.total}` : undefined,
        onRefresh,
      },
      S.files.upload,
    );
  /** What goes into `dir` from a right-click on it, or on the blank space under the tree (""). */
  const newInto = (dir: string): NewMenuActs => ({
    onNewFile: () => beginCreate("file", dir),
    onNewFolder: () => beginCreate("dir", dir),
    onUpload: () => {
      closeTreeMenu();
      uploadInto(dir);
    },
    uploading: uploading !== null ? `${uploading.done}/${uploading.total}` : undefined,
    ...(dir === "" ? { onRefresh: refreshAll } : {}),
  });
  /** What can be done with an entry, from its row or from the preview of the file on screen. */
  const entryMenu = (
    target: FileMenuTarget,
    more: Pick<FileMenuActs, "onCopySelection" | "onAddSelection"> = {},
  ) => {
    const fixed = protectedPaths?.has(target.path) === true;
    return fileMenu(target, {
      onOpen: target.path === selectedPath ? undefined : openFile,
      onReveal: isShellWindow ? (path) => void revealInFolder(path) : undefined,
      onCopyPath: copyPath,
      onDownload: downloadFile,
      onAddToChat: onAddReference === undefined ? undefined : addToChat,
      into: newInto,
      onRename: fixed ? undefined : (t) => beginFileAction(t.path, "rename", t.kind),
      onDelete: fixed ? undefined : (t) => beginFileAction(t.path, "delete"),
      ...more,
    });
  };

  // The tree pane: its body says, in order, that the root listing failed, that it is on its way,
  // that a search failed, and that a search's answer has not arrived yet — an empty list there
  // would read as "nothing matches", the one answer that must not be guessed.
  const tree = (
    <ContextMenu open={treeMenuOpen} onOpenChange={onTreeMenuOpenChange}>
      <TreePane
        compact={inDock}
        path={treeAlone ? <FilesPath crumbs={crumbSegments} title={crumbPath} /> : undefined}
        search={{
          value: query,
          onChange: setQuery,
          placeholder: S.files.searchShort,
          label: S.files.searchPlaceholder,
        }}
        actions={
          <>
            <FilesAction label={S.files.refresh} onClick={refreshAll}>
              <RefreshCwIcon />
            </FilesAction>
            {/* One menu for what adds to the current directory — the one the path names and
                uploads land in: a text file, a folder, or files from this device. While an
                upload runs its count is the menu's name and the trigger turns to a spinner. */}
            <DropdownMenu open={newMenuOpen} onOpenChange={setNewMenuOpen}>
              <FilesMenuAction
                label={uploading !== null ? uploadLabel : S.files.newMenu}
                trigger={DropdownMenuTrigger}
              >
                {uploading !== null ? <Spinner /> : <PlusIcon />}
              </FilesMenuAction>
              <DropdownMenuContent align="end" className={ROW_MENU_WIDTH}>
                <RowMenuItems kind="dropdown" items={newHere()} />
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
        compactActions={
          // The same three in one menu, for a tree column too narrow for the box beside them.
          <DropdownMenu>
            <FilesMenuAction
              label={uploading !== null ? uploadLabel : S.files.treeActions}
              trigger={DropdownMenuTrigger}
            >
              {uploading !== null ? <Spinner /> : <MoreHorizontalIcon />}
            </FilesMenuAction>
            <DropdownMenuContent align="end" className={ROW_MENU_WIDTH}>
              <RowMenuItems kind="dropdown" items={newHere(refreshAll)} />
            </DropdownMenuContent>
          </DropdownMenu>
        }
        error={rootError ?? (rootListing === undefined ? null : searchError)}
        loading={rootError === null && rootListing === undefined}
        pending={filter !== "" && searchResult === null ? S.files.searching : null}
        note={
          searchResult?.truncated === true
            ? S.files.searchTruncated(searchResult.hits.length)
            : rereading
              ? S.common.loading
              : rereadFailed
                ? S.common.refreshFailed
                : null
        }
        empty={rows.length === 0}
        wrapBody={(body) => (
          <ContextMenuTrigger render={<div className="flex min-h-0 flex-1 flex-col" />}>
            {body}
          </ContextMenuTrigger>
        )}
      >
        <WorkspaceTreeView
          rows={rows}
          only={treeWhole || rows !== firstRows ? null : rowsInView(restored?.past ?? 0, rows)}
          selectedPath={selectedPath}
          currentDir={currentDir}
          loadingDirs={loadingDirs}
          dropTargetDir={drag.active ? drag.targetDir : null}
          scrollTo={scrollTo}
          markedPath={
            treeMenuOpen && treeMenuTarget !== null && treeMenuTarget !== "blank"
              ? treeMenuTarget.path
              : null
          }
          rootEmpty={rootListing !== undefined && rootListing.length === 0}
          filtering={filter !== ""}
          onToggleDir={filter === "" ? toggleDir : openDirFromSearch}
          onOpenFile={openFile}
        />
      </TreePane>
      {/* The row menu, or the New menu for the blank space under the rows, at the point the
          gesture landed. */}
      {treeMenuTarget !== null && (
        <ContextMenuContent className={cn(ROW_MENU_WIDTH, "max-w-[calc(100vw-2rem)]")}>
          <RowMenuItems
            kind="context"
            items={treeMenuTarget === "blank" ? newMenu(newInto("")) : entryMenu(treeMenuTarget)}
          />
        </ContextMenuContent>
      )}
    </ContextMenu>
  );

  /**
   * Soft wrap. One toggle and one remembered answer for the source view and the editor alike —
   * they are the same file seen two ways, and a second preference would let Edit reflow the
   * file under the line the user was aiming at.
   */
  const wrapToggle = textShown && (
    <FilesToggle label={S.files.wrapLines} pressed={wrapLines} onPressedChange={setWrap}>
      <WrapTextIcon />
    </FilesToggle>
  );

  /** The file on screen is open in the editor. */
  const editingShown = preview !== null && editor !== null && editor.path === preview.path;
  /**
   * A slot the bar keeps while the editor is open (disabled where its control has nothing to do
   * there), so nothing beside it moves — until the bar is too narrow for the draft's own words,
   * where these slots give their room up first.
   */
  const reservedSlot = "@max-[48rem]/files-bar:hidden";

  /** The view switch: in the editor it stays where it was, on Source (what the editor edits), disabled. */
  const richToggle = preview !== null && (preview.kind === "html" || preview.kind === "md") && (
    <Segmented
      size="sm"
      aria-label={S.files.viewLabel}
      value={editingShown ? "source" : richView}
      onValueChange={(value) => setRichView(value === "source" ? "source" : "rendered")}
      disabled={editingShown}
      className={cn("shrink-0", editingShown && reservedSlot)}
    >
      <SegmentedItem value="rendered">{S.files.htmlRendered}</SegmentedItem>
      <SegmentedItem value="source">{S.files.htmlSource}</SegmentedItem>
    </Segmented>
  );

  /** Edit, in the path row for every file that can be edited; disabled, in its place, while the editor is open. */
  const editButton = preview !== null && canEditPreview(preview) && (
    <FilesAction
      ref={editButtonRef}
      label={S.common.edit}
      onClick={() => void startEdit()}
      disabled={!canEdit}
      className={editingShown ? reservedSlot : undefined}
    >
      <PenLineIcon />
    </FilesAction>
  );

  /** An HTML file, which also opens as a page of its own in a new tab. */
  const htmlFile = preview !== null && preview.kind !== "gone" && /\.html?$/i.test(preview.name);

  /**
   * What acts on the text on screen (wrap, copy, open the page): the leading part of the path
   * row's actions, inboard of the view switch, so what comes and goes with the view never moves
   * the switch or the actions every view shares.
   */
  const textActions = preview !== null && (
    <>
      {/* Soft wrap is a property of the surface under the bar, and the editor lays its
            textarea over that same surface — so it rides here in both modes, which is also
            the only place the editor can reach it from. */}
      {wrapToggle}
      {/* Copy the draft while editing, otherwise the text in the preview. */}
      {copyableText !== undefined && (
        <>
          <FilesAction label={S.chat.copyCode} onClick={() => void copyText(copyableText)}>
            {copied ? <CheckIcon /> : <CopyIcon />}
          </FilesAction>
          {/* Sibling, not a child: the button's accessible name stays the label, and the
                glyph swap is silent without this region. */}
          <span role="status" className="sr-only">
            {copied ? S.common.copied : ""}
          </span>
        </>
      )}
      {/* rel="noopener noreferrer" is load-bearing, not boilerplate: the preview must not
            keep a handle back to this window, which is the whole point of serving it from a
            separate origin.

            Without a separate preview origin the page opens sandboxed, and the caveat joins
            the name rather than riding a ⚠ beside it: the name is all an icon-only control
            has, and the tooltip shows the same words so the two cannot disagree. The tint is
            a second carrier, never the only one. */}
      {htmlFile && (
        <FilesAction
          label={openInNewTabLabel}
          className={previewIsolated ? undefined : "text-warning hover:text-warning"}
          nativeButton={false}
          render={
            <a href={files.previewUrl(preview.path)} target="_blank" rel="noopener noreferrer" />
          }
        >
          <ExternalLinkIcon />
        </FilesAction>
      )}
    </>
  );

  /**
   * The rendered Markdown view's adapters, rebuilt only for another file or another read of it:
   * react-markdown takes them as element types, so a fresh map would make the reader parse the
   * file again and remount every image and link on each render of the panel — and the panel
   * renders on every heading the reader scrolls past.
   */
  const mdPath = preview?.path ?? "";
  const mdNonce = preview?.nonce ?? 0;
  const markdownComponents = useMemo<Components>(
    () => ({
      // Relative images are resolved against the md file's directory into the file API
      // (otherwise resolving against the app's origin would always 404). `v` is the read
      // nonce, not a cache-buster for its own sake: a Workspace image is rewritten under
      // the same path, and without it a re-read of the Markdown would keep painting the
      // previous bytes from the browser's image cache.
      img: ({ src, alt }) => (
        <img
          src={
            typeof src === "string" && !EXTERNAL_REF_RE.test(src)
              ? `${files.fileUrl(resolveRelative(parentDir(mdPath), src))}&v=${mdNonce}`
              : src
          }
          alt={alt ?? ""}
          loading="lazy"
          className="max-w-full"
        />
      ),
      // External links open in a new tab; relative links point to a Workspace file,
      // clicking opens it in the tree and the preview; in-page anchors keep default behavior.
      a: ({ href, children }) => {
        if (typeof href !== "string" || href.startsWith("#")) {
          return <a href={href}>{children}</a>;
        }
        if (EXTERNAL_REF_RE.test(href)) {
          return (
            <a href={href} target="_blank" rel="noreferrer">
              {children}
            </a>
          );
        }
        const target = resolveRelative(parentDir(mdPath), href);
        return (
          <a
            href={files.fileUrl(target)}
            onClick={(e) => {
              e.preventDefault();
              openFile(target, { locate: true });
            }}
          >
            {children}
          </a>
        );
      },
    }),
    [files, openFile, mdPath, mdNonce],
  );

  /** A part of the view still on its way, or the fetch that failed to bring it. */
  const pendingSource = (): PreviewView =>
    sourceError !== null ? { kind: "error", message: sourceError } : { kind: "loading" };

  /** What the preview pane draws for the file on screen. */
  const previewViewOf = (p: Preview): PreviewView => {
    const truncatedNote = p.truncated === true ? S.files.previewTruncated : undefined;
    // The browser keeps a page's pictures and recordings by their address, whatever `no-store`
    // says: with the nonce in it, a file read again is not the bytes from before it was rewritten.
    const src = `${files.fileUrl(p.path)}&v=${p.nonce}`;
    if (p.kind === "image") {
      return {
        kind: "image",
        src,
        alt: p.name,
        reloadKey: p.nonce,
      };
    }
    if (p.kind === "pdf") {
      return {
        kind: "pdf",
        src,
        title: p.name,
        reloadKey: p.nonce,
      };
    }
    if (p.kind === "video" || p.kind === "audio") {
      return {
        kind: "media",
        media: p.kind,
        src,
        title: p.name,
        unplayable: S.files.previewUnplayable,
        reloadKey: p.nonce,
      };
    }
    if (p.kind === "html" && richView === "rendered") {
      if (previewIsolated) {
        return {
          kind: "embed",
          node: (
            // Same URL and serving path as "open in new tab": the app-origin redirect mints
            // a token and 302s to the separate preview origin, where the document has a real
            // base URL — relative subresources (<img src="foo.png">, app.js, style.css)
            // resolve and load, and storage works, exactly as in the new-page preview.
            // allow-same-origin is safe here precisely because the document IS on a separate
            // origin: it grants the preview origin's identity, not the app's, so the frame
            // still can't reach the app's cookies or DOM. Popups stay sandboxed (no
            // allow-popups-to-escape-sandbox); allow-downloads keeps download links inside
            // the page working, as they do in the new tab. The key remounts the iframe on
            // every previewPath call — its src alone wouldn't change when the same file is
            // re-opened after the agent rewrote it.
            <iframe
              key={p.nonce}
              src={files.previewUrl(p.path)}
              title={p.name}
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
              // An HTML page is drawn on white, as a browser tab draws it.
              className="h-full min-h-[60vh] w-full rounded-md border bg-white"
            />
          ),
        };
      }
      const full = htmlDocument?.nonce === p.nonce ? htmlDocument : null;
      if (full && "error" in full) return { kind: "error", message: full.error };
      const html = p.truncated ? full?.html : p.content;
      if (html === undefined) return p.truncated ? { kind: "loading" } : pendingSource();
      return {
        kind: "embed",
        node: (
          // No separate preview origin: srcDoc fallback. sandbox allows scripts but
          // **without allow-same-origin**: the iframe has an opaque origin, so scripts can
          // run to fully render the page, yet can't read the app's same-origin cookies /
          // DOM (an XSS defense). The storage shim is injected to avoid a SecurityError
          // when a script accesses localStorage from an opaque origin. srcdoc has no real
          // base URL, so relative subresources cannot resolve here — that's what the
          // isolated branch above fixes.
          <iframe
            srcDoc={withStorageShim(html)}
            title={p.name}
            sandbox="allow-scripts"
            // An HTML page is drawn on white, as a browser tab draws it.
            className="h-full min-h-[60vh] w-full rounded-md border bg-white"
          />
        ),
      };
    }
    if (p.kind === "md" && richView === "rendered") {
      // Markdown's default rendered view: the reading box and pipeline message bodies use
      // (static HTML with no script execution surface, so no iframe sandbox is needed), with
      // the image and link adapters swapped for ones that know the Workspace.
      return {
        kind: "markdown",
        text: p.content ?? "",
        truncatedNote,
        // Another file starts the reader over: at the top, its find closed.
        docKey: p.path,
        components: markdownComponents,
      };
    }
    if (p.kind === "text" || p.kind === "html" || p.kind === "md") {
      // Isolated HTML reaches the Source view before its lazy fetch lands: a skeleton (or the
      // fetch's own error) — toggling back to Rendered is unaffected, and re-entering Source
      // retries the fetch.
      if (p.content === undefined) return pendingSource();
      // The text itself, with no box around it — the same surface the editor lays its
      // textarea over, so Edit changes what you can do and nothing about what you see.
      // Wrapping is the Wrap toggle's business here; the message stream's own code blocks
      // still scroll sideways rather than wrap, which is a transcript's answer and not a file
      // viewer's.
      return {
        kind: "source",
        code: p.content,
        language: languageForFileName(p.name),
        wrap: wrapLines,
        truncatedNote,
      };
    }
    return {
      kind: "unsupported",
      message: p.kind === "gone" ? S.files.previewGone : S.files.previewUnsupported,
    };
  };

  /**
   * What the path row offers for the file it names, in fixed slots. From the row's end: find
   * (Markdown), reveal (desktop), download, edit, the view switch — the actions every view of the
   * file shares, each in its place in the preview, the source, with the find open and in the
   * editor alike (a slot with nothing to do there stays, disabled). Inboard of the switch, what
   * comes and goes with the view: the draft's state in words and its two answers, wrap, copy, the
   * outline, the page in a new tab.
   */
  const fileRowActions = preview !== null && preview.path === selectedPath && (
    <>
      {editingShown && (editor?.changedOnDisk === true || dirty) && (
        // The draft's state in words, a clear step (gap-3) away from the controls after it.
        <span className="me-2 flex shrink-0 items-center gap-3">
          {editor?.changedOnDisk === true && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <span
                    tabIndex={0}
                    className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground"
                  />
                }
              >
                <TriangleAlertIcon aria-hidden className="size-3.5 text-warning" />
                {S.files.changedOnDisk}
              </TooltipTrigger>
              <TooltipContent className="max-w-xs">{S.files.changedOnDiskHint}</TooltipContent>
            </Tooltip>
          )}
          {dirty && (
            <span className="shrink-0 text-xs text-muted-foreground">{S.files.unsaved}</span>
          )}
        </span>
      )}
      {textActions}
      {/* The Markdown reader's outline, while a rendered file has one folded away. */}
      <ReaderOutline reader={reader} expected={readerExpected && outline} />
      {editingShown && (
        <>
          {/* The draft's two answers in words, at the row's own control height: drop what was
                typed, or keep it. The save shortcut saves and stays; this button leaves. */}
          <Button variant="ghost" size="sm" onClick={leaveEditor} disabled={saving}>
            {S.files.discardChanges}
          </Button>
          <Button size="sm" onClick={() => requestSave(true)} disabled={saving}>
            {saving && <Spinner />}
            {S.files.saveAndClose}
          </Button>
        </>
      )}
      {richToggle}
      {/* Where a narrow bar has no room for them all, these take the next line together. */}
      {preview.kind !== "gone" && (
        <FilesActionGroup className={editingShown && !isShellWindow ? reservedSlot : undefined}>
          {editButton}
          <FilesAction
            label={S.files.download}
            onClick={() => downloadFile(preview.path)}
            // In the editor it would fetch the file on disk, not the draft: a slot like the others
            // there, which a narrow bar gives up to the draft's words.
            className={editingShown ? reservedSlot : undefined}
          >
            <DownloadIcon />
          </FilesAction>
          {isShellWindow && (
            <FilesAction
              label={S.files.revealInFolder}
              onClick={() => void revealInFolder(preview.path)}
            >
              <FolderOpenIcon />
            </FilesAction>
          )}
          {preview.kind === "md" && (
            <ReaderFind
              reader={reader}
              expected={readerExpected}
              className={editingShown ? reservedSlot : undefined}
            />
          )}
        </FilesActionGroup>
      )}
    </>
  );

  /** The preview on screen: the loaded file, once it is the one the tree has selected. */
  const shown = preview !== null && preview.path === selectedPath ? preview : null;
  const editing = shown !== null && editor !== null && editor.path === shown.path ? editor : null;
  const previewView: PreviewView =
    selectedPath === null
      ? {
          kind: "empty",
          title: S.files.selectFile,
          action:
            !treeVisible && !narrow ? (
              <Button variant="outline" size="sm" onClick={() => setTree(true)}>
                {S.files.showTree}
              </Button>
            ) : undefined,
        }
      : shown === null
        ? { kind: "opening" }
        : previewViewOf(shown);
  const selection = menuSelection;

  const previewPane = (
    <ContextMenu
      open={previewMenuOpen}
      onOpenChange={onPreviewMenuOpenChange}
      disabled={shown === null}
    >
      <PreviewPane
        view={previewView}
        reader={reader}
        editor={
          editing !== null && (
            <FileEditor
              path={editing.path}
              value={editing.draft}
              label={S.files.editorLabel(baseName(editing.path))}
              wrap={wrapLines}
              // The editor colours whatever it can hold: tokenizing runs on a worker, so a large
              // file costs latency on the colours rather than a stalled editor, and a ceiling of
              // its own would only refuse to colour a file for no gain. The bound left is the
              // preview cap, which is all a load can put here.
              highlight={editing.draft.length <= TEXT_PREVIEW_LIMIT}
              initialScroll={editorOpening.current}
              hostRef={editorHost}
              onChange={updateDraft}
              onSave={() => requestSave()}
              // The editor.save binding (⌘S / Ctrl+S by default), read from the keymap at the
              // keystroke so a rebinding in the settings takes effect without a remount.
              isSaveKey={(event) => isShortcut(event, keymap(), "editor.save", currentPlatform())}
            />
          )
        }
        bodyRef={(el) => {
          previewBodyRef.current = el;
          // Back from the editor: the source view takes up where the editor was scrolled. Both
          // lay out the same surface, so one offset is one line in either.
          const at = bodyScrollOnReturn.current;
          if (el !== null && at !== null) {
            bodyScrollOnReturn.current = null;
            restoreCodePlace(el, at);
          }
          if (el !== null) keepPlace();
        }}
        // The same menu the file's own tree row offers, plus the selection entry while there is
        // one. A right-click inside the HTML or PDF preview never arrives here — those are
        // iframes, and nothing on this side of them can hear it — and the editor is never
        // wrapped, so the browser's own menu pastes there.
        wrapBody={(body) => (
          <ContextMenuTrigger
            render={<div className="flex min-h-0 min-w-0 flex-1 flex-col select-text" />}
            onPointerDown={() => {
              selectedAtPress.current = selectedInPreview();
            }}
            onKeyDown={() => {
              selectedAtPress.current = undefined;
            }}
          >
            {body}
          </ContextMenuTrigger>
        )}
      />
      {shown !== null && (
        <ContextMenuContent className={cn(ROW_MENU_WIDTH, "max-w-[calc(100vw-2rem)]")}>
          <RowMenuItems
            kind="context"
            items={entryMenu(
              { path: shown.path, kind: "file" },
              selection === null
                ? {}
                : {
                    onCopySelection: () => void copyAndSay(selection.text),
                    ...(onAddReference === undefined
                      ? {}
                      : { onAddSelection: () => addSelectionToChat(shown, selection) }),
                  },
            )}
          />
        </ContextMenuContent>
      )}
    </ContextMenu>
  );

  // The machine's cover while it is out of reach — unless a remote conversation's dock already
  // stands under its own, which says the same.
  const projectId =
    scope.kind === "workspace" ? scope.projectId : (project?.currentProject?.projectId ?? null);
  const machineCover =
    reach.reading !== null && !dockCovered ? (
      <MachineCover projectId={projectId} reading={reach.reading} place="dock" />
    ) : null;

  return (
    <CoveredPane cover={machineCover} className="h-full min-h-0">
      <div
        ref={rootRef}
        className="relative flex h-full min-h-0 flex-col"
        onDragOver={onDragOver}
        onDragLeave={onDragLeave}
        onDrop={onDrop}
      >
        {/* The panel's one header row (files/frame.tsx): the way back or the tree toggle, the
          path of whatever is open, read out and not navigable, and what that file offers. It
          never wraps — the path absorbs all of the pressure while the actions keep their width;
          an open find bar takes the path's place. Every file's actions sit in this row, in one
          order, so nothing moves when the view or the file type changes. The panel's own actions
          (new, refresh, upload) sit in the tree pane's header beside its search box. */}
        {!treeAlone && (
          <FilesToolbar
            compact={inDock}
            layout={layout}
            previewShown={!showTree}
            onBack={backToTree}
            treeVisible={treeVisible}
            onTreeVisibleChange={setTree}
            treeToggleRef={treeToggle}
            labels={{ back: S.files.backToList, tree: S.files.treeLabel }}
            crumbs={crumbSegments}
            crumbTitle={crumbPath}
            find={reader.findShown && <ReaderFindBar reader={reader} className="flex-1" />}
          >
            {fileRowActions}
          </FilesToolbar>
        )}

        {/* Wide, the tree and the preview share a resizable row and the tree folds away at the
          left edge; narrow, one column holds the tree or the preview. */}
        <FilesPanes
          layout={layout}
          treeAlone={showTree}
          treeVisible={treeVisible}
          tree={tree}
          preview={(fileDrawn || selectedPath === null) && previewPane}
          dividerLabel={S.files.treeWidth}
          onTreeWidthCommit={writeTreeWidth}
          onTreeCollapsed={(focused) => {
            setTree(false);
            if (focused) treeToggle.current?.focus();
          }}
        >
          {/* Drop feedback: a dashed frame over the panel and a label naming the directory the
            files will land in. Pure feedback — it keeps the hit test on the rows underneath,
            which is how a folder row can be the target. */}
          <FileUploadOverlay
            open={drag.active}
            variant="frame"
            icon={<PaperclipIcon />}
            title={S.files.dropToUpload(dirLabel(drag.targetDir))}
          />
        </FilesPanes>

        {/* The pickers: the toolbar's (the current directory) and the menu's (the folder it was
          opened on). Neither sits in the tab order: each is opened by a named button or a menu
          row, and an unnamed control must not be a stop of its own. FileUpload's root would also
          claim the drops this panel aims at its folder rows. */}
        <input
          ref={toolbarUploadRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden
          className="hidden"
          onChange={onPick}
        />
        <input
          ref={menuUploadRef}
          type="file"
          multiple
          tabIndex={-1}
          aria-hidden
          className="hidden"
          onChange={onMenuPick}
        />

        {/* Upload-overwrite confirmation: same-name files in the target directory get replaced. */}
        <ConfirmDialog
          open={pendingUpload !== null}
          title={S.files.overwriteTitle}
          description={S.files.overwriteConfirm(pendingUpload?.clashes.length ?? 0)}
          confirmLabel={S.files.upload}
          cancelLabel={S.common.cancel}
          onClose={() => setPendingUpload(null)}
          onConfirm={() => {
            if (pendingUpload) void doUpload(pendingUpload.files, pendingUpload.dir);
            setPendingUpload(null);
          }}
        >
          <ul className="max-h-40 overflow-y-auto rounded-md border px-3 py-1.5">
            {(pendingUpload?.clashes ?? []).map((name) => (
              <li key={name} className="py-0.5 font-mono text-xs break-all">
                {name}
              </li>
            ))}
          </ul>
        </ConfirmDialog>

        {/* Rename or move: one field holding the whole Workspace-relative path, so a rename and a
          move are one action rather than two that differ only in how much of the path changed.
          A folder moves whole, with everything under it. */}
        <FormDialog
          open={renameTarget !== null}
          title={S.files.renameTitle}
          confirmLabel={S.files.renameConfirm}
          cancelLabel={S.common.cancel}
          confirmDisabled={!actionReady(renameTarget) || renameDraft.trim() === ""}
          busy={fileActionBusy}
          onClose={() => setRenameTarget(null)}
          onConfirm={() => void applyRename()}
        >
          <Field>
            <FieldLabel htmlFor={renameFieldId}>{S.files.renameLabel}</FieldLabel>
            <Input
              id={renameFieldId}
              value={renameDraft}
              autoComplete="off"
              spellCheck={false}
              aria-describedby={`${renameFieldId}-hint`}
              // Typing replaces the name and keeps the folder and the extension.
              onFocus={(e) => {
                const { value } = e.currentTarget;
                if (value !== renameTarget?.path) return;
                const from = value.lastIndexOf("/") + 1;
                const stem = renameTarget.kind === "dir" ? value.length : stemEnd(baseName(value));
                e.currentTarget.setSelectionRange(from, Math.min(from + stem, value.length));
              }}
              onChange={(e) => setRenameDraft(e.target.value)}
            />
            <FieldDescription id={`${renameFieldId}-hint`}>{S.files.renameHint}</FieldDescription>
          </Field>
          <FileActionVersionNote target={renameTarget} />
        </FormDialog>
        {/* New text file or folder: a name under the directory it goes in. Enter creates, as the
          button does; a name the server finds taken leaves the dialog open on it. */}
        <FormDialog
          open={createTarget !== null}
          title={createTarget?.kind === "dir" ? S.files.newFolder : S.files.newTextFile}
          confirmLabel={S.files.createConfirm}
          cancelLabel={S.common.cancel}
          confirmDisabled={newEntryName(createName) === ""}
          busy={creating}
          onClose={() => setCreateTarget(null)}
          onConfirm={() => void applyCreate()}
        >
          <Field>
            <FieldLabel htmlFor={createFieldId}>
              {createTarget?.kind === "dir" ? S.files.newFolderName : S.files.newFileName}
            </FieldLabel>
            <Input
              id={createFieldId}
              value={createName}
              autoComplete="off"
              spellCheck={false}
              aria-describedby={`${createFieldId}-hint`}
              // Typing replaces the stem and keeps the extension (`untitled` of `untitled.txt`).
              onFocus={(e) => {
                const input = e.currentTarget;
                if (input.value === DEFAULT_TEXT_FILE_NAME)
                  input.setSelectionRange(0, stemEnd(input.value));
              }}
              onChange={(e) => setCreateName(e.target.value)}
            />
            <FieldDescription id={`${createFieldId}-hint`}>
              {S.files.createHint(dirLabel(createTarget?.dir ?? ""))}
            </FieldDescription>
          </Field>
        </FormDialog>
        <ConfirmDialog
          open={removeTarget !== null}
          title={S.files.deleteTitle}
          description={S.files.deleteBody(removeTarget === null ? "" : baseName(removeTarget.path))}
          confirmLabel={S.common.delete}
          cancelLabel={S.common.cancel}
          confirmDisabled={removeTarget?.version == null}
          busy={fileActionBusy}
          destructive
          onClose={() => setRemoveTarget(null)}
          onConfirm={() => void applyDelete()}
        >
          <FileActionVersionNote target={removeTarget} />
        </ConfirmDialog>
        {/* Write-precondition conflict: the file changed after the editor opened it, so the
          save was refused with nothing written. Cancel keeps the draft and the editor. */}
        <ConfirmDialog
          open={conflict !== null}
          title={S.files.conflictTitle}
          description={S.files.conflictBody(conflict?.name ?? "")}
          confirmLabel={S.files.overwriteAnyway}
          cancelLabel={S.common.cancel}
          onClose={() => setConflict(null)}
          onConfirm={() => void save({ overwrite: true })}
        />

        {/* Unsaved-changes guard: leaving the edited file, closing the panel, cancelling. */}
        <ConfirmDialog
          open={discardPrompt !== null}
          title={S.files.discardTitle}
          description={S.files.discardBody(editor !== null ? baseName(editor.path) : "")}
          confirmLabel={S.files.discard}
          cancelLabel={S.common.cancel}
          destructive
          onClose={() => {
            discardPrompt?.resolve(false);
            setDiscardPrompt(null);
          }}
          onConfirm={() => {
            discardPrompt?.resolve(true);
            setDiscardPrompt(null);
          }}
        />
      </div>
    </CoveredPane>
  );
}
