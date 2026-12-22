/**
 * In-memory Files panel view-state store for lossless session unmount.
 *
 * When PageArea evicts an inactive session's `<Activity>` subtree, the Files dock panel unmounts
 * with it. While unsaved editor drafts already survive in `unsavedDrafts`, this module keeps the
 * rest of the panel's view state (expanded directories, current directory, selected file,
 * rendered/source toggle, the tree's scroll offset and the place in the open file) scoped to the
 * workspace and file scope so reopening the session restores the panel where the user left it.
 * The panel also mounts anew when the window gets narrow enough for one dock instead of two, and
 * the new one reads this before the old one is gone: what it should find is written as it happens.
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
  if (!map) return null;
  const snap = map.get(scopeKey) ?? null;
  if (snap) {
    map.delete(scopeKey);
    map.set(scopeKey, snap);
  }
  return snap;
}

export function writeFilesViewSnapshot(
  workspaceKey: string | null,
  scopeKey: string,
  patch: Partial<FilesViewSnapshot>,
): void {
  if (!workspaceKey || !scopeKey) return;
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
  const map = workspaces.get(workspaceKey);
  if (!map) return;
  map.delete(scopeKey);
}

export function resetAllFilesViewSnapshots(): void {
  workspaces.clear();
}
