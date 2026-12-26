/**
 * The Files panel's directory tree: the kit-drawn `FileTree` (files/file-tree.tsx) over the rows
 * lib/workspace-tree.ts flattens out of the lazily fetched listings. What this file adds is what
 * only the Workspace has — the size and modified time in a row's tooltip and after its name, the
 * directory uploads land in standing in for a selection while no file is open, and the three
 * things an empty row list can mean.
 */
import { S, formatBytes, formatDateTime } from "@prismshadow/penguin-web/internal";
import type { TreeRow } from "@prismshadow/penguin-web/internal";

/** A size as people write it, a space before the unit ("47.1 KB", "612 B"), in the UI face with tabular figures. */
function spacedBytes(n: number): string {
  return formatBytes(n).replace(/^([\d.,]+)\s*([A-Za-z]+)$/, "$1 $2");
}

import { FileTree } from "./files/file-tree";

export function WorkspaceTreeView({
  rows,
  only = null,
  selectedPath,
  currentDir,
  loadingDirs,
  dropTargetDir,
  scrollTo,
  markedPath = null,
  rootEmpty,
  filtering,
  onToggleDir,
  onOpenFile,
}: {
  rows: readonly TreeRow[];
  /** The rows to draw for now (file-tree.tsx); all of them without it. */
  only?: { from: number; to: number } | null;
  /** The file open in the preview (highlighted). */
  selectedPath: string | null;
  /** The directory uploads land in; highlighted while no file is selected. */
  currentDir: string;
  loadingDirs: ReadonlySet<string>;
  /** The folder a hovering file drag would drop into, or null while nothing is dragged. */
  dropTargetDir: string | null;
  /** A row to bring into view; a new object scrolls again even for the same path. */
  scrollTo: { path: string } | null;
  /** The row a context menu is open on. */
  markedPath?: string | null;
  /** The root listing arrived and holds nothing. */
  rootEmpty: boolean;
  /** The search box holds a query, so no rows means "nothing loaded matches" rather than "empty". */
  filtering: boolean;
  onToggleDir: (dir: string) => void;
  onOpenFile: (path: string) => void;
}) {
  return (
    <FileTree
      rows={rows}
      only={only}
      label={S.files.treeLabel}
      // With nothing open in the preview the highlight falls to the directory an upload would
      // land in, so the panel always shows where it is pointed.
      selectedPath={selectedPath ?? (currentDir === "" ? null : currentDir)}
      loadingDirs={loadingDirs}
      dropTargetDir={dropTargetDir}
      scrollTo={scrollTo}
      markedPath={markedPath}
      rowTitle={(row) =>
        row.kind === "file"
          ? `${row.path} · ${spacedBytes(row.sizeBytes)} · ${formatDateTime(row.mtime)}`
          : row.path
      }
      rowTrailing={(row) =>
        row.kind === "file" && (
          <span className="hidden shrink-0 text-xs text-muted-foreground tabular-nums @3xs/file-tree:inline">
            {spacedBytes(row.sizeBytes)}
          </span>
        )
      }
      emptyLabel={S.files.empty}
      // Find-in-page region (components/find/find-bar.tsx): the Workspace tree is searchable by
      // file name. The lib/workspace search box on this same panel matches *contents* server
      // side and is a different thing — this one is look-at-what-is-on-screen.
      findRegion="files"
      onToggleDir={onToggleDir}
      onOpenFile={onOpenFile}
    >
      {filtering ? (
        <p className="px-3 py-2 text-sm text-muted-foreground">{S.files.searchNoMatch}</p>
      ) : rootEmpty ? (
        <p className="px-3 py-2 text-sm text-muted-foreground">{S.files.empty}</p>
      ) : null}
    </FileTree>
  );
}
