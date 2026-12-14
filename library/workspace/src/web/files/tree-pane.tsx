/**
 * The Files panel's tree column, in the kit's file-browser block shape: a search row on top (the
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
import type { ReactNode } from "react";
import { SearchInput, Skeleton } from "@prismshadow/penguin-kit";


export interface TreePaneSearch {
  value: string;
  onChange: (value: string) => void;
  /** The box's placeholder, which is also its accessible name. */
  placeholder: string;
}

export interface TreePaneProps {
  search: TreePaneSearch;
  /** The path when the tree is the only pane. */
  path?: ReactNode;
  /** The header's actions, after the search box. */
  actions?: ReactNode;
  /** The listing failed: said in place of the tree. */
  error?: ReactNode;
  /** The first listing is on its way. */
  loading?: boolean;
  /** Waiting for an answer that decides what the tree shows: said in place of it. */
  pending?: string | null;
  /** Small print under the tree. */
  note?: string | null;
  /**
   * Wraps the scroller that holds the tree: the caller's context-menu trigger, which then hears a
   * gesture on the rows and on the blank space under them, and nothing on the search row.
   */
  wrapBody?: (body: ReactNode) => ReactNode;
  /** The tree. */
  children?: ReactNode;
}

/** Rows of a listing still on its way. */
export function TreeSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="flex flex-col gap-2 px-3 py-3" aria-hidden>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-4" style={{ width: `${55 + ((i * 17) % 40)}%` }} />
      ))}
    </div>
  );
}

export function TreePane({
  search,
  path,
  actions,
  error = null,
  loading = false,
  pending = null,
  note = null,
  wrapBody,
  children,
}: TreePaneProps) {
  const body =
    error !== null ? (
      <p className="px-3 py-3 text-sm text-destructive">{error}</p>
    ) : loading ? (
      <TreeSkeleton />
    ) : pending !== null ? (
      <p className="px-3 py-3 text-sm text-muted-foreground">{pending}</p>
    ) : (
      children
    );

  return (
    <div className="@container/file-tree flex h-full min-h-0 flex-1 flex-col">
      {path && <div className="flex h-10 shrink-0 items-center border-b px-3">{path}</div>}
      {/* The box keeps room for its placeholder; in a narrow pane the actions wrap under it,
          together (one of them alone on a row read as stray). */}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 border-b p-2">
        <SearchInput
          className="h-8 min-w-0 flex-1 basis-32"
          value={search.value}
          onValueChange={search.onChange}
          placeholder={search.placeholder}
          aria-label={search.placeholder}
        />
        <div className="flex shrink-0 items-center gap-1">{actions}</div>
      </div>
      {(wrapBody ?? ((node: ReactNode) => node))(
        <div data-tree-scroll className="min-h-0 flex-1 overflow-y-auto p-1">
          {body}
        </div>,
      )}
      {error === null && !loading && pending === null && note !== null && (
        <p className="shrink-0 border-t px-3 py-2 text-xs text-muted-foreground">{note}</p>
      )}
    </div>
  );
}
