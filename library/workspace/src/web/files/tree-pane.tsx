/**
 * The Files panel's tree column, in the kit's file-browser block shape: one search row on top (the
 * box, then the panel's own actions — they belong to the panel rather than to any one file), and
 * the tree under it in its own scroller.
 *
 * The body is the first of: the listing's failure, a skeleton while the first listing is on its
 * way, a waiting line (a search whose answer has not arrived — an empty tree there would read as
 * "nothing matches", the one answer that must not be guessed), and otherwise the tree itself with
 * an optional footnote under it (a search that was cut short).
 *
 * The caller hangs the tree's context menu round the scroller (`wrapBody`) and resolves the row
 * under the pointer itself; the scroller carries `data-tree-scroll`, which is how a gesture on its
 * blank space is told from one on a row. The search row stays outside it, so the browser's own
 * menu pastes into the box.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DockSubBar, SearchInput, Skeleton, cn } from "@prismshadow/penguin-kit";
import { SearchIcon } from "lucide-react";
import { FILES_GUTTER, FilesAction } from "./frame";
import { useSwapFade } from "../motion";

export interface TreePaneSearch {
  value: string;
  onChange: (value: string) => void;
  /** The box's placeholder: one word, since the box may be a few characters wide. */
  placeholder: string;
  /** Its accessible name: what is searched. */
  label: string;
}

export interface TreePaneProps {
  search: TreePaneSearch;
  /** The path when the tree is the only pane. */
  path?: ReactNode;
  /** In a dock: the path strip is the kit's compact sub-bar. */
  compact?: boolean;
  /** The header's actions, after the search box. */
  actions?: ReactNode;
  /**
   * The same actions folded into one menu: drawn in their place while the tree column is too
   * narrow for the box at its readable width (9rem) beside all of them.
   */
  compactActions?: ReactNode;
  /** The listing failed: said in place of the tree. */
  error?: ReactNode;
  /** The first listing is on its way. */
  loading?: boolean;
  /** Waiting for an answer that decides what the tree shows: said in place of it. */
  pending?: string | null;
  /** Small print under the tree. */
  note?: string | null;
  /** The tree has no rows, so a note stands in their place (no match, an empty folder). */
  empty?: boolean;
  /**
   * Wraps the scroller that holds the tree: the caller's context-menu trigger, which then hears a
   * gesture on the rows and on the blank space under them, and nothing on the search row.
   */
  wrapBody?: (body: ReactNode) => ReactNode;
  /** The tree. */
  children?: ReactNode;
}

/*
 * Under 11.25rem of tree column (12.5rem in a phone's window, where a field's text is larger) the
 * search box cannot hold its placeholder beside the one menu: a button stands for it there.
 */
// ui-allow hand-width: measured, where the placeholder no longer fits
const NO_ROOM = "@max-[11.25rem]/file-tree:hidden max-md:@max-[12.5rem]/file-tree:hidden";
const BUTTON_ROOM =
  // ui-allow hand-width: the same widths as NO_ROOM
  "@max-[11.25rem]/file-tree:inline-flex max-md:@max-[12.5rem]/file-tree:inline-flex";

/** Rows of a listing still on its way. */
export function TreeSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className={cn("flex flex-col gap-2 py-3", FILES_GUTTER)} aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-4" style={{ width: `${55 + ((i * 17) % 40)}%` }} />
      ))}
    </div>
  );
}

export function TreePane({
  search,
  path,
  compact = false,
  actions,
  compactActions,
  error = null,
  loading = false,
  pending = null,
  note = null,
  empty = false,
  wrapBody,
  children,
}: TreePaneProps) {
  // Where the box has no room (NO_ROOM) it waits as a search button, and opened (or holding a
  // query) it takes the whole row.
  const [searchOpen, setSearchOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const searching = searchOpen || search.value !== "";
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);
  const tight = compactActions !== undefined;
  // The placeholder rows, a failure or a note and the tree take turns in one box: each fades in.
  const bodyBox = useRef<HTMLDivElement>(null);
  useSwapFade(
    bodyBox,
    error !== null
      ? "error"
      : loading
        ? "loading"
        : pending !== null
          ? "pending"
          : empty
            ? "none"
            : "tree",
  );

  const body =
    error !== null ? (
      <p className={cn("py-3 text-sm text-destructive", FILES_GUTTER)}>{error}</p>
    ) : loading ? (
      <TreeSkeleton />
    ) : pending !== null ? (
      <p className={cn("py-3 text-sm text-muted-foreground", FILES_GUTTER)}>{pending}</p>
    ) : (
      children
    );

  return (
    <div className="@container/file-tree flex h-full min-h-0 flex-1 flex-col">
      {/* A panel with room for a row or two, as over a phone's keyboard, keeps it for the files. */}
      {path && (
        <DockSubBar
          {...(compact ? { size: "sm" as const } : {})}
          className={cn("[@container_(max-height:9rem)]:hidden", FILES_GUTTER)}
        >
          {path}
        </DockSubBar>
      )}
      {/* One row at any width: the box gives way, the actions keep theirs. Under 16rem of tree
          column the box would fall below its readable 9rem beside every action, so the actions
          fold into their one menu (when the caller gives one); under 11.25rem the box itself
          waits as a button and, opened, has the row to itself. */}
      <div
        className={cn(
          "flex shrink-0 items-center gap-1 border-b py-2 [@container_(max-height:9rem)]:py-1",
          FILES_GUTTER,
        )}
      >
        <SearchInput
          ref={searchRef}
          size="sm"
          className={cn("min-w-0 flex-1", tight && !searching && NO_ROOM)}
          value={search.value}
          onValueChange={search.onChange}
          onBlur={() => setSearchOpen(false)}
          placeholder={search.placeholder}
          aria-label={search.label}
        />
        {tight && !searching && (
          <FilesAction
            label={search.label}
            onClick={() => setSearchOpen(true)}
            className={cn("hidden", BUTTON_ROOM)}
          >
            <SearchIcon />
          </FilesAction>
        )}
        {tight && !searching && <span aria-hidden className={cn("hidden flex-1", BUTTON_ROOM)} />}
        <div
          className={cn(
            "flex shrink-0 items-center gap-1",
            compactActions !== undefined && "@max-3xs/file-tree:hidden",
          )}
        >
          {actions}
        </div>
        {compactActions !== undefined && (
          <div
            className={cn(
              "hidden shrink-0 items-center @max-3xs/file-tree:flex",
              searching && NO_ROOM,
            )}
          >
            {compactActions}
          </div>
        )}
      </div>
      {(wrapBody ?? ((node: ReactNode) => node))(
        <div ref={bodyBox} data-tree-scroll className="min-h-0 flex-1 overflow-y-auto p-1">
          {body}
        </div>,
      )}
      {error === null && !loading && pending === null && note !== null && (
        <p className={cn("shrink-0 border-t py-2 text-xs text-muted-foreground", FILES_GUTTER)}>
          {note}
        </p>
      )}
    </div>
  );
}
