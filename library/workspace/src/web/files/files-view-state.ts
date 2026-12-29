/**
 * Where each Files panel was: its open folders, its file and the places in both, by file scope. A
 * panel is unmounted with its conversation, or moved to the other dock, and finds them again; they
 * are in localStorage too, for after a reload. Another account starts without them.
 */
import type { ReadingPlace } from "@prismshadow/penguin-web/internal";

const MAX_STORED_FILE_SCOPES = 40;

export interface FilesViewSnapshot {
  expanded: string[];
  currentDir: string;
  selectedPath: string | null;
  richView: "rendered" | "source";
  /** Where the selected file is being read, in the view it is shown in; null at its start. */
  previewPlace: ReadingPlace | null;
  treeScrollTop: number;
}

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

/** Storage is written a moment after a change: a scroll changes the state with every event. */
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

export function readFilesViewSnapshot(
  workspaceKey: string | null,
  scopeKey: string,
): FilesViewSnapshot | null {
  if (!workspaceKey || !scopeKey) return null;
  return storedViews(workspaceKey).get(scopeKey) ?? null;
}

export function writeFilesViewSnapshot(
  workspaceKey: string | null,
  scopeKey: string,
  patch: Partial<FilesViewSnapshot>,
): void {
  if (!workspaceKey || !scopeKey) return;
  const prev = readFilesViewSnapshot(workspaceKey, scopeKey);
  const next: FilesViewSnapshot = {
    expanded: [],
    currentDir: "",
    selectedPath: null,
    richView: "rendered",
    previewPlace: null,
    treeScrollTop: 0,
    ...prev,
    ...patch,
  };
  // A place belongs to one file in one of its views.
  if (
    !patch.previewPlace &&
    prev !== null &&
    (next.selectedPath !== prev.selectedPath || next.richView !== prev.richView)
  )
    next.previewPlace = null;
  store(workspaceKey, scopeKey, next);
}

export function deleteFilesViewSnapshot(workspaceKey: string | null, scopeKey: string): void {
  if (workspaceKey && scopeKey) store(workspaceKey, scopeKey, null);
}

export function resetAllFilesViewSnapshots(): void {
  stored = null;
  if (writing !== null) clearTimeout(writing);
  writing = null;
  localStorage.removeItem(STORAGE_KEY);
}
