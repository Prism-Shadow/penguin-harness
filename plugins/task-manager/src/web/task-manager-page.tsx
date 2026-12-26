/**
 * The Task Manager page: what runs right now, read from `/api/me/tasks` and kept live from the
 * user event stream (`/api/events`).
 *
 * Supports two views, defaulting to `flat`:
 * - `flat`: running/compacting sessions first, followed by the most recent idle sessions (5 by
 *   default, loaded on demand from `/api/me/tasks?idleLimit=…`).
 * - `tree`: grouped as `machine > user` → `app / direct sessions` → `session` → `process`.
 *
 * Clicking column headers (`Status`, `Tokens`, `CPU`, `Memory`) sorts sessions. A row is a line
 * of a process list, not a link: clicking it (or focusing it) only selects it, and nothing on the
 * page leaves for another page by itself. Opening a conversation is always an explicit action —
 * the row's open button (shown on hover, focus and selection), Enter on the selected row, or
 * 「打开会话」 in its context menu (right-click, Shift+F10 or a long press). The same holds
 * for a subagent's process row and the subagent's conversation. Up and Down move the selection
 * between rows; Right and Left, or the leading chevron, expand or fold a session's active tool
 * calls and background commands. A status reads as plain text beside its icon, never as a pill.
 *
 * The tree is read again whenever the user event stream announces a change, every 2.5 s while a
 * session runs, and on the header's refresh button; a refresh keeps the selection, the expanded
 * rows and the scroll position, since it only replaces the data under the same rows.
 *
 * CPU and memory are sampled only while an administrator has turned collection on (the plugin's
 * setting, off by default; `systemUsage` in the answer). While it is off the two columns are not
 * drawn, and a notice under the summary offers an administrator to turn it on in place; a member
 * is told who can.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  Button,
  Card,
  Chevron,
  ContextMenu,
  EmptyState,
  Fold,
  GlyphAction,
  GlyphIcon,
  ICONS,
  ICON_SIZE,
  IconButton,
  MenuItem,
  MenuSeparator,
  Notice,
  PageFrame,
  PageHeader,
  Segmented,
  Skeleton,
  Spinner,
  StatusIcon,
  toastSuccess,
} from "@prismshadow/penguin-ui";
import {
  apiErrorText,
  formatBytes,
  navigate,
  subscribeUserEvents,
  toastApiError,
  toneInk,
  useFormatMoney,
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
import { enableSystemUsage, getTaskTree, killTaskSession, signalTaskProcess } from "./api";
import { S } from "./strings";
import { formatCost, formatCpu, formatMemory, formatTokens, touchesTaskTree } from "./task-format";

const DEFAULT_IDLE_LIMIT = 5;
const IDLE_LIMIT_STEP = 10;
/**
 * The shortest time the refresh button shows that it is busy: a local read answers in a few
 * milliseconds, and a spinner that flashes for one frame reads as a flicker, not as a refresh.
 */
const MIN_REFRESH_BUSY_MS = 400;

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

const METRIC_ROW_CLASS = "ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2 tabular-nums";
/** One width at every size: it holds the longest status word ("Compacting", in either language) whole. */
const COL_STATUS = "w-20";
const COL_TOKENS = "w-14 sm:w-20";
const COL_CPU = "w-11 sm:w-14";
const COL_MEMORY = "w-14 sm:w-16";

/**
 * Whether the CPU and memory columns are drawn: false while the server collects no figures. A
 * server older than the setting sends no `systemUsage` and sampled wherever it could.
 */
const UsageShown = createContext(true);

/**
 * The selected row, one across the whole page (flat or tree): a session's key is
 * `session:<sessionId>`, a process's `process:<sessionId>/<processId>`. Selecting never leaves the
 * page; it only marks the row an Enter would open.
 */
interface RowSelection {
  selected: string | null;
  select: (key: string) => void;
}
const Selection = createContext<RowSelection>({ selected: null, select: () => undefined });

/** The attribute every selectable row carries, which Up and Down walk in document order. */
const ROW_ATTRIBUTE = "data-task-row";

/** Moves focus, and with it the selection, to the visible row `step` away from `from`. */
function stepRowFocus(from: HTMLElement, step: 1 | -1): void {
  const list = from.closest("[data-task-rows]");
  if (list === null) return;
  const rows = Array.from(list.querySelectorAll<HTMLElement>(`[${ROW_ATTRIBUTE}]`));
  rows[rows.indexOf(from) + step]?.focus();
}

/**
 * A row's own keys, acting only when the row itself has focus (not a button inside it): Enter
 * opens what the row opens, if anything; Up and Down step the selection; Right and Left expand
 * and fold the row's details, if it has any.
 */
function handleRowKeys(
  e: KeyboardEvent<HTMLElement>,
  actions: { open?: () => void; expand?: (open: boolean) => void },
): void {
  if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === "Enter" && actions.open !== undefined) {
    e.preventDefault();
    actions.open();
  } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    e.preventDefault();
    stepRowFocus(e.currentTarget, e.key === "ArrowDown" ? 1 : -1);
  } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft") && actions.expand !== undefined) {
    e.preventDefault();
    actions.expand(e.key === "ArrowRight");
  }
}

/**
 * A row's open button: the only pointer way into the conversation. It keeps its place while
 * hidden (opacity only), so the row never shifts as the pointer moves; it shows on hover, while
 * focus is inside the row, on the selected row, and always on a screen without hover.
 */
function OpenRowAction({
  label,
  shown,
  onOpen,
}: {
  label: string;
  shown: boolean;
  onOpen: () => void;
}) {
  return (
    <span
      data-testid="task-open-session"
      className={`inline-flex shrink-0 transition-opacity duration-150 group-hover:opacity-100 group-focus-within:opacity-100 [@media(hover:none)]:opacity-100 ${
        shown ? "opacity-100" : "opacity-0"
      }`}
    >
      <GlyphAction glyph={ICONS.arrowRightCentered} label={label} onClick={onOpen} />
    </span>
  );
}

/** A status as words: body ink while it runs, attention ink while it waits on someone. */
function StatusText({
  text,
  emphasis,
}: {
  text: string;
  emphasis: "live" | "waiting" | "settled";
}) {
  const ink =
    emphasis === "live"
      ? "font-medium text-fg"
      : emphasis === "waiting"
        ? `font-medium ${toneInk.attention}`
        : "text-fg-muted";
  return (
    <span data-testid="task-status" className={`${COL_STATUS} truncate text-right ${ink}`}>
      {text}
    </span>
  );
}

/**
 * The header's refresh: reads the tree at once. While the read runs the glyph turns into the
 * spinner in a box of the glyph's own size, so nothing around it moves.
 */
function RefreshButton({ busy, onRefresh }: { busy: boolean; onRefresh: () => void }) {
  const words = S.tasks;
  const box = { width: ICON_SIZE.iconButton, height: ICON_SIZE.iconButton };
  return (
    <IconButton
      variant="ghost"
      label={words.refresh}
      data-testid="task-refresh"
      aria-busy={busy || undefined}
      onClick={() => {
        if (!busy) onRefresh();
      }}
    >
      <span
        aria-hidden={!busy || undefined}
        className="flex items-center justify-center"
        style={box}
      >
        {busy ? (
          <Spinner size="md" label={words.refreshing} />
        ) : (
          <GlyphIcon d={ICONS.refresh} size={ICON_SIZE.iconButton} />
        )}
      </span>
    </IconButton>
  );
}

/** A row's CPU and memory cells, or nothing while collection is off. */
function UsageCells({ cpu, memory }: { cpu: number | null; memory: number | null }) {
  const words = S.tasks;
  if (!useContext(UsageShown)) return null;
  return (
    <>
      <span className={`${COL_CPU} text-right font-mono text-fg-muted`}>
        {formatCpu(cpu, words.unmeasured)}
      </span>
      <span className={`${COL_MEMORY} text-right font-mono text-fg-muted`}>
        {formatMemory(memory, formatBytes, words.unmeasured)}
      </span>
    </>
  );
}

/**
 * Collection is off: the administrator's offer to turn it on here, or the member's note. Saving
 * goes through the plugin's settings group, so the Settings dialog shows the same switch.
 */
function UsageOffNotice({ canChange, onChanged }: { canChange: boolean; onChanged: () => void }) {
  const words = S.tasks;
  const [busy, setBusy] = useState(false);
  if (!canChange) {
    return (
      <Notice variant="inline" tone="neutral" className="mb-4">
        {words.usageOffMember}
      </Notice>
    );
  }
  return (
    <Notice
      variant="inline"
      tone="neutral"
      className="mb-4"
      action={{
        label: words.turnOnUsage,
        busy,
        onClick: () => {
          setBusy(true);
          enableSystemUsage()
            .then(onChanged)
            .catch((err: unknown) =>
              toastApiError(err, { text: words.turnOnUsageFailed(apiErrorText(err)) }),
            )
            .finally(() => setBusy(false));
        },
      }}
    >
      {words.usageOffAdmin}
    </Notice>
  );
}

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
 * fetches the next slice from the server on demand. `refresh` asks for a read now and settles once
 * a read that started after the ask has finished (a read already in flight is followed by one
 * more, as an event arriving mid-read is).
 */
function useTaskTree(): Loaded & {
  idleLimit: number;
  loadingMore: boolean;
  retry: () => void;
  refresh: () => Promise<void>;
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
  /** Callers of `refresh` waiting for the next read to start and finish. */
  const waiting = useRef<Array<() => void>>([]);

  const read = useCallback(() => {
    if (!mounted.current) return;
    if (inFlight.current) {
      dirty.current = true;
      return;
    }
    inFlight.current = true;
    const answered = waiting.current;
    waiting.current = [];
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
        for (const done of answered) done();
        if (mounted.current && dirty.current) {
          dirty.current = false;
          read();
        } else if (mounted.current) {
          setLoadingMore(false);
        }
      });
  }, []);

  const refresh = useCallback(
    () =>
      new Promise<void>((resolve) => {
        waiting.current.push(resolve);
        read();
      }),
    [read],
  );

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
      for (const done of waiting.current.splice(0)) done();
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

  return { ...state, idleLimit, loadingMore, retry: read, refresh, expandIdle, collapseIdle };
}

export function TaskManagerPage() {
  const { tree, error, idleLimit, loadingMore, retry, refresh, expandIdle, collapseIdle } =
    useTaskTree();
  const [viewMode, setViewMode] = useState<ViewMode>("flat");
  const [sort, setSort] = useState<SortState>({ key: "status", dir: "desc" });
  const [selected, setSelected] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const formatMoney = useFormatMoney();
  const words = S.tasks;

  const manualRefresh = useCallback(() => {
    setRefreshing(true);
    const started = Date.now();
    void refresh().then(() => {
      const rest = Math.max(0, MIN_REFRESH_BUSY_MS - (Date.now() - started));
      setTimeout(() => setRefreshing(false), rest);
    });
  }, [refresh]);

  const handleSort = useCallback((key: SortKey) => {
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" },
    );
  }, []);

  const headerActions = (
    <>
      <Segmented
        cols={2}
        value={viewMode}
        onChange={setViewMode}
        options={[
          { value: "flat", label: words.viewFlat },
          { value: "tree", label: words.viewTree },
        ]}
      />
      <RefreshButton busy={refreshing} onRefresh={manualRefresh} />
    </>
  );

  if (tree === null) {
    return (
      <PageFrame width="xl">
        <PageHeader title={words.title} info={words.info} actions={headerActions} />
        {error !== null ? (
          <EmptyState
            title={words.loadFailed(error)}
            action={
              <Button size="sm" onClick={retry}>
                {words.retry}
              </Button>
            }
          />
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
  const usageShown = tree.systemUsage?.collecting ?? true;

  return (
    <Selection.Provider value={{ selected, select: setSelected }}>
      <UsageShown.Provider value={usageShown}>
        <PageFrame width="xl" data-task-rows="">
          <PageHeader title={words.title} info={words.info} actions={headerActions} />
          <Card padding="sm" className="mb-4">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-xs">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <GlyphIcon
                  d={ICONS.server}
                  size={ICON_SIZE.inlineGlyph}
                  className="shrink-0 text-fg-muted"
                />
                <span className="font-medium text-fg-muted">{words.machine}</span>
                <span className="font-mono text-sm font-semibold text-fg">{tree.machine}</span>
                <span className="text-fg-subtle">
                  {words.machineSummary(tree.users.length, appCount)}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-x-6 gap-y-1 tabular-nums">
                <div className="flex items-baseline gap-1">
                  <span className="text-fg-muted">{words.totalTokens}</span>
                  <span className="font-mono text-sm font-semibold text-fg">
                    {formatTokens(tree.tokens.total)}
                  </span>
                  <span className="text-fg-subtle">
                    ({words.requestCount(tree.tokens.requests)})
                  </span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-fg-muted">{words.totalCost}</span>
                  <span className="font-mono text-sm font-semibold text-fg">
                    {formatCost(tree.tokens.cost, formatMoney, words.unmeasured)}
                  </span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-fg-muted">{words.sessionCount}</span>
                  <span className="font-mono text-sm font-semibold text-fg">
                    {totalSessionCount}
                  </span>
                  <span className="text-fg-subtle">({words.processCount(processCount)})</span>
                </div>
              </div>
            </div>
          </Card>
          {!usageShown && (
            <UsageOffNotice canChange={tree.systemUsage?.canChange === true} onChanged={retry} />
          )}
          {allShownSessions.length === 0 ? (
            <EmptyState title={words.empty} description={words.emptyHint} />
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
      </UsageShown.Provider>
    </Selection.Provider>
  );
}

/**
 * Clickable metric column headers (`Status`, `Tokens`, `CPU`, `Memory`) shared by the flat and
 * tree tables. Each button keeps the exact column width class so header and body cells stay
 * right-aligned across desktop and mobile viewports.
 */
function MetricSortHeaders({ sort, onSort }: { sort: SortState; onSort: (key: SortKey) => void }) {
  const words = S.tasks;
  const usageShown = useContext(UsageShown);
  const cols: readonly { key: SortKey; label: string; width: string }[] = [
    { key: "status", label: words.colStatus, width: COL_STATUS },
    { key: "tokens", label: words.colTokens, width: COL_TOKENS },
    ...(usageShown
      ? [
          { key: "cpu" as const, label: words.colCpu, width: COL_CPU },
          { key: "memory" as const, label: words.colMemory, width: COL_MEMORY },
        ]
      : []),
  ];
  return (
    <div className={METRIC_ROW_CLASS}>
      {cols.map((col) => {
        const active = sort.key === col.key;
        const ariaSort = active ? (sort.dir === "desc" ? "descending" : "ascending") : "none";
        return (
          <button
            key={col.key}
            type="button"
            data-testid={`sort-${col.key}`}
            aria-sort={ariaSort}
            onClick={() => onSort(col.key)}
            className={`${col.width} inline-flex cursor-pointer select-none items-center justify-end gap-1 text-right transition-colors hover:text-fg ${
              active ? "font-semibold text-fg" : "font-medium text-fg-muted"
            }`}
          >
            <span className="truncate">{col.label}</span>
            {active && (
              <span aria-hidden className="shrink-0 font-mono text-xs leading-none">
                {sort.dir === "desc" ? "↓" : "↑"}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Trailing clickable row inside the session list (`divide-y divide-line-muted`) for expanding or
 * collapsing additional idle sessions.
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
      <div className="flex items-center justify-between hover:bg-surface-muted">
        <button
          type="button"
          data-testid="expand-idle-sessions"
          disabled={loadingMore}
          onClick={onExpandIdle}
          className={`flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-2 pr-3 text-left text-xs font-medium text-fg-muted transition-colors duration-150 hover:text-fg disabled:opacity-50 ${indentClass}`}
        >
          <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center">
            <Chevron open size={12} className="text-fg-subtle" />
          </span>
          <span className="truncate">{words.showMoreIdle(remainingIdleCount)}</span>
        </button>
        {canCollapseIdle && (
          <button
            type="button"
            data-testid="collapse-idle-sessions"
            disabled={loadingMore}
            onClick={onCollapseIdle}
            className="shrink-0 cursor-pointer px-3 py-2 text-xs text-fg-subtle transition-colors hover:text-fg disabled:opacity-50"
          >
            {words.showLessIdle}
          </button>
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
      className={`flex w-full cursor-pointer items-center gap-2 py-2 pr-3 text-left text-xs font-medium text-fg-muted transition-colors duration-150 hover:bg-surface-muted hover:text-fg disabled:opacity-50 ${indentClass}`}
    >
      <span aria-hidden className="flex h-6 w-6 shrink-0 items-center justify-center">
        <Chevron open={false} size={12} className="-rotate-90 text-fg-subtle" />
      </span>
      <span className="truncate">{words.showLessIdle}</span>
    </button>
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
    <Card as="section" padding="none">
      <div
        data-slot="head"
        className={`${TREE_ROW_CLASS} border-b border-line-muted bg-surface-muted`}
      >
        <div className="flex min-w-48 flex-1 flex-wrap items-center gap-2">
          <GlyphIcon
            d={ICONS.bubbleLines}
            size={ICON_SIZE.inlineGlyph}
            className="shrink-0 text-fg-muted"
          />
          <span className="font-semibold text-fg">{words.sessionCount}</span>
          <span className="tabular-nums text-fg-subtle">
            ({words.sessionBreakdown(runningCount, shownIdleCount, idleTotal)})
          </span>
        </div>
        <MetricSortHeaders sort={sort} onSort={onSort} />
      </div>
      <div className="divide-y divide-line-muted">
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
    <Card as="section" padding="none">
      <div
        data-slot="head"
        className={`${TREE_ROW_CLASS} border-b border-line-muted bg-surface-muted`}
      >
        <div className="flex min-w-48 flex-1 flex-wrap items-center gap-2">
          <GlyphIcon
            d={ICONS.user}
            size={ICON_SIZE.inlineGlyph}
            className="shrink-0 text-fg-muted"
          />
          <span className="font-mono text-fg-muted">{machine}</span>
          <span className="text-fg-subtle">&gt;</span>
          <span className="font-mono font-semibold text-fg">{user.userId}</span>
          <span className="tabular-nums text-fg-subtle">({words.userSessions(sessionCount)})</span>
        </div>
        <MetricSortHeaders sort={sort} onSort={onSort} />
      </div>
      <div className="divide-y divide-line-muted">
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
      icon={ICONS.appWindow}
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
      icon={ICONS.bubbleLines}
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
  icon,
  title,
  meta,
  tokens,
  cpu,
  memory,
  sessions,
  onRefresh,
}: {
  icon: string;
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
    <div>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={`${TREE_ROW_CLASS} w-full text-left transition-colors duration-150 hover:bg-surface-muted`}
      >
        <div className="flex min-w-48 flex-1 items-center gap-2 pl-3">
          <Chevron open={open} size={12} className="text-fg-muted" />
          <GlyphIcon d={icon} size={ICON_SIZE.inlineGlyph} className="shrink-0 text-fg-muted" />
          <span className="truncate font-semibold text-fg">{title}</span>
          {meta !== undefined && <span className="min-w-0 truncate text-fg-muted">{meta}</span>}
        </div>
        <div className={METRIC_ROW_CLASS}>
          <span className={`${COL_STATUS} text-right text-fg-subtle`}>
            {words.userSessions(sessions.length)}
          </span>
          <span className={`${COL_TOKENS} text-right font-mono text-fg-muted`}>
            {formatTokens(tokens.total)}
          </span>
          <UsageCells cpu={cpu} memory={memory} />
        </div>
      </button>
      <Fold open={open} bodyClassName="divide-y divide-line-muted border-t border-line-muted">
        {sessions.map((session) => (
          <SessionRow key={session.sessionId} session={session} onRefresh={onRefresh} />
        ))}
      </Fold>
    </div>
  );
}

/**
 * One session row (`hash title ... Agent (source ...)` on the left, `[status token cpu memory]` on
 * the right):
 * - Clicking or focusing the row selects it; it never navigates.
 * - The open button before the metrics, Enter on the row, or 「打开会话」 in the context menu
 *   opens `/chat/<sessionId>` in this window; the menu also opens it in a new tab.
 * - Right-clicking, Shift+F10 or touch long-press opens the session context menu.
 * - When the session has active processes, the leading chevron button (or Right / Left on the
 *   row) toggles the process fold.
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
  const words = S.tasks;
  const { selected, select } = useContext(Selection);
  const rowKey = `session:${session.sessionId}`;
  const isSelected = selected === rowKey;
  const hasProcesses = session.processes.length > 0;
  const sessionTitle = session.title ?? words.untitledSession;
  const sessionPath = `/chat/${encodeURIComponent(session.sessionId)}`;
  const status =
    session.status === "running"
      ? { text: words.running, emphasis: "live" as const, icon: "running" as const }
      : session.status === "compacting"
        ? { text: words.compacting, emphasis: "live" as const, icon: "waiting" as const }
        : { text: words.idle, emphasis: "settled" as const, icon: "done" as const };

  const setProcessesOpen = (next: boolean) => {
    if (next && !open) onRefresh();
    setOpen(next);
  };
  const toggleProcesses = () => setProcessesOpen(!open);

  const openSession = () => {
    navigate(sessionPath);
  };

  const copyId = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      void navigator.clipboard.writeText(session.sessionId);
    }
    toastSuccess(words.copiedSessionId);
  };

  const handleKillSession = () => {
    killTaskSession(session.sessionId)
      .then(() => {
        toastSuccess(words.killedSession);
        onRefresh();
      })
      .catch((err: unknown) => {
        toastApiError(err, { text: words.killSessionFailed(apiErrorText(err)) });
      });
  };

  return (
    <div>
      <ContextMenu
        label={sessionTitle}
        items={(close) => (
          <>
            <MenuItem
              glyph={ICONS.bubbleLines}
              label={words.openSession}
              onSelect={() => {
                close();
                openSession();
              }}
            />
            <MenuItem
              glyph={ICONS.externalLink}
              label={words.openInNewTab}
              onSelect={() => {
                close();
                if (typeof window !== "undefined") {
                  window.open(sessionPath, "_blank", "noopener,noreferrer");
                }
              }}
            />
            {hasProcesses && (
              <MenuItem
                glyph={ICONS.terminalPrompt}
                label={open ? words.collapseProcesses : words.expandProcesses}
                onSelect={() => {
                  close();
                  toggleProcesses();
                }}
              />
            )}
            <MenuSeparator />
            <MenuItem
              glyph={ICONS.copy}
              label={words.copySessionId}
              onSelect={() => {
                close();
                copyId();
              }}
            />
            <MenuSeparator />
            <MenuItem
              glyph={ICONS.archive}
              label={words.killSession}
              danger
              onSelect={() => {
                close();
                handleKillSession();
              }}
            />
          </>
        )}
      >
        {(target) => (
          <div
            ref={target.ref}
            {...target.props}
            className={`group flex items-center text-xs transition-colors duration-150 ${
              isSelected ? "bg-control-selected" : "hover:bg-surface-muted"
            } ${flat ? "pl-3" : "pl-6"}`}
          >
            {hasProcesses ? (
              <button
                type="button"
                data-testid="toggle-session-processes"
                aria-expanded={open}
                aria-label={words.toggleProcesses}
                data-tooltip={words.toggleProcesses}
                onClick={() => {
                  select(rowKey);
                  toggleProcesses();
                }}
                className="mr-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-sm text-fg-muted hover:bg-control-hover hover:text-fg"
              >
                <Chevron open={open} size={12} />
              </button>
            ) : (
              <span aria-hidden className="mr-1 flex h-6 w-6 shrink-0 items-center justify-center">
                <Chevron open={false} size={12} className="invisible" />
              </span>
            )}
            <div
              tabIndex={0}
              data-task-row=""
              data-testid="task-session-row"
              data-session-id={session.sessionId}
              aria-current={isSelected || undefined}
              onFocus={(e) => {
                if (e.target === e.currentTarget) select(rowKey);
              }}
              onClick={() => {
                if (target.consumeLongPressClick()) return;
                select(rowKey);
              }}
              onKeyDown={(e) =>
                handleRowKeys(e, {
                  open: openSession,
                  ...(hasProcesses ? { expand: setProcessesOpen } : {}),
                })
              }
              className="flex min-w-0 flex-1 cursor-default flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 pr-3 text-left"
            >
              <div className="flex min-w-48 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                <StatusIcon state={status.icon} size="sm" />
                <span className="shrink-0 font-mono text-fg-subtle">
                  {shortSessionId(session.sessionId)}
                </span>
                <span className="truncate text-sm font-medium text-fg">{sessionTitle}</span>
                <span className="truncate text-fg-muted">
                  {`${session.agentName} (${words.sourceLabel(session.source)})`}
                </span>
                {hasProcesses && (
                  <span className="shrink-0 font-mono tabular-nums text-fg-muted">
                    [{words.processCount(session.processes.length)}]
                  </span>
                )}
              </div>
              <OpenRowAction label={words.openSession} shown={isSelected} onOpen={openSession} />
              <div className={METRIC_ROW_CLASS}>
                <StatusText text={status.text} emphasis={status.emphasis} />
                <span className={`${COL_TOKENS} text-right font-mono font-medium text-fg`}>
                  {formatTokens(session.tokens.total)}
                </span>
                <UsageCells cpu={session.cpu} memory={session.memory} />
              </div>
            </div>
          </div>
        )}
      </ContextMenu>
      <Fold
        open={open && hasProcesses}
        bodyClassName="divide-y divide-line-muted border-t border-line-muted bg-surface-muted"
      >
        {session.processes.map((process) => (
          <ProcessRow
            key={process.id}
            sessionId={session.sessionId}
            process={process}
            onRefresh={onRefresh}
          />
        ))}
      </Fold>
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
  const { selected, select } = useContext(Selection);
  const rowKey = `process:${sessionId}/${process.id}`;
  const isSelected = selected === rowKey;
  const status =
    process.status === "running"
      ? { text: words.running, emphasis: "live" as const, icon: "running" as const }
      : process.status === "pending"
        ? { text: words.pending, emphasis: "waiting" as const, icon: "waiting" as const }
        : { text: words.exited, emphasis: "settled" as const, icon: "done" as const };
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
        toastSuccess(isRemoveExited ? words.removedExitedProcess : words.sentProcessSignal(signal));
        onRefresh();
      })
      .catch((err: unknown) => {
        toastApiError(err, { text: words.signalProcessFailed(apiErrorText(err)) });
      });
  };

  const copyCommand = () => {
    if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
      void navigator.clipboard.writeText(display.code);
    }
    toastSuccess(words.copiedProcessCommand);
  };

  const copyPid = () => {
    if (
      process.pid !== null &&
      typeof navigator !== "undefined" &&
      navigator.clipboard !== undefined
    ) {
      void navigator.clipboard.writeText(String(process.pid));
    }
    toastSuccess(words.copiedProcessPid);
  };

  return (
    <ContextMenu
      label={display.code}
      items={(close) => (
        <>
          {subagentSessionPath !== null && (
            <>
              <MenuItem
                glyph={ICONS.bubbleLines}
                label={words.openSession}
                onSelect={() => {
                  close();
                  openSubagentSession();
                }}
              />
              <MenuItem
                glyph={ICONS.externalLink}
                label={words.openInNewTab}
                onSelect={() => {
                  close();
                  if (typeof window !== "undefined") {
                    window.open(subagentSessionPath, "_blank", "noopener,noreferrer");
                  }
                }}
              />
              <MenuSeparator />
            </>
          )}
          {process.status !== "exited" ? (
            <>
              <MenuItem
                glyph={ICONS.stopCircle}
                label={words.signalSigterm}
                onSelect={() => {
                  close();
                  sendSignal("SIGTERM");
                }}
              />
              <MenuItem
                glyph={ICONS.zap}
                label={words.signalSigint}
                onSelect={() => {
                  close();
                  sendSignal("SIGINT");
                }}
              />
              <MenuItem
                glyph={ICONS.refresh}
                label={words.signalSighup}
                onSelect={() => {
                  close();
                  sendSignal("SIGHUP");
                }}
              />
              <MenuItem
                glyph={ICONS.trash}
                label={words.signalSigkill}
                danger
                onSelect={() => {
                  close();
                  sendSignal("SIGKILL");
                }}
              />
            </>
          ) : (
            <MenuItem
              glyph={ICONS.trash}
              label={words.removeExitedProcess}
              danger
              onSelect={() => {
                close();
                sendSignal("SIGTERM", true);
              }}
            />
          )}
          <MenuSeparator />
          <MenuItem
            glyph={ICONS.copy}
            label={words.copyProcessCommand}
            onSelect={() => {
              close();
              copyCommand();
            }}
          />
          {process.pid !== null && (
            <MenuItem
              glyph={ICONS.hash}
              label={words.copyProcessPid}
              onSelect={() => {
                close();
                copyPid();
              }}
            />
          )}
        </>
      )}
    >
      {(target) => (
        <div
          ref={target.ref}
          {...target.props}
          tabIndex={0}
          data-task-row=""
          aria-current={isSelected || undefined}
          onFocus={(e) => {
            if (e.target === e.currentTarget) select(rowKey);
          }}
          onClick={() => {
            if (target.consumeLongPressClick()) return;
            select(rowKey);
          }}
          onKeyDown={(e) => {
            target.props.onKeyDown?.(e);
            if (e.defaultPrevented) return;
            handleRowKeys(e, subagentSessionId !== null ? { open: openSubagentSession } : {});
          }}
          className={`group ${TREE_ROW_CLASS} cursor-default transition-colors duration-150 ${
            isSelected ? "bg-control-selected" : "hover:bg-control-hover"
          }`}
          data-testid="task-process-row"
          data-process-id={process.id}
          data-subagent-session-id={subagentSessionId ?? undefined}
          title={fullTitle}
        >
          <div className="flex min-w-48 flex-1 items-center gap-2 pl-6">
            <StatusIcon state={status.icon} size="xs" />
            <span className="shrink-0 font-medium text-fg-muted">{display.label}</span>
            {subagentSessionId !== null && (
              <span className="shrink-0 font-mono text-fg-subtle">
                {shortSessionId(subagentSessionId)}
              </span>
            )}
            <code
              className={`min-w-0 truncate font-mono text-fg ${
                display.subtitle !== undefined ? "max-w-48 sm:max-w-xs" : "flex-1"
              }`}
            >
              {display.code}
            </code>
            {display.subtitle !== undefined && (
              <span className="min-w-0 flex-1 truncate text-fg-subtle">— {display.subtitle}</span>
            )}
            {process.pid !== null && (
              <span className="shrink-0 font-mono text-fg-subtle">{words.pid(process.pid)}</span>
            )}
          </div>
          {subagentSessionId !== null && (
            <OpenRowAction
              label={words.openSession}
              shown={isSelected}
              onOpen={openSubagentSession}
            />
          )}
          <div className={METRIC_ROW_CLASS}>
            <StatusText text={status.text} emphasis={status.emphasis} />
            <span className={`${COL_TOKENS} text-right font-mono text-fg-subtle`}>
              {words.unmeasured}
            </span>
            <UsageCells cpu={process.cpu} memory={process.memory} />
          </div>
        </div>
      )}
    </ContextMenu>
  );
}
