/**
 * The file tree, on the kit's `Tree`: one item per entry on screen, a folder icon on directories
 * and the file's kind icon on files. Clicking a directory opens or closes it, clicking a file
 * hands it to the caller; the kit's keyboard walk (arrows, Home and End, `*`, type-ahead, Enter
 * and Space) does the same from the keyboard.
 *
 * The caller brings the rows (lib/workspace-tree.ts states their shape) and nothing else about
 * how they were produced: the Files panel lists one directory per level as it is opened, a search
 * lists the hits under the folders that hold them. The rows are one flat, depth-first list; this
 * nests them back into the kit's items and groups, and reports the kit's open and close back as
 * `onToggleDir` (every directory the kit opened or closed) and a chosen file as `onOpenFile`.
 *
 * Each item's row carries `data-tree-path` / `data-tree-kind`, which is how a caller that handles
 * a pointer event over the whole tree (the panel's drag-and-drop, its context menu) resolves the
 * row under the pointer.
 */
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import {
  FileIcon,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemLabel,
  cn,
} from "@prismshadow/penguin-kit";
import { usePresence } from "../motion";

/** One row of the flat, depth-first list the tree draws (lib/workspace-tree.ts builds them). */
export interface FileTreeRow {
  path: string;
  name: string;
  kind: "dir" | "file";
  /** Nesting depth; a root-level entry is 0. */
  depth: number;
  /** Directory rows: whether it is open. */
  expanded: boolean;
  /** Directory rows: whether its children are on hand (a lazily listed directory is not, while it loads). */
  loaded: boolean;
  /** Directory rows: loaded and holding nothing. */
  empty: boolean;
}

export interface FileTreeProps<Row extends FileTreeRow> {
  rows: readonly Row[];
  /**
   * The rows to draw for now, as a range of `rows`: the first draw of a long list that must not
   * hold up a page. The others keep their room. Open folders and the selected row are drawn all the
   * same: a group that came later would grow in, and the tree has its one tab stop from the start.
   */
  only?: { from: number; to: number } | null;
  /** The tree's accessible name. */
  label: string;
  /** The row drawn as selected. */
  selectedPath: string | null;
  /** Directories whose listing is in flight: the row shows a spinner and reports `aria-busy`. */
  loadingDirs?: ReadonlySet<string>;
  /** The folder a hovering drag would drop into, ringed while it is; null while nothing is dragged. */
  dropTargetDir?: string | null;
  /**
   * A row to bring into view; a new object scrolls again even for the same path. `focus`: the row
   * of an entry that was renamed or moved, which takes the focus over from the one that has gone.
   */
  scrollTo?: { path: string; focus?: string } | null;
  /** The row a context menu is open on, marked while it is. */
  markedPath?: string | null;
  /** A row's tooltip, when it says more than the row shows (a size, an exact time). */
  rowTitle?: (row: Row) => string;
  /** Trailing content on a row, after its name — the Workspace's file sizes. */
  rowTrailing?: (row: Row) => ReactNode;
  /** What an open directory holding nothing says in place of its children. */
  emptyLabel?: string;
  className?: string;
  /** If set, marks the tree as a find-in-page region (lib/find-dom.ts) under this kind. */
  findRegion?: string;
  /** Shown in place of the rows when there are none: the caller's empty or no-match state. */
  children?: ReactNode;
  onToggleDir: (dir: string) => void;
  onOpenFile: (path: string) => void;
}

/** A folder's listing on its way: the spinner fades in and, once the rows are there, out. */
function LoadingMark({ loading }: { loading: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  if (!usePresence(ref, loading)) return null;
  return <Spinner ref={ref} className="size-3.5 shrink-0 text-muted-foreground" />;
}

/** Where the row at `i` stops owning what follows it: the first later row at its depth or shallower. */
function subtreeEnd(rows: readonly FileTreeRow[], i: number): number {
  const depth = rows[i]!.depth;
  let end = i + 1;
  while (end < rows.length && rows[end]!.depth > depth) end += 1;
  return end;
}

/**
 * The room of `count` rows of the kit's tree (`h-7`). A row's height is cut to the browser's 1/64 px
 * one by one; so is this one's, or the rows after it would move as those are drawn.
 */
const roomOf = (count: number) => `calc(${count} * round(down, var(--spacing) * 7, ${1 / 64}px))`;

export function FileTree<Row extends FileTreeRow>({
  rows,
  only = null,
  label,
  selectedPath,
  loadingDirs,
  dropTargetDir = null,
  scrollTo = null,
  markedPath = null,
  rowTitle,
  rowTrailing,
  emptyLabel,
  className,
  findRegion,
  children,
  onToggleDir,
  onOpenFile,
}: FileTreeProps<Row>) {
  const treeRef = useRef<HTMLUListElement | null>(null);
  const expanded = useMemo(
    () => rows.filter((r) => r.kind === "dir" && r.expanded).map((r) => r.path),
    [rows],
  );
  const byPath = useMemo(() => new Map(rows.map((r) => [r.path, r])), [rows]);
  // The listing with the moved entry can be drawn after the wish to go there.
  const goTo = scrollTo?.focus === undefined || byPath.has(scrollTo.focus) ? scrollTo : null;
  const gone = useRef<typeof scrollTo>(null);
  // Each open folder's children as last drawn, for its group to show while it folds closed.
  const lastChildren = useRef(new Map<string, ReactNode>());

  useEffect(() => {
    if (goTo === null || gone.current === goTo) return;
    const run = () => {
      gone.current = goTo;
      const tree = treeRef.current;
      if (goTo.path === "") {
        tree?.closest<HTMLElement>("[data-tree-scroll]")?.scrollTo({ top: 0 });
        return;
      }
      const rowOf = (path: string) =>
        tree?.querySelector<HTMLElement>(`[data-tree-path="${CSS.escape(path)}"]`);
      rowOf(goTo.path)?.scrollIntoView({ block: "nearest" });
      if (goTo.focus === undefined) return;
      const moved = rowOf(goTo.focus)?.closest<HTMLElement>('[role="treeitem"]');
      // Until now on the tree, or on the page. A field the reader has gone to since keeps it.
      if (moved && document.activeElement?.contains(moved)) moved.focus({ preventScroll: true });
    };
    if (typeof requestAnimationFrame !== "function") {
      run();
      return;
    }
    const frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [goTo]);

  if (rows.length === 0) return <>{children}</>;

  const renderRow = (row: Row): ReactNode => {
    const loading = row.kind === "dir" && loadingDirs?.has(row.path) === true;
    const dropHere = row.kind === "dir" && row.path === dropTargetDir;
    const tip = rowTitle?.(row) ?? row.path;
    return (
      <TreeItemLabel
        data-tree-path={row.path}
        data-tree-kind={row.kind}
        dropTarget={dropHere}
        aria-busy={loading || undefined}
        marked={row.path === markedPath}
        className={cn(loading && "opacity-60")}
      >
        <FileIcon
          name={row.name}
          type={row.kind === "dir" ? "folder" : "file"}
          open={row.kind === "dir" && row.expanded}
          className="text-muted-foreground"
        />
        <Tooltip>
          <TooltipTrigger render={<span className="min-w-0 flex-1 truncate" />}>
            {row.name}
          </TooltipTrigger>
          <TooltipContent side="right" className="font-mono break-all">
            {tip}
          </TooltipContent>
        </Tooltip>
        <LoadingMark loading={loading} />
        {rowTrailing?.(row)}
      </TreeItemLabel>
    );
  };

  const groupChildren = (row: Row, i: number, stop: number): ReactNode => {
    if (!(row.expanded && row.loaded)) return lastChildren.current.get(row.path) ?? null;
    const children = row.empty ? (
      emptyLabel === undefined ? null : (
        <li
          role="none"
          // Under the child rows' names: their indent, chevron column and gap.
          style={{ paddingInlineStart: `calc(${row.depth + 1}rem + 1.625rem)` }}
          className="py-1 text-xs text-muted-foreground"
        >
          {emptyLabel}
        </li>
      )
    ) : (
      renderRange(i + 1, stop)
    );
    lastChildren.current.set(row.path, children);
    return children;
  };

  const waits = (i: number): boolean => {
    if (only === null || (i >= only.from && i < only.to)) return false;
    const row = rows[i]!;
    return !row.expanded && row.path !== selectedPath;
  };

  const renderRange = (start: number, end: number): ReactNode[] => {
    const out: ReactNode[] = [];
    let i = start;
    while (i < end) {
      const from = i;
      while (i < end && waits(i)) i += 1;
      if (i > from) {
        const room = { height: roomOf(i - from) };
        out.push(<li key={`room of ${rows[from]!.path}`} role="none" style={room} />);
        continue;
      }
      const row = rows[i]!;
      const stop = row.kind === "dir" ? subtreeEnd(rows, i) : i + 1;
      out.push(
        <TreeItem key={row.path} value={row.path} branch={row.kind === "dir" ? true : undefined}>
          {renderRow(row)}
          {row.kind === "dir" && (
            // Open once the listing is on hand. A closing folder's rows are gone from `rows`, so
            // the group keeps drawing the children it last had while it folds away.
            <TreeGroup aria-label={row.name} open={row.expanded && row.loaded}>
              {groupChildren(row, i, stop)}
            </TreeGroup>
          )}
        </TreeItem>,
      );
      i = stop;
    }
    return out;
  };

  return (
    <Tree
      ref={treeRef}
      aria-label={label}
      {...(findRegion === undefined ? {} : { "data-find-region": findRegion })}
      value={selectedPath}
      expanded={expanded}
      onExpandedChange={(next) => {
        const now = new Set(next);
        const was = new Set(expanded);
        for (const path of next) if (!was.has(path)) onToggleDir(path);
        for (const path of expanded) if (!now.has(path)) onToggleDir(path);
      }}
      onValueChange={(path) => {
        if (byPath.get(path)?.kind === "file") onOpenFile(path);
      }}
      className={cn("py-1", className)}
    >
      {renderRange(0, rows.length)}
    </Tree>
  );
}
