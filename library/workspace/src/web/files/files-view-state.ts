/**
 * Files panel view-state store for lossless session unmount, and for a reload.
 *
 * When PageArea evicts an inactive session's `<Activity>` subtree, the Files dock panel unmounts
 * with it. While unsaved editor drafts already survive in `unsavedDrafts`, this module keeps the
 * rest of the panel's view state (expanded directories, current directory, selected file,
 * rendered/source toggle, the tree's scroll offset and the place in the open file) scoped to the
 * workspace and file scope so reopening the session restores the panel where the user left it.
 * The panel also mounts anew when the window gets narrow enough for one dock instead of two, and
 * the new one reads this before the old one is gone: what it should find is written as it happens.
 * The last state of each file scope also goes to localStorage, and is read back where the window
 * has none of its own yet: after a reload the panel shows the file it showed. Another account
 * signing in starts without them.
 *
 * Active only when mounted inside a dock under `PageWorkspace` (`inDock && workspace !== null`),
 * so standalone renders and unit tests never share state across mounts.
 */

import type { ReadingPlace } from "@prismshadow/penguin-ui";

const MAX_STORED_FILE_SCOPES = 40;
const MAX_STORED_WORKSPACES = 2;

export interface FilesViewSnapshot {
  expanded: string[];
  currentDir: string;
  selectedPath: string | null;
  richView: "rendered" | "source";
  /** Where the selected file is being read, in the view it is shown in; null at its start. */
  previewPlace: ReadingPlace | null;
  treeScrollTop: number;
}

const workspaces = new Map<string, Map<string, FilesViewSnapshot>>();

const STORAGE_KEY = "penguin.files.view";

function sanitizePlace(raw: unknown): ReadingPlace | null {
  const { top, left, line, inset, block, above } = (raw ?? {}) as Partial<ReadingPlace>;
  if (![top, left, line, inset].every(Number.isFinite)) return null;
  const place = { top, left, line, inset } as ReadingPlace;
  if (Array.isArray(block) && block.every(Number.isInteger)) place.block = block;
  if (typeof above === "number") place.above = above;
  return place;
}

/** A stored view, field by field; null for anything else. */
function sanitize(raw: unknown): FilesViewSnapshot | null {
  const view = (raw ?? {}) as Partial<Record<keyof FilesViewSnapshot, unknown>>;
  const { expanded, currentDir, selectedPath, richView, previewPlace, treeScrollTop } = view;
  if (!Array.isArray(expanded) || typeof currentDir !== "string") return null;
  return {
    expanded: expanded.filter((dir): dir is string => typeof dir === "string"),
    currentDir,
    selectedPath: typeof selectedPath === "string" ? selectedPath : null,
    richView: richView === "source" ? "source" : "rendered",
    previewPlace: sanitizePlace(previewPlace),
    treeScrollTop: Number(treeScrollTop) || 0,
  };
}

let stored: Map<string, FilesViewSnapshot> | null = null;
let storedFor = "";
/** The stored views, least recently used first; emptied when the account in the window changes. */
function storedViews(workspaceKey: string): Map<string, FilesViewSnapshot> {
  const account = workspaceKey.split(":")[0]!;
  if (stored === null) {
    stored = new Map();
    try {
      const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
      for (const [scopeKey, value] of Array.isArray(raw) ? raw : []) {
        const view = sanitize(value);
        if (typeof scopeKey === "string" && view) stored.set(scopeKey, view);
      }
    } catch {
      // Unreadable: the panels start fresh.
    }
  } else if (storedFor !== account) stored.clear();
  storedFor = account;
  return stored;
}

/**
 * Storage is written a moment after a change, not on each: a scroll changes the state with every
 * event. A window that goes writes what is left.
 */
let writing: ReturnType<typeof setTimeout> | null = null;
function flush(): void {
  if (writing === null || stored === null) return;
  clearTimeout(writing);
  writing = null;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...stored]));
  } catch {
    // No room or no storage: the views last as long as the window.
  }
}
if (typeof window !== "undefined") window.addEventListener("pagehide", flush);

function store(workspaceKey: string, scopeKey: string, view: FilesViewSnapshot | null): void {
  const views = storedViews(workspaceKey);
  if (!views.delete(scopeKey) && view === null) return;
  if (view) views.set(scopeKey, view);
  for (const oldest of views.keys()) {
    if (views.size <= MAX_STORED_FILE_SCOPES) break;
    views.delete(oldest);
  }
  writing ??= setTimeout(flush, 250);
}

function getWorkspaceMap(
  workspaceKey: string,
  create: boolean,
): Map<string, FilesViewSnapshot> | null {
  const hit = workspaces.get(workspaceKey);
  if (hit) {
    workspaces.delete(workspaceKey);
    workspaces.set(workspaceKey, hit);
    return hit;
  }
  if (!create) return null;
  const created = new Map<string, FilesViewSnapshot>();
  workspaces.set(workspaceKey, created);
  while (workspaces.size > MAX_STORED_WORKSPACES) {
    const oldest = workspaces.keys().next().value;
    if (oldest === undefined) break;
    workspaces.delete(oldest);
  }
  return created;
}

export function readFilesViewSnapshot(
  workspaceKey: string | null,
  scopeKey: string,
): FilesViewSnapshot | null {
  if (!workspaceKey || !scopeKey) return null;
  const map = getWorkspaceMap(workspaceKey, false);
  const snap = map?.get(scopeKey) ?? null;
  if (!map || !snap) return storedViews(workspaceKey).get(scopeKey) ?? null;
  map.delete(scopeKey);
  map.set(scopeKey, snap);
  return snap;
}

export function writeFilesViewSnapshot(
  workspaceKey: string | null,
  scopeKey: string,
  patch: Partial<FilesViewSnapshot>,
): void {
  if (!workspaceKey || !scopeKey) return;
  const prev = readFilesViewSnapshot(workspaceKey, scopeKey);
  const map = getWorkspaceMap(workspaceKey, true)!;
  const prev = map.get(scopeKey);
  // A place belongs to one file in one of its views.
  const sameText =
    (patch.selectedPath === undefined || patch.selectedPath === prev?.selectedPath) &&
    (patch.richView === undefined || patch.richView === prev?.richView);
  const next: FilesViewSnapshot = {
    expanded: patch.expanded ?? prev?.expanded ?? [],
    currentDir: patch.currentDir ?? prev?.currentDir ?? "",
    selectedPath: patch.selectedPath !== undefined ? patch.selectedPath : (prev?.selectedPath ?? null),
    richView: patch.richView ?? prev?.richView ?? "rendered",
    previewPlace: patch.previewPlace ?? (sameText ? (prev?.previewPlace ?? null) : null),
    treeScrollTop: patch.treeScrollTop ?? prev?.treeScrollTop ?? 0,
  };
  map.delete(scopeKey);
  map.set(scopeKey, next);
  store(workspaceKey, scopeKey, next);
  while (map.size > MAX_STORED_FILE_SCOPES) {
    const oldest = map.keys().next().value;
    if (oldest === undefined) break;
    map.delete(oldest);
  }
}

export function deleteFilesViewSnapshot(
  workspaceKey: string | null,
  scopeKey: string,
): void {
  if (!workspaceKey || !scopeKey) return;
  workspaces.get(workspaceKey)?.delete(scopeKey);
  store(workspaceKey, scopeKey, null);
}

export function resetAllFilesViewSnapshots(): void {
  workspaces.clear();
  stored = null;
  if (writing !== null) clearTimeout(writing);
  writing = null;
  localStorage.removeItem(STORAGE_KEY);
}
