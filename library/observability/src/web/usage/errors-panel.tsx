/**
 * Server-side error view for the cost center: **a single panel** — a row of small
 * stats up top (total / unexpected / expected / most common error code),
 * with a recent-errors table below (time, source · error code, kind,
 * message). What an error needs to answer is "what exactly went wrong" — a
 * detail table is more direct than a chart here: the count alone in the stats already covers the summary.
 *
 * The server folds a day's repeats of one error into one row: the stats count records, the
 * table and its pager count rows, and a row standing for several records says how many after
 * its message.
 *
 * Status colour carries meaning only: an unexpected error (500s / runtime exceptions) is marked
 * destructive on its count and its badge; an expected one (HttpError, business 4xx) stays neutral.
 * Composition: a kit Card (header with the Clear action), a StatGroup of four Stats, a Table, and
 * the kit Pagination in the card's footer, with the clear confirmed in an AlertDialog.
 */
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { UsageErrorItem, UsageErrors } from "@prismshadow/penguin-server/api";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationNext,
  PaginationPageField,
  PaginationPrevious,
  Spinner,
  Stat,
  StatGroup,
  StatLabel,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  Truncate,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import * as api from "@prismshadow/penguin-web/internal";
import {
  S,
  formatMessageTime,
  toastApiError,
  failureNode,
  useLocale,
} from "@prismshadow/penguin-web/internal";
import { Empty } from "./usage-charts";

/** The two error categories. */
type ErrorKindKey = "unexpected" | "expected";

/** The date/agent filter the panel reads through, and that a clear deletes through. */
export interface ErrorsFilters {
  from?: string;
  to?: string;
  /** The trailing window narrowing those dates (the two "last …" presets); both or neither. */
  fromTs?: string;
  toTs?: string;
  agentId?: string;
}

/** The quick range presets the clear confirmation names by name; a custom range is named by its dates. */
export type ErrorsRangePreset = "1h" | "1d" | "7d" | "30d" | "90d";

/**
 * The one sentence the clear confirmation has to get right: exactly which rows will go.
 *
 * The delete is scoped to the filter on screen, so a dialog naming a wider set (the Project's
 * whole history) or a narrower one (this page of rows) would misdescribe what the button does
 * — which is the entire failure a confirmation exists to prevent. The range is named the way
 * the picker names it — "the last 7 days", not the two dates standing for it, which a reader
 * would have to work back from — and only a custom range, which has no other name, is spelled
 * as its dates. Pure and exported so that is asserted directly: this package's vitest runs in
 * `node`, so an opened dialog is not something a test can inspect.
 */
export function errorsClearScopeText(
  filters: ErrorsFilters,
  preset: ErrorsRangePreset | undefined,
  count: number,
): string {
  const range =
    preset !== undefined
      ? S.usage.errorsClearRangePreset(preset)
      : S.usage.errorsClearRangeCustom(filters.from ?? "", filters.to ?? "");
  return filters.agentId !== undefined && filters.agentId !== ""
    ? S.usage.errorsClearScopeAgent(count, range, filters.agentId)
    : S.usage.errorsClearScope(count, range);
}

/**
 * Whether the filter on screen is one a clear may be offered for.
 *
 * Both bounds have to be real dates. A custom range with an emptied date input sends no bound
 * at all, which the route reads as "unbounded on that side" — so the delete would reach past
 * every row the reader saw while the sentence above still promised that records outside the
 * range are kept. Refusing to offer the action is the honest answer; the picker is one click
 * from a range that has both ends.
 */
export function clearableFilter(filters: ErrorsFilters): boolean {
  return Boolean(filters.from) && Boolean(filters.to);
}

/** Copy: S is a runtime live binding (switching language remounts the whole tree), so it must be read at render time. */
function kindLabel(key: ErrorKindKey): string {
  return key === "unexpected" ? S.usage.errorsUnexpected : S.usage.errorsExpected;
}

function kindOf(kind: string): ErrorKindKey {
  return kind === "unexpected" ? "unexpected" : "expected";
}

/**
 * Source labels are abbreviated so the bracket stays narrow beside a long code:
 * `[env] tool_failed:exec_command`, `[http] password`. Only `environment` needs shortening
 * -- every other source is already short enough to read at a glance.
 */
const SOURCE_ABBREV: Readonly<Record<string, string>> = { environment: "env" };

/** `[env] tool_failed:read_file` -- the bracketed source followed by the raw error code. */
function sourceCode(source: string, code: string): string {
  return `[${SOURCE_ABBREV[source] ?? source}] ${code}`;
}

/**
 * Error panel: stats + a recent-errors table (the server already takes the top N, newest first).
 * The message column shows **one line per row by default** (kept compact — an error storm can
 * fill the table); clicking a message expands it in place to the full text (wrapping, newlines
 * preserved — the upstream detail after the code, e.g. a provider's 402 body, is what matters),
 * and clicking again collapses it. The full text is also in the hover title. Cells align to the
 * top so an expanded multi-line message keeps the row tidy; height is bounded by the page size
 * alone — the table never scrolls vertically (paging is the way past it). Until its
 * four columns have the room they need, the first three fold into a line above the message.
 *
 * The footer under the table carries the pager and, for a Project owner, the clear action.
 * Clearing deletes the records the current filter selects — the set the reader is looking at,
 * not the Project's whole history — and the confirmation says which set that is and how many
 * records it holds, because a deleted error record has no other copy anywhere.
 */
export function ErrorsPanel({
  errors,
  projectId,
  filters,
  preset,
  canClear,
  onCleared,
  modelUnfiltered = false,
}: {
  errors: UsageErrors;
  projectId: string;
  /**
   * The dashboard's own date/agent filter — a page must never widen what the summary counted.
   * Memoize it at the call site: the fetch effect depends on the object's identity.
   */
  filters: ErrorsFilters;
  /** The quick preset `filters` stands for, named as such in the clear confirmation; absent for a custom range. */
  preset?: ErrorsRangePreset;
  /**
   * Whether this viewer may empty the table (Project owner). A member can read the panel but
   * not clear it, and the route enforces that on its own; hiding the button keeps the panel
   * from offering an action that can only end in a 403.
   */
  canClear: boolean;
  /** Reload the dashboard after a clear — the stats above the table are the caller's data. */
  onCleared: () => void;
  /**
   * The dashboard has a model filter set, which the panel cannot follow (an HTTP or process error
   * carries no model): the header says so instead of passing whole-Project counts off as filtered.
   */
  modelUnfiltered?: boolean;
}) {
  const { total, unexpected, topCode, recent, rows } = errors;
  // An error's time in the app's message-time form (en `Dec 15, 10:58 AM`, zh `12月15日 10:58`).
  const { locale } = useLocale();
  const when = (iso: string) => formatMessageTime(Date.parse(iso), locale) || iso;
  // Page size is read off the first page rather than duplicating the server's ERROR_RECENT_N:
  // whenever a second page exists at all, `recent` is exactly that many rows, so the two cannot
  // drift apart into skipping or repeating rows. (Empty means a single empty page anyway.)
  const pageSize = Math.max(1, recent.length);
  // Paging: page 0 is the `recent` the dashboard response already carried, so it costs no
  // request; later pages are fetched on demand.
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<UsageErrorItem[]>(recent);
  // The row count the pager counts pages against: seeded from the dashboard snapshot, then
  // replaced by each page's own count. The snapshot goes stale (rows evicted by the row cap, an
  // Agent deleted between load and click), and pinning to it computes a page count that can
  // strand the caller on a page the data no longer has. Rows, not records: a page holds rows.
  const [pagedRows, setPagedRows] = useState(rows);
  const [pageError, setPageError] = useState<ReactNode>(null);
  const [loading, setLoading] = useState(false);
  // A new dashboard response invalidates the offsets being paged through, so paging goes back to
  // page 0 — whose rows the effect below restores from that same response. Today the panel is
  // remounted on every filter change, which resets this anyway; the reset does not rely on that.
  useEffect(() => setPage(0), [recent]);

  // Every value this effect reads is a dep, the page-0 branch's included: one left out would be
  // served from a stale closure, and the repo has no lint rule that would catch it.
  useEffect(() => {
    // Page 0 is restored, never fetched — the dashboard response already carries it. Restoring
    // is the whole point of the early return: leaving `items` untouched would keep the previous
    // page's rows and its error on screen under a "page 1" label, with no way out short of
    // changing a filter.
    if (page === 0) {
      setItems(recent);
      setPagedRows(rows);
      setPageError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setPageError(null);
    api
      .getUsageErrors(projectId, { offset: page * pageSize, limit: pageSize, ...filters })
      .then((res) => {
        if (cancelled) return;
        setItems(res.items);
        setPagedRows(res.rows);
      })
      .catch((e: unknown) => {
        // Keep the rows already on screen rather than blanking the table under an error.
        if (!cancelled) {
          setPageError(failureNode(e, { what: "a page of the errors table could not be loaded" }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [page, pageSize, projectId, filters, recent, rows]);

  const pageCount = Math.max(1, Math.ceil(pagedRows / pageSize));
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  const runClear = async () => {
    setClearing(true);
    try {
      const res = await api.clearUsageErrors(projectId, filters);
      setConfirmingClear(false);
      toast.success(S.usage.errorsClearDone(res.deleted));
      // The stats above the table are the dashboard's own numbers, so the whole response is
      // refetched rather than patched here; that also restores page 0 from the new snapshot.
      onCleared();
    } catch (e) {
      toastApiError(e);
    } finally {
      setClearing(false);
    }
  };
  // Message rows expanded to their full text (index into the current page); one line each by default.
  const [expanded, setExpanded] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => setExpanded(new Set()), [items]);
  const toggle = (i: number) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else next.add(i);
      return next;
    });

  const stats: { label: string; value: string; tone?: "alert" | "muted" }[] = [
    { label: S.usage.errorsTotal, value: String(total) },
    {
      label: S.usage.errorsUnexpected,
      value: String(unexpected),
      tone: unexpected > 0 ? "alert" : "muted",
    },
    { label: S.usage.errorsExpected, value: String(total - unexpected), tone: "muted" },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle>{S.usage.errors}</CardTitle>
        {modelUnfiltered && <CardDescription>{S.usage.errorsAllModels}</CardDescription>}
        {topCode && (
          <CardDescription>
            {S.usage.errorsTopCode}{" "}
            <span className="font-mono">{sourceCode(topCode.source, topCode.code)}</span> ×
            {topCode.count}
          </CardDescription>
        )}
        {/* Offered while there is something to take: the clear reaches exactly the rows the
            panel lists — for an admin, the unattributed rows an admin's read includes too. */}
        {canClear && total > 0 && clearableFilter(filters) && (
          <CardAction>
            <Button
              variant="outline"
              size="sm"
              disabled={clearing}
              onClick={() => setConfirmingClear(true)}
            >
              {S.usage.errorsClear}
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {/* Three short counters: one row down to a phone's card (5rem each), never two plus one. */}
        <StatGroup
          columns={3}
          className="gap-4"
          style={{ "--stat-min": "5rem" } as CSSProperties}
        >
          {stats.map((stat) => (
            <Stat key={stat.label}>
              <StatLabel>{stat.label}</StatLabel>
              <StatValue
                className={cn(
                  "tabular-nums",
                  stat.tone === "alert" && "text-destructive",
                  stat.tone === "muted" && "text-muted-foreground",
                )}
              >
                {stat.value}
              </StatValue>
            </Stat>
          ))}
        </StatGroup>

        {items.length === 0 ? (
          <Empty text={S.usage.errorsEmpty} />
        ) : (
          // The three leading columns are fixed-width (39rem together) and the message column
          // takes the rest. Until that leaves the message room for a dozen words or so
          // they fold into a line above it, so the message keeps the row's width and nothing
          // scrolls sideways or runs out of its cell.
          <Table className="table-fixed">
            {/* Stacked (a narrow page), a row is its own label: the head is read out but not drawn,
                rather than leave "Message" alone over rows that start with a time. */}
            <TableHeader className="@max-4xl/main:sr-only">
              <TableRow>
                <TableHead className="w-40 @max-4xl/main:hidden">{S.common.time}</TableHead>
                {/* Wide enough for the longest code: a tool failure's code carries the tool's
                    name ([env] tool_failed:exec_command), and cutting it hides which tool. */}
                <TableHead className="w-72 @max-4xl/main:hidden">{S.usage.errorsColCode}</TableHead>
                <TableHead className="w-28 @max-4xl/main:hidden">{S.usage.errorsColKind}</TableHead>
                <TableHead>{S.usage.errorsColMessage}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.map((e, i) => {
                const key = kindOf(e.kind);
                const time = when(e.ts);
                const open = expanded.has(i);
                const timeCell =
                  e.count > 1 ? (
                    <Tooltip>
                      <TooltipTrigger render={<span tabIndex={0} />}>
                        {time}
                        <span className="sr-only">
                          {` (${S.usage.errorsFirstAt(when(e.firstTs))})`}
                        </span>
                      </TooltipTrigger>
                      <TooltipContent>
                        {S.usage.errorsFirstAt(when(e.firstTs))}
                      </TooltipContent>
                    </Tooltip>
                  ) : (
                    time
                  );
                const kindBadge = (
                  <Badge variant={key === "unexpected" ? "destructive" : "outline"}>
                    {kindLabel(key)}
                  </Badge>
                );
                return (
                  <TableRow key={`${e.ts}-${i}`} className="align-top">
                    {/* The latest of the row's records; when it stands for several, the first
                        one's time is a hover away (and read out after the time). */}
                    <TableCell className="tabular-nums text-muted-foreground @max-4xl/main:hidden">
                      {timeCell}
                    </TableCell>
                    <TableCell className="whitespace-normal font-mono text-muted-foreground @max-4xl/main:hidden">
                      <span className="block wrap-break-word">{sourceCode(e.source, e.code)}</span>
                    </TableCell>
                    <TableCell className="@max-4xl/main:hidden">{kindBadge}</TableCell>
                    <TableCell className="whitespace-normal">
                      {/* A narrow page: the folded columns above the message, one template for
                          every row — the time on its own line, then the code (wrapping inside its
                          own box) with its kind beside it. */}
                      <div className="mb-1 flex flex-col gap-1 text-muted-foreground @4xl/main:hidden">
                        <span className="tabular-nums">{timeCell}</span>
                        <span className="flex items-start gap-2">
                          <span className="min-w-0 font-mono wrap-break-word">
                            {sourceCode(e.source, e.code)}
                          </span>
                          <span className="shrink-0">{kindBadge}</span>
                        </span>
                      </div>
                      {/* One line by default; pressing it shows the whole message, again hides
                          it. How many records the row stands for follows the cut text. */}
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-expanded={open}
                        onClick={() => toggle(i)}
                        className="-mx-2 h-auto w-[calc(100%+var(--spacing)*4)] justify-start gap-1.5 px-2 py-1 text-start font-normal whitespace-normal text-muted-foreground"
                      >
                        {open ? (
                          <span className="min-w-0 whitespace-pre-wrap wrap-break-word">
                            {e.message}
                          </span>
                        ) : (
                          <Truncate className="min-w-0">{e.message}</Truncate>
                        )}
                        {e.count > 1 && <span className="shrink-0 tabular-nums">×{e.count}</span>}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {/* The pager: shown once there is a second page, and whenever paged away from the first
          (so a later page that came back short still offers the way back). */}
      {(pageError !== null || pageCount > 1 || page > 0) && (
        <CardFooter className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
            {pageError ?? S.usage.errorsPageOf(page + 1, pageCount, pagedRows)}
          </span>
          {(pageCount > 1 || page > 0) && (
            <Pagination aria-label={S.usage.errors} className="mx-0 w-auto">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    // kit-native: the kit's own pager demo renders a step that is not a link as a button
                    render={<button type="button" />}
                    text={S.usage.errorsNewer}
                    disabled={loading || page <= 0}
                    onClick={() => setPage(page - 1)}
                  />
                </PaginationItem>
                <PaginationItem>
                  <PaginationPageField
                    page={page + 1}
                    pageCount={pageCount}
                    disabled={loading}
                    onPageChange={(next) => setPage(next - 1)}
                  />
                </PaginationItem>
                <PaginationItem>
                  <PaginationNext
                    // kit-native: the kit's own pager demo renders a step that is not a link as a button
                    render={<button type="button" />}
                    text={S.usage.errorsOlder}
                    disabled={loading || page >= pageCount - 1}
                    onClick={() => setPage(page + 1)}
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          )}
        </CardFooter>
      )}

      {/* The confirm names the filtered set the delete will actually take, and says plainly
          that nothing brings it back: the rows are the only record these errors ever had. */}
      <AlertDialog
        open={confirmingClear}
        onOpenChange={(open) => {
          if (!open && !clearing) setConfirmingClear(false);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{S.usage.errorsClearTitle}</AlertDialogTitle>
            <AlertDialogDescription className="wrap-break-word">
              {errorsClearScopeText(filters, preset, total)} {S.usage.errorsClearIrreversible}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={clearing}>{S.common.cancel}</AlertDialogCancel>
            <Button variant="destructive" disabled={clearing} onClick={() => void runClear()}>
              {clearing && <Spinner />}
              {S.usage.errorsClear}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
