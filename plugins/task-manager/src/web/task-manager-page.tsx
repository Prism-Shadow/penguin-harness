/**
 * The Task Manager page: what runs right now, read from `/api/me/tasks` and kept live from the
 * user event stream (`/api/events`).
 *
 * Supports two views, defaulting to `flat`:
 * - `flat`: running/compacting sessions first, followed by the most recent idle sessions (5 by
 *   default, loaded on demand from `/api/me/tasks?idleLimit=…`).
 * - `tree`: grouped as `machine > user` → `app / direct sessions` → `session` → `process`.
 *
 * Clicking column headers (`Status`, `Tokens`, `CPU`, `Memory`) sorts sessions; clicking a session
 * row navigates to `/chat/<sessionId>`; right-clicking (or Shift+F10 / the ContextMenu key / a
 * long press) opens the session context menu; clicking the process toggle expands or folds its
 * active tool calls and background commands. Drawn with the kit (`@prismshadow/penguin-kit`).
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Badge,
  Button,
  Card,
  Collapsible,
  CollapsibleContent,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Segmented,
  SegmentedItem,
  Skeleton,
  StatusIcon,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import {
  AppWindowIcon,
  ArchiveIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  CircleHelpIcon,
  CircleStopIcon,
  CopyIcon,
  ExternalLinkIcon,
  HashIcon,
  MessagesSquareIcon,
  RefreshCwIcon,
  ServerIcon,
  TerminalIcon,
  Trash2Icon,
  UserIcon,
  ZapIcon,
  type LucideIcon,
} from "lucide-react";
import {
  apiErrorText,
  formatBytes,
  navigate,
  subscribeUserEvents,
  toastApiError,
} from "@prismshadow/penguin-web-plugin";
import type {
  TaskAppInfo,
  TaskProcessInfo,
  TaskProcessSignal,
  TaskSessionInfo,
  TaskTokens,
  TaskTreeResponse,
  TaskUserInfo,
} from "../types";
import { getTaskTree, killTaskSession, signalTaskProcess } from "./api";
import { S } from "./strings";
import { formatCost, formatCpu, formatMemory, formatTokens, touchesTaskTree } from "./task-format";

const DEFAULT_IDLE_LIMIT = 5;
const IDLE_LIMIT_STEP = 10;

type ViewMode = "flat" | "tree";
export type SortKey = "status" | "tokens" | "cpu" | "memory";
export type SortDir = "desc" | "asc";

export interface SortState {
  key: SortKey;
  dir: SortDir;
}

/**
 * Shared row flex layout for the monitor table:
 * left side holds the hierarchy node (`min-w-48 flex-1`), right side holds the four fixed-width
 * metric columns (`[status, token, cpu, memory]`, `ml-auto shrink-0`) so every row aligns
 * vertically on both desktop and mobile viewports.
 */
const TREE_ROW_CLASS =
  "flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-xs";

/** A row that answers the pointer: the hover fill steps one, nothing moves. */
const ROW_HOVER = "transition-colors hover:bg-muted/60";

const METRIC_ROW_CLASS = "ml-auto flex shrink-0 items-center gap-1.5 tabular-nums sm:gap-2";
const COL_STATUS = "w-16 sm:w-20";
const COL_TOKENS = "w-14 sm:w-20";
const COL_CPU = "w-11 sm:w-14";
const COL_MEMORY = "w-14 sm:w-16";

/** What the page holds while it reads, and what it shows when the first read fails. */
interface Loaded {
  /** The last answer; null until the first one lands. */
  tree: TaskTreeResponse | null;
  error: string | null;
}

/** Sums the Token totals of a slice of Sessions (used for a user's direct-sessions group). */
function sumSessionTokens(sessions: readonly TaskSessionInfo[]): TaskTokens {
  return {
    cacheRead: sessions.reduce((n, s) => n + s.tokens.cacheRead, 0),
    cacheWrite: sessions.reduce((n, s) => n + s.tokens.cacheWrite, 0),
    output: sessions.reduce((n, s) => n + s.tokens.output, 0),
    total: sessions.reduce((n, s) => n + s.tokens.total, 0),
    requests: sessions.reduce((n, s) => n + s.tokens.requests, 0),
    cost: sessions.every((s) => s.tokens.cost !== null)
      ? sessions.reduce((n, s) => n + (s.tokens.cost ?? 0), 0)
      : null,
  };
}

/** Sums measured CPU and memory across a slice of Sessions when at least one has a reading. */
function sumSessionResources(sessions: readonly TaskSessionInfo[]): {
  cpu: number | null;
  memory: number | null;
} {
  const hasCpu = sessions.some((s) => s.cpu !== null);
  const hasMemory = sessions.some((s) => s.memory !== null);
  return {
    cpu: hasCpu ? sessions.reduce((n, s) => n + (s.cpu ?? 0), 0) : null,
    memory: hasMemory ? sessions.reduce((n, s) => n + (s.memory ?? 0), 0) : null,
  };
}

/** Short tail of a session id (`session-2026-11-25-16-15-22-9efce196` → `9efce196`). */
function shortSessionId(sessionId: string): string {
  const dash = sessionId.lastIndexOf("-");
  return dash >= 0 && dash < sessionId.length - 1 ? sessionId.slice(dash + 1) : sessionId;
}

/** Default monitor order: running/compacting first, then most recently active. */
export function compareSessions(a: TaskSessionInfo, b: TaskSessionInfo): number {
  const rank = (s: TaskSessionInfo): number =>
    s.status === "running" ? 0 : s.status === "compacting" ? 1 : 2;
  return (
    rank(a) - rank(b) ||
    b.lastActiveAt.localeCompare(a.lastActiveAt) ||
    a.sessionId.localeCompare(b.sessionId)
  );
}

/** Compares two sessions according to the active column sort, falling back to `compareSessions`. */
export function compareSessionsBySort(
  a: TaskSessionInfo,
  b: TaskSessionInfo,
  sort: SortState,
): number {
  const rank = (s: TaskSessionInfo): number =>
    s.status === "running" ? 0 : s.status === "compacting" ? 1 : 2;
  if (sort.key === "status") {
    const diff = sort.dir === "desc" ? rank(a) - rank(b) : rank(b) - rank(a);
    if (diff !== 0) return diff;
    return sort.dir === "desc"
      ? b.lastActiveAt.localeCompare(a.lastActiveAt) || a.sessionId.localeCompare(b.sessionId)
      : a.lastActiveAt.localeCompare(b.lastActiveAt) || a.sessionId.localeCompare(b.sessionId);
  }
  if (sort.key === "tokens") {
    const diff =
      sort.dir === "desc" ? b.tokens.total - a.tokens.total : a.tokens.total - b.tokens.total;
    return diff !== 0 ? diff : compareSessions(a, b);
  }
  if (sort.key === "cpu") {
    if (a.cpu === null && b.cpu === null) return compareSessions(a, b);
    if (a.cpu === null) return 1;
    if (b.cpu === null) return -1;
    const diff = sort.dir === "desc" ? b.cpu - a.cpu : a.cpu - b.cpu;
    return diff !== 0 ? diff : compareSessions(a, b);
  }
  if (a.memory === null && b.memory === null) return compareSessions(a, b);
  if (a.memory === null) return 1;
  if (b.memory === null) return -1;
  const diff = sort.dir === "desc" ? b.memory - a.memory : a.memory - b.memory;
  return diff !== 0 ? diff : compareSessions(a, b);
}

/**
 * The page's state: read on mount (with `idleLimit = 5` by default) and whenever the user event
 * stream announces a Session or Workbench change. Expanding idle sessions raises `idleLimit` and
 * fetches the next slice from the server on demand.
 */
function useTaskTree(): Loaded & {
  idleLimit: number;
  loadingMore: boolean;
  retry: () => void;
  expandIdle: () => void;
  collapseIdle: () => void;
} {
  const [state, setState] = useState<Loaded>({ tree: null, error: null });
  const [idleLimit, setIdleLimit] = useState(DEFAULT_IDLE_LIMIT);
  const [loadingMore, setLoadingMore] = useState(false);
  const idleLimitRef = useRef(idleLimit);
  idleLimitRef.current = idleLimit;
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const dirty = useRef(false);

  const read = useCallback(() => {
    if (!mounted.current) return;
    if (inFlight.current) {
      dirty.current = true;
      return;
    }
    inFlight.current = true;
    setState((prev) => (prev.error === null ? prev : { ...prev, error: null }));
    getTaskTree(idleLimitRef.current)
      .then((tree) => {
        if (mounted.current) setState({ tree, error: null });
      })
      .catch((err: unknown) => {
        if (!mounted.current) return;
        const text = apiErrorText(err);
        setState((prev) => {
          if (prev.tree === null) return { tree: null, error: text };
          toastApiError(err, { text: S.tasks.loadFailed(text) });
          return prev;
        });
      })
      .finally(() => {
        inFlight.current = false;
        if (mounted.current && dirty.current) {
          dirty.current = false;
          read();
        } else if (mounted.current) {
          setLoadingMore(false);
        }
      });
  }, []);

  const expandIdle = useCallback(() => {
    const next = idleLimitRef.current + IDLE_LIMIT_STEP;
    idleLimitRef.current = next;
    setIdleLimit(next);
    setLoadingMore(true);
    read();
  }, [read]);

  const collapseIdle = useCallback(() => {
    idleLimitRef.current = DEFAULT_IDLE_LIMIT;
    setIdleLimit(DEFAULT_IDLE_LIMIT);
    setLoadingMore(true);
    read();
  }, [read]);

  useEffect(() => {
    mounted.current = true;
    read();
    const isPageVisible = () =>
      typeof document === "undefined" || document.visibilityState !== "hidden";
    const unsubscribe = subscribeUserEvents((ev) => {
      if (isPageVisible() && touchesTaskTree(ev)) read();
    });
    const onVisibilityChange = () => {
      if (isPageVisible()) read();
    };
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    return () => {
      mounted.current = false;
      dirty.current = false;
      unsubscribe();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  }, [read]);

  const hasActiveSession =
    state.tree?.users.some(
      (u) =>
        u.apps.some((a) => a.sessions.some((s) => s.status !== "idle")) ||
        u.sessions.some((s) => s.status !== "idle"),
    ) ?? false;

  useEffect(() => {
    if (!hasActiveSession) return;
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") {
        read();
      }
    }, 2500);
    return () => clearInterval(timer);
  }, [hasActiveSession, read]);

  return { ...state, idleLimit, loadingMore, retry: read, expandIdle, collapseIdle };
}

/** Copies `text` and confirms it with `done`. */
function copyText(text: string, done: string) {
  if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
    void navigator.clipboard.writeText(text);
  }
  toast.success(done);
}

/**
 * A long press on touch opens the context menu, and the finger's lift still clicks the row under
 * it: the click that follows a menu opening by moments is the long press's, not a tap.
 */
function useLongPressGuard() {
  const openedAt = useRef(0);
  return {
    onOpenChange: (open: boolean) => {
      if (open) openedAt.current = Date.now();
    },
    consumed: () => Date.now() - openedAt.current < 700,
  };
}

/** The page's scroller and its column. */
function PageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-4">{children}</div>
    </div>
  );
}

/** The title row: the page's name, the "?" that says what it lists, and the view switcher. */
function TasksHeader({
  viewMode,
  onViewMode,
}: {
  viewMode: ViewMode;
  onViewMode: (mode: ViewMode) => void;
}) {
  const words = S.tasks;
  return (
    <PageHeader>
      <PageHeaderContent>
        <PageHeaderTitle className="flex items-center gap-1.5">
          {words.title}
          {/* p4: InfoPopover */}
          <Popover>
            <PopoverTrigger
              openOnHover
              delay={150}
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={words.moreInfo}
                  className="rounded-full text-muted-foreground hover:text-foreground"
                />
              }
            >
              <CircleHelpIcon />
            </PopoverTrigger>
            <PopoverContent className="max-w-80 text-sm">{words.info}</PopoverContent>
          </Popover>
        </PageHeaderTitle>
      </PageHeaderContent>
      <PageHeaderActions>
        <Segmented
          value={viewMode}
          onValueChange={(v) => onViewMode(v as ViewMode)}
          aria-label={words.viewLabel}
        >
          <SegmentedItem value="flat">{words.viewFlat}</SegmentedItem>
          <SegmentedItem value="tree">{words.viewTree}</SegmentedItem>
        </Segmented>
      </PageHeaderActions>
    </PageHeader>
  );
}

/** One figure of the machine strip: its name, the value, and an aside in parentheses. */
function MachineFigure({ label, value, aside }: { label: string; value: string; aside?: string }) {
  return (
    <div className="flex items-baseline gap-1">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-sm font-medium tabular-nums text-foreground">{value}</span>
      {aside !== undefined && <span className="text-muted-foreground">({aside})</span>}
    </div>
  );
}

export function TaskManagerPage() {
  const { tree, error, idleLimit, loadingMore, retry, expandIdle, collapseIdle } = useTaskTree();
  const [viewMode, setViewMode] = useState<ViewMode>("flat");
  const [sort, setSort] = useState<SortState>({ key: "status", dir: "desc" });
  const words = S.tasks;

  const handleSort = useCallback((key: SortKey) => {
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" },
    );
  }, []);

  const header = <TasksHeader viewMode={viewMode} onViewMode={setViewMode} />;

  if (tree === null) {
    return (
      <PageFrame>
        {header}
        {error !== null ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{words.loadFailed(error)}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={retry}>
                {words.retry}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <div className="space-y-2" aria-busy>
            <span className="sr-only">{words.loading}</span>
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-32 w-full" />
          </div>
        )}
      </PageFrame>
    );
  }

  const allShownSessions = tree.users
    .flatMap((u) => [...u.apps.flatMap((a) => a.sessions), ...u.sessions])
    .sort((a, b) => compareSessionsBySort(a, b, sort));
  const runningCount = allShownSessions.filter((s) => s.status !== "idle").length;
  const shownIdleCount = allShownSessions.filter((s) => s.status === "idle").length;
  const idleTotal = tree.idleTotal ?? shownIdleCount;
  const totalSessionCount = runningCount + idleTotal;
  const remainingIdleCount = Math.max(0, idleTotal - shownIdleCount);
  const canCollapseIdle = idleLimit > DEFAULT_IDLE_LIMIT && shownIdleCount > DEFAULT_IDLE_LIMIT;

  const appCount = tree.users.reduce((n, u) => n + u.apps.length, 0);
  const processCount = allShownSessions.reduce((n, s) => n + s.processes.length, 0);

  return (
    <PageFrame>
      {header}
      <Card size="sm" className="px-3 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <ServerIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="text-muted-foreground">{words.machine}</span>
            <span className="font-mono text-sm font-medium text-foreground">{tree.machine}</span>
            <span className="text-muted-foreground">
              {words.machineSummary(tree.users.length, appCount)}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-1">
            <MachineFigure
              label={words.totalTokens}
              value={formatTokens(tree.tokens.total)}
              aside={words.requestCount(tree.tokens.requests)}
            />
            <MachineFigure
              label={words.totalCost}
              value={formatCost(tree.tokens.cost, words.unmeasured)}
            />
            <MachineFigure
              label={words.sessionCount}
              value={String(totalSessionCount)}
              aside={words.processCount(processCount)}
            />
          </div>
        </div>
      </Card>
      {allShownSessions.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{words.empty}</EmptyTitle>
            <EmptyDescription>{words.emptyHint}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : viewMode === "flat" ? (
        <FlatSessionTable
          sessions={allShownSessions}
          runningCount={runningCount}
          shownIdleCount={shownIdleCount}
          idleTotal={idleTotal}
          sort={sort}
          onSort={handleSort}
          remainingIdleCount={remainingIdleCount}
          canCollapseIdle={canCollapseIdle}
          loadingMore={loadingMore}
          onExpandIdle={expandIdle}
          onCollapseIdle={collapseIdle}
          onRefresh={retry}
        />
      ) : (
        <div className="space-y-4">
          {tree.users.map((user, index) => (
            <UserSection
              key={user.userId}
              machine={tree.machine}
              user={user}
              sort={sort}
              onSort={handleSort}
              remainingIdleCount={index === tree.users.length - 1 ? remainingIdleCount : 0}
              canCollapseIdle={index === tree.users.length - 1 ? canCollapseIdle : false}
              loadingMore={loadingMore}
              onExpandIdle={expandIdle}
              onCollapseIdle={collapseIdle}
              onRefresh={retry}
            />
          ))}
        </div>
      )}
    </PageFrame>
  );
}

/**
 * Clickable metric column headers (`Status`, `Tokens`, `CPU`, `Memory`) shared by the flat and
 * tree tables. Each button keeps the exact column width class so header and body cells stay
 * right-aligned across desktop and mobile viewports.
 */
function MetricSortHeaders({ sort, onSort }: { sort: SortState; onSort: (key: SortKey) => void }) {
  const words = S.tasks;
  const cols: readonly { key: SortKey; label: string; width: string }[] = [
    { key: "status", label: words.colStatus, width: COL_STATUS },
    { key: "tokens", label: words.colTokens, width: COL_TOKENS },
    { key: "cpu", label: words.colCpu, width: COL_CPU },
    { key: "memory", label: words.colMemory, width: COL_MEMORY },
  ];
  return (
    <div className={METRIC_ROW_CLASS}>
      {cols.map((col) => {
        const active = sort.key === col.key;
        const ariaSort = active ? (sort.dir === "desc" ? "descending" : "ascending") : "none";
        const Arrow = sort.dir === "desc" ? ArrowDownIcon : ArrowUpIcon;
        return (
          <button
            key={col.key}
            type="button"
            data-testid={`sort-${col.key}`}
            aria-sort={ariaSort}
            onClick={() => onSort(col.key)}
            className={cn(
              col.width,
              "inline-flex select-none items-center justify-end gap-1 rounded-sm text-end transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active ? "font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            <span className="truncate">{col.label}</span>
            {active && <Arrow aria-hidden className="size-3 shrink-0" />}
          </button>
        );
      })}
    </div>
  );
}

/** The chevron of a fold: points right when shut, down when open. */
function FoldChevron({ open, className }: { open: boolean; className?: string }) {
  return (
    <ChevronRightIcon
      aria-hidden
      className={cn("size-3.5 shrink-0", open && "rotate-90", className)}
    />
  );
}

/**
 * Trailing clickable row inside the session list for expanding or collapsing additional idle
 * sessions.
 */
function IdleMoreRow({
  remainingIdleCount,
  canCollapseIdle,
  loadingMore,
  onExpandIdle,
  onCollapseIdle,
  flat,
}: {
  remainingIdleCount: number;
  canCollapseIdle: boolean;
  loadingMore: boolean;
  onExpandIdle: () => void;
  onCollapseIdle: () => void;
  flat?: boolean;
}) {
  const words = S.tasks;
  if (remainingIdleCount <= 0 && !canCollapseIdle) return null;
  const indentClass = flat ? "pl-3" : "pl-6";

  if (remainingIdleCount > 0) {
    return (
      <div className={cn("flex items-center justify-between", ROW_HOVER)}>
        <button
          type="button"
          data-testid="expand-idle-sessions"
          disabled={loadingMore}
          onClick={onExpandIdle}
          className={cn(
            "flex min-w-0 flex-1 items-center gap-2 py-2 pr-3 text-start text-xs font-medium text-muted-foreground transition-colors hover:text-foreground disabled:opacity-50",
            indentClass,
          )}
        >
          <span aria-hidden className="flex size-6 shrink-0 items-center justify-center">
            <FoldChevron open />
          </span>
          <span className="truncate">{words.showMoreIdle(remainingIdleCount)}</span>
        </button>
        {canCollapseIdle && (
          <Button
            variant="ghost"
            size="xs"
            data-testid="collapse-idle-sessions"
            disabled={loadingMore}
            onClick={onCollapseIdle}
            className="mr-2 text-muted-foreground"
          >
            {words.showLessIdle}
          </Button>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      data-testid="collapse-idle-sessions"
      disabled={loadingMore}
      onClick={onCollapseIdle}
      className={cn(
        "flex w-full items-center gap-2 py-2 pr-3 text-start text-xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50",
        ROW_HOVER,
        indentClass,
      )}
    >
      <span aria-hidden className="flex size-6 shrink-0 items-center justify-center">
        <FoldChevron open className="rotate-[270deg]" />
      </span>
      <span className="truncate">{words.showLessIdle}</span>
    </button>
  );
}

/** A table's head row: what it lists on the left, the sort headers on the right. */
function TableHeadRow({
  children,
  sort,
  onSort,
}: {
  children: ReactNode;
  sort: SortState;
  onSort: (key: SortKey) => void;
}) {
  return (
    <div data-slot="head" className={cn(TREE_ROW_CLASS, "border-b bg-muted/50")}>
      <div className="flex min-w-48 flex-1 flex-wrap items-center gap-2">{children}</div>
      <MetricSortHeaders sort={sort} onSort={onSort} />
    </div>
  );
}

/**
 * Default flat view: one monitor table with running/compacting sessions at the top, followed by
 * the loaded slice of most recent idle sessions and an inline clickable trailing row for loading
 * more idle sessions.
 */
function FlatSessionTable({
  sessions,
  runningCount,
  shownIdleCount,
  idleTotal,
  sort,
  onSort,
  remainingIdleCount,
  canCollapseIdle,
  loadingMore,
  onExpandIdle,
  onCollapseIdle,
  onRefresh,
}: {
  sessions: readonly TaskSessionInfo[];
  runningCount: number;
  shownIdleCount: number;
  idleTotal: number;
  sort: SortState;
  onSort: (key: SortKey) => void;
  remainingIdleCount: number;
  canCollapseIdle: boolean;
  loadingMore: boolean;
  onExpandIdle: () => void;
  onCollapseIdle: () => void;
  onRefresh: () => void;
}) {
  const words = S.tasks;
  return (
    <section>
      <Card className="gap-0 overflow-hidden py-0">
        <TableHeadRow sort={sort} onSort={onSort}>
          <MessagesSquareIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="font-medium text-foreground">{words.sessionCount}</span>
          <span className="tabular-nums text-muted-foreground">
            ({words.sessionBreakdown(runningCount, shownIdleCount, idleTotal)})
          </span>
        </TableHeadRow>
        <div className="divide-y">
          {sessions.map((session) => (
            <SessionRow key={session.sessionId} session={session} flat onRefresh={onRefresh} />
          ))}
          <IdleMoreRow
            remainingIdleCount={remainingIdleCount}
            canCollapseIdle={canCollapseIdle}
            loadingMore={loadingMore}
            onExpandIdle={onExpandIdle}
            onCollapseIdle={onCollapseIdle}
            flat
          />
        </div>
      </Card>
    </section>
  );
}

/**
 * One `machine > user` tree table: its header row aligns the four `[status, token, cpu, memory]`
 * columns above the user's apps and direct sessions.
 */
function UserSection({
  machine,
  user,
  sort,
  onSort,
  remainingIdleCount,
  canCollapseIdle,
  loadingMore,
  onExpandIdle,
  onCollapseIdle,
  onRefresh,
}: {
  machine: string;
  user: TaskUserInfo;
  sort: SortState;
  onSort: (key: SortKey) => void;
  remainingIdleCount: number;
  canCollapseIdle: boolean;
  loadingMore: boolean;
  onExpandIdle: () => void;
  onCollapseIdle: () => void;
  onRefresh: () => void;
}) {
  const words = S.tasks;
  const sessionCount =
    user.apps.reduce((n, app) => n + app.sessions.length, 0) + user.sessions.length;
  return (
    <section>
      <Card className="gap-0 overflow-hidden py-0">
        <TableHeadRow sort={sort} onSort={onSort}>
          <UserIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="font-mono text-muted-foreground">{machine}</span>
          <span aria-hidden className="text-muted-foreground">
            &gt;
          </span>
          <span className="font-mono font-medium text-foreground">{user.userId}</span>
          <span className="tabular-nums text-muted-foreground">
            ({words.userSessions(sessionCount)})
          </span>
        </TableHeadRow>
        <div className="divide-y">
          {user.apps.map((app) => (
            <AppGroup
              key={`${app.projectId}/${app.agentId}/${app.pageId}`}
              app={app}
              sort={sort}
              onRefresh={onRefresh}
            />
          ))}
          {user.sessions.length > 0 && (
            <DirectSessionsGroup sessions={user.sessions} sort={sort} onRefresh={onRefresh} />
          )}
          <IdleMoreRow
            remainingIdleCount={remainingIdleCount}
            canCollapseIdle={canCollapseIdle}
            loadingMore={loadingMore}
            onExpandIdle={onExpandIdle}
            onCollapseIdle={onCollapseIdle}
          />
        </div>
      </Card>
    </section>
  );
}

/** Level 2 (`app`): one workbench page and the Sessions it opened. */
function AppGroup({
  app,
  sort,
  onRefresh,
}: {
  app: TaskAppInfo;
  sort: SortState;
  onRefresh: () => void;
}) {
  const words = S.tasks;
  const resources = sumSessionResources(app.sessions);
  const sortedSessions = [...app.sessions].sort((a, b) => compareSessionsBySort(a, b, sort));
  return (
    <SessionGroup
      icon={AppWindowIcon}
      title={app.workbenchName}
      meta={words.appMeta(app.projectName ?? app.projectId, app.agentName)}
      tokens={app.tokens}
      cpu={resources.cpu}
      memory={resources.memory}
      sessions={sortedSessions}
      onRefresh={onRefresh}
    />
  );
}

/** Level 2 (`app` sibling): Sessions under a user that no workbench page opened. */
function DirectSessionsGroup({
  sessions,
  sort,
  onRefresh,
}: {
  sessions: readonly TaskSessionInfo[];
  sort: SortState;
  onRefresh: () => void;
}) {
  const words = S.tasks;
  const tokens = sumSessionTokens(sessions);
  const resources = sumSessionResources(sessions);
  const sortedSessions = [...sessions].sort((a, b) => compareSessionsBySort(a, b, sort));
  return (
    <SessionGroup
      icon={MessagesSquareIcon}
      title={words.directSessions}
      tokens={tokens}
      cpu={resources.cpu}
      memory={resources.memory}
      sessions={sortedSessions}
      onRefresh={onRefresh}
    />
  );
}

/** Shared collapsible level-2 group row + folded session list. */
function SessionGroup({
  icon: Icon,
  title,
  meta,
  tokens,
  cpu,
  memory,
  sessions,
  onRefresh,
}: {
  icon: LucideIcon;
  title: string;
  meta?: string;
  tokens: TaskTokens;
  cpu: number | null;
  memory: number | null;
  sessions: readonly TaskSessionInfo[];
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(true);
  const words = S.tasks;
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(TREE_ROW_CLASS, ROW_HOVER, "w-full text-start")}
      >
        <div className="flex min-w-48 flex-1 items-center gap-2 pl-3">
          <FoldChevron open={open} className="text-muted-foreground" />
          <Icon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate font-medium text-foreground">{title}</span>
          {meta !== undefined && (
            <span className="min-w-0 truncate text-muted-foreground">{meta}</span>
          )}
        </div>
        <div className={METRIC_ROW_CLASS}>
          <span className={cn(COL_STATUS, "text-end text-muted-foreground")}>
            {words.userSessions(sessions.length)}
          </span>
          <span className={cn(COL_TOKENS, "text-end text-muted-foreground")}>
            {formatTokens(tokens.total)}
          </span>
          <span className={cn(COL_CPU, "text-end text-muted-foreground")}>
            {formatCpu(cpu, words.unmeasured)}
          </span>
          <span className={cn(COL_MEMORY, "text-end text-muted-foreground")}>
            {formatMemory(memory, formatBytes, words.unmeasured)}
          </span>
        </div>
      </button>
      <CollapsibleContent className="divide-y border-t">
        {sessions.map((session) => (
          <SessionRow key={session.sessionId} session={session} onRefresh={onRefresh} />
        ))}
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * A status as the row's mark and its word in the status column. Running is quiet (an outline
 * badge beside the spinner); what waits takes the warning tint; what is done or idle recedes.
 */
function statusOf(
  status: TaskSessionInfo["status"] | TaskProcessInfo["status"],
  words: typeof S.tasks,
): {
  text: string;
  icon: "running" | "pending" | "idle";
  badge: "outline" | "warning" | "ghost";
} {
  if (status === "running") return { text: words.running, icon: "running", badge: "outline" };
  if (status === "compacting") return { text: words.compacting, icon: "pending", badge: "warning" };
  if (status === "pending") return { text: words.pending, icon: "pending", badge: "warning" };
  return {
    text: status === "exited" ? words.exited : words.idle,
    icon: "idle",
    badge: "ghost",
  };
}

/** The four metric cells of a row. */
function MetricCells({
  status,
  tokens,
  cpu,
  memory,
  strongTokens = false,
}: {
  status: ReturnType<typeof statusOf>;
  tokens: string;
  cpu: number | null;
  memory: number | null;
  strongTokens?: boolean;
}) {
  const words = S.tasks;
  return (
    <div className={METRIC_ROW_CLASS}>
      <span className={cn("flex justify-end", COL_STATUS)}>
        <Badge variant={status.badge}>{status.text}</Badge>
      </span>
      <span
        className={cn(
          COL_TOKENS,
          "text-end",
          strongTokens ? "font-medium text-foreground" : "text-muted-foreground",
        )}
      >
        {tokens}
      </span>
      <span className={cn(COL_CPU, "text-end text-muted-foreground")}>
        {formatCpu(cpu, words.unmeasured)}
      </span>
      <span className={cn(COL_MEMORY, "text-end text-muted-foreground")}>
        {formatMemory(memory, formatBytes, words.unmeasured)}
      </span>
    </div>
  );
}

/**
 * One session row (`hash title ... Agent (source ...)` on the left, `[status token cpu memory]` on
 * the right):
 * - Single-clicking the row navigates to `/chat/<sessionId>`.
 * - Right-clicking, Shift+F10, the ContextMenu key or a touch long press opens the session menu.
 * - When the session has active processes, the leading chevron button toggles the process fold.
 */
function SessionRow({
  session,
  flat,
  onRefresh,
}: {
  session: TaskSessionInfo;
  flat?: boolean;
  onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const longPress = useLongPressGuard();
  const words = S.tasks;
  const hasProcesses = session.processes.length > 0;
  const sessionTitle = session.title ?? words.untitledSession;
  const sessionPath = `/chat/${encodeURIComponent(session.sessionId)}`;
  const status = statusOf(session.status, words);

  const toggleProcesses = () => {
    setOpen((prev) => {
      const next = !prev;
      if (next) onRefresh();
      return next;
    });
  };

  const openSession = () => {
    navigate(sessionPath);
  };

  const handleKillSession = () => {
    killTaskSession(session.sessionId)
      .then(() => {
        toast.success(words.killedSession);
        onRefresh();
      })
      .catch((err: unknown) => {
        toastApiError(err, { text: words.killSessionFailed(apiErrorText(err)) });
      });
  };

  return (
    <div>
      <ContextMenu onOpenChange={longPress.onOpenChange}>
        <ContextMenuTrigger
          aria-label={sessionTitle}
          className={cn("flex items-center text-xs", ROW_HOVER, flat ? "pl-3" : "pl-6")}
        >
          {hasProcesses ? (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    data-testid="toggle-session-processes"
                    aria-expanded={open}
                    aria-label={words.toggleProcesses}
                    onClick={toggleProcesses}
                    className="mr-1 text-muted-foreground"
                  />
                }
              >
                <FoldChevron open={open} />
              </TooltipTrigger>
              <TooltipContent>{words.toggleProcesses}</TooltipContent>
            </Tooltip>
          ) : (
            <span aria-hidden className="mr-1 size-6 shrink-0" />
          )}
          <button
            type="button"
            data-testid="task-session-row"
            data-session-id={session.sessionId}
            onClick={() => {
              if (longPress.consumed()) return;
              openSession();
            }}
            className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-sm py-2 pr-3 text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
          >
            <div className="flex min-w-48 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <StatusIcon status={status.icon} className="size-3.5 text-muted-foreground" />
              <span className="shrink-0 font-mono text-muted-foreground">
                {shortSessionId(session.sessionId)}
              </span>
              <span className="truncate text-sm font-medium text-foreground">{sessionTitle}</span>
              <span className="truncate text-muted-foreground">
                {`${session.agentName} (${words.sourceLabel(session.source)})`}
              </span>
              {hasProcesses && (
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  [{words.processCount(session.processes.length)}]
                </span>
              )}
            </div>
            <MetricCells
              status={status}
              tokens={formatTokens(session.tokens.total)}
              cpu={session.cpu}
              memory={session.memory}
              strongTokens
            />
          </button>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem onClick={openSession}>
            <MessagesSquareIcon />
            {words.openSession}
          </ContextMenuItem>
          <ContextMenuItem
            onClick={() => {
              if (typeof window !== "undefined") {
                window.open(sessionPath, "_blank", "noopener,noreferrer");
              }
            }}
          >
            <ExternalLinkIcon />
            {words.openInNewTab}
          </ContextMenuItem>
          {hasProcesses && (
            <ContextMenuItem onClick={toggleProcesses}>
              <TerminalIcon />
              {open ? words.collapseProcesses : words.expandProcesses}
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem onClick={() => copyText(session.sessionId, words.copiedSessionId)}>
            <CopyIcon />
            {words.copySessionId}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem variant="destructive" onClick={handleKillSession}>
            <ArchiveIcon />
            {words.killSession}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <Collapsible open={open && hasProcesses}>
        <CollapsibleContent className="divide-y border-t bg-muted/40">
          {session.processes.map((process) => (
            <ProcessRow
              key={process.id}
              sessionId={session.sessionId}
              process={process}
              onRefresh={onRefresh}
            />
          ))}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}

/** Resolves a human-friendly label, primary target/command and optional description for a process row. */
function formatProcessDisplay(
  process: TaskProcessInfo,
  words: typeof S.tasks,
): { label: string; code: string; subtitle?: string } {
  if (process.kind === "background") {
    return { label: words.background, code: process.name };
  }
  const toolLabels: Readonly<Record<string, string>> = {
    exec_command: words.toolExecCommand,
    input_command: words.toolInputCommand,
    read_file: words.toolReadFile,
    write_file: words.toolWriteFile,
    edit_file: words.toolEditFile,
    run_subagent: words.toolRunSubagent,
    input_subagent: words.toolInputSubagent,
  };
  const label = toolLabels[process.name] ?? words.toolCall;
  if (process.detail !== undefined && process.detail.length > 0) {
    return {
      label,
      code: process.detail,
      ...(process.description !== undefined &&
      process.description.length > 0 &&
      process.description !== process.detail
        ? { subtitle: process.description }
        : {}),
    };
  }
  if (process.description !== undefined && process.description.length > 0) {
    return { label, code: process.description };
  }
  return { label, code: process.name };
}

/** Level 4 (`process [status token cpu memory]`), aligned to the same 4 metric columns. */
function ProcessRow({
  sessionId,
  process,
  onRefresh,
}: {
  sessionId: string;
  process: TaskProcessInfo;
  onRefresh: () => void;
}) {
  const words = S.tasks;
  const longPress = useLongPressGuard();
  const status = statusOf(process.status, words);
  const display = formatProcessDisplay(process, words);
  const fullTitle =
    display.subtitle !== undefined ? `${display.code} — ${display.subtitle}` : display.code;
  const subagentSessionId =
    process.subagentSessionId !== undefined &&
    process.subagentSessionId !== null &&
    process.subagentSessionId.length > 0
      ? process.subagentSessionId
      : null;
  const subagentSessionPath =
    subagentSessionId !== null ? `/chat/${encodeURIComponent(subagentSessionId)}` : null;

  const openSubagentSession = () => {
    if (subagentSessionPath !== null) {
      navigate(subagentSessionPath);
    }
  };

  const sendSignal = (signal: TaskProcessSignal, isRemoveExited = false) => {
    signalTaskProcess(sessionId, process.id, signal)
      .then(() => {
        toast.success(
          isRemoveExited ? words.removedExitedProcess : words.sentProcessSignal(signal),
        );
        onRefresh();
      })
      .catch((err: unknown) => {
        toastApiError(err, { text: words.signalProcessFailed(apiErrorText(err)) });
      });
  };

  return (
    <ContextMenu onOpenChange={longPress.onOpenChange}>
      <ContextMenuTrigger
        tabIndex={0}
        role={subagentSessionId !== null ? "button" : undefined}
        aria-label={fullTitle}
        onClick={
          subagentSessionId !== null
            ? () => {
                if (longPress.consumed()) return;
                openSubagentSession();
              }
            : undefined
        }
        onKeyDown={
          subagentSessionId !== null
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openSubagentSession();
                }
              }
            : undefined
        }
        className={cn(
          TREE_ROW_CLASS,
          ROW_HOVER,
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
        )}
        data-testid="task-process-row"
        data-process-id={process.id}
        data-subagent-session-id={subagentSessionId ?? undefined}
      >
        <div className="flex min-w-48 flex-1 items-center gap-2 pl-6">
          <StatusIcon status={status.icon} className="size-3 text-muted-foreground" />
          <span className="shrink-0 font-medium text-muted-foreground">{display.label}</span>
          {subagentSessionId !== null && (
            <span className="shrink-0 font-mono text-muted-foreground">
              {shortSessionId(subagentSessionId)}
            </span>
          )}
          {/* The command and its description are cut to one line; the full text is a hover away. */}
          <Tooltip>
            <TooltipTrigger
              render={
                <span
                  className={cn(
                    "flex min-w-0 items-center gap-2",
                    display.subtitle !== undefined ? "flex-1" : "flex-1",
                  )}
                />
              }
            >
              <code
                className={cn(
                  "min-w-0 truncate font-mono text-foreground",
                  display.subtitle !== undefined ? "max-w-48 sm:max-w-xs" : "flex-1",
                )}
              >
                {display.code}
              </code>
              {display.subtitle !== undefined && (
                <span className="min-w-0 flex-1 truncate text-muted-foreground">
                  — {display.subtitle}
                </span>
              )}
            </TooltipTrigger>
            <TooltipContent className="max-w-md break-all">{fullTitle}</TooltipContent>
          </Tooltip>
          {process.pid !== null && (
            <span className="shrink-0 font-mono text-muted-foreground">
              {words.pid(process.pid)}
            </span>
          )}
        </div>
        <MetricCells
          status={status}
          tokens={words.unmeasured}
          cpu={process.cpu}
          memory={process.memory}
        />
      </ContextMenuTrigger>
      <ContextMenuContent>
        {subagentSessionPath !== null && (
          <>
            <ContextMenuItem onClick={openSubagentSession}>
              <MessagesSquareIcon />
              {words.openSession}
            </ContextMenuItem>
            <ContextMenuItem
              onClick={() => {
                if (typeof window !== "undefined") {
                  window.open(subagentSessionPath, "_blank", "noopener,noreferrer");
                }
              }}
            >
              <ExternalLinkIcon />
              {words.openInNewTab}
            </ContextMenuItem>
            <ContextMenuSeparator />
          </>
        )}
        {process.status !== "exited" ? (
          <>
            <ContextMenuItem onClick={() => sendSignal("SIGTERM")}>
              <CircleStopIcon />
              {words.signalSigterm}
            </ContextMenuItem>
            <ContextMenuItem onClick={() => sendSignal("SIGINT")}>
              <ZapIcon />
              {words.signalSigint}
            </ContextMenuItem>
            <ContextMenuItem onClick={() => sendSignal("SIGHUP")}>
              <RefreshCwIcon />
              {words.signalSighup}
            </ContextMenuItem>
            <ContextMenuItem variant="destructive" onClick={() => sendSignal("SIGKILL")}>
              <Trash2Icon />
              {words.signalSigkill}
            </ContextMenuItem>
          </>
        ) : (
          <ContextMenuItem variant="destructive" onClick={() => sendSignal("SIGTERM", true)}>
            <Trash2Icon />
            {words.removeExitedProcess}
          </ContextMenuItem>
        )}
        <ContextMenuSeparator />
        <ContextMenuItem onClick={() => copyText(display.code, words.copiedProcessCommand)}>
          <CopyIcon />
          {words.copyProcessCommand}
        </ContextMenuItem>
        {process.pid !== null && (
          <ContextMenuItem onClick={() => copyText(String(process.pid), words.copiedProcessPid)}>
            <HashIcon />
            {words.copyProcessPid}
          </ContextMenuItem>
        )}
      </ContextMenuContent>
    </ContextMenu>
  );
}
