/**
 * The Task Manager page: what runs right now, read from `/api/me/tasks` and kept live from the
 * user event stream (`/api/events`).
 *
 * Supports two views, defaulting to `flat`:
 * - `flat`: what runs first, each row with what it does now and a Stop; the idle sessions folded
 *   under it (5 by default, more loaded on demand from `/api/me/tasks?idleLimit=…`).
 * - `tree`: grouped as `user` → `app / direct sessions` → `session` → `process`.
 *
 * A row says only what differs from row to row: the Agent while there are several, where a session
 * came from when no person started it. Ids and pids are copied from its menu. Stop ends what runs
 * and keeps the conversation; Kill & archive, in the menu, is the other one, and asks first.
 *
 * Clicking column headers (`Status`, `Tokens`, `CPU`, `Memory`) sorts sessions. A row is a line
 * of a process list, not a link: clicking it (or focusing it) only selects it, and nothing on the
 * page leaves for another page by itself. The one exception is a row that waits for an approval: a
 * click opens its question. Opening any other conversation is an explicit action —
 * the row's open button (shown on hover, focus and selection), Enter on the selected row, or
 * 「打开会话」 in its context menu (right-click, Shift+F10 or a long press). The same holds
 * for a subagent's process row and the subagent's conversation. Up and Down move the selection
 * between rows; Right and Left, or the leading chevron, expand or fold a session's active tool
 * calls and background commands. A status reads as words beside its icon, never as a pill.
 *
 * The tree is read again whenever the user event stream announces a change, every 2.5 s while a
 * session runs, and on the header's refresh button; a refresh keeps the selection, the expanded
 * rows and the scroll position, since it only replaces the data under the same rows.
 *
 * CPU and memory are sampled only while an administrator has turned collection on (the plugin's
 * setting, off by default; `systemUsage` in the answer). While it is off the two columns are not
 * drawn. An administrator turns it on and off in the header's "…" menu; the title's "?" tells a
 * member who has it.
 *
 * Composition: a PageFrame; PageHeader with a Segmented view switch and the refresh button; one
 * line of numbers; an InsetGroup for what runs and a Fold for the idle ones, each a Table in a
 * Card, with sortable heads and ContextMenus on the rows.
 *
 * The table answers the width the page is given, not the window's (the PageFrame's container): under
 * 56rem — a phone, a small window, or the largest text in a usual one — the status and figure columns fold into
 * each row (STACKED / WIDE below), so nothing the row is for is ever off-screen.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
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
  Fold,
  FoldContent,
  FoldTrigger,
  InsetGroup,
  InsetGroupDescription,
  InsetGroupLabel,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderMore,
  PageHeaderTitle,
  InfoPopover,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  Status,
  StatusIcon,
  StatusLabel,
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
  writeClipboard,
} from "@prismshadow/penguin-kit";
import {
  AppWindowIcon,
  ArrowDownIcon,
  ArrowRightIcon,
  ArrowUpIcon,
  ChevronRightIcon,
  GaugeIcon,
  MessagesSquareIcon,
  RefreshCwIcon,
  UserIcon,
  type LucideIcon,
} from "lucide-react";
import {
  apiErrorText,
  formatBytes,
  formatRelativeShort,
  navigate,
  subscribeUserEvents,
  toastApiError,
  useFormatMoney,
} from "@prismshadow/penguin-web-plugin";
import type {
  TaskAppInfo,
  TaskProcessInfo,
  TaskProcessSignal,
  TaskSessionInfo,
  TaskSystemUsage,
  TaskTokens,
  TaskTreeResponse,
  TaskUserInfo,
} from "../types";
import {
  abortSession,
  getTaskTree,
  killTaskSession,
  setSystemUsage,
  signalTaskProcess,
} from "./api";
import { S } from "./strings";
import { formatCost, formatCpu, formatMemory, formatTokens, touchesTaskTree } from "./task-format";

/** Shown only while the page is narrower than the table's columns need (stacked rows). */
const STACKED = "@4xl/page-frame:hidden";
/** Shown only while the page holds the table's columns. */
const WIDE = "@max-4xl/page-frame:hidden";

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
 * Whether the CPU and memory columns are drawn: false while the server collects no figures. A
 * server older than the setting sends no `systemUsage` and sampled wherever it could.
 */
const UsageShown = createContext(true);

/**
 * Which table a row stands in. `running` and `tree` rows can be stopped, in a column of their own;
 * `idle` rows have nothing to stop and nothing to measure, so they have neither that column nor the
 * CPU and memory ones.
 */
type TableKind = "running" | "idle" | "tree";
const Kind = createContext<TableKind>("tree");

/** Whether the rows name their Agent: only while the page lists more than one. */
const AgentsDiffer = createContext(false);

/**
 * A session that runs: it replies, compacts or waits for an approval, or a command or a subagent of
 * its works on in the background. The server counts by the same rule (`sessionRuns`, tree.ts).
 */
export function isActive(session: TaskSessionInfo): boolean {
  return session.status !== "idle" || atWork(session).length > 0;
}

/** Its commands and subagents that still work or wait: what every number of processes counts. */
function atWork(session: TaskSessionInfo): TaskProcessInfo[] {
  return session.processes.filter((p) => p.status !== "exited");
}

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
 * A row that leaves the list with the keyboard's focus in it (its session was stopped, or came to
 * its end) hands the focus to the next one, else to the one before, else to the idle ones' fold.
 */
function useHandsFocusOn() {
  const row = useRef<HTMLTableRowElement>(null);
  useLayoutEffect(() => {
    const own = row.current;
    return () => {
      const list = own?.closest("[data-task-rows]");
      if (!own || !list || !own.contains(document.activeElement)) return;
      if (!document.activeElement?.matches(":focus-visible")) return;
      const rows = Array.from(list.querySelectorAll<HTMLElement>(`[${ROW_ATTRIBUTE}]`));
      const at = rows.indexOf(own);
      const heirs = [...rows.slice(at + 1), ...rows.slice(0, at).reverse()];
      // Once the page has drawn itself without the row, so that only what stays is asked.
      queueMicrotask(() => {
        const heir =
          heirs.find((one) => one.isConnected) ??
          list.querySelector<HTMLElement>('[data-slot="fold-trigger"]');
        if (document.activeElement === document.body) heir?.focus();
      });
    };
  }, []);
  return row;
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
  className,
}: {
  label: string;
  shown: boolean;
  onOpen: () => void;
  className?: string;
}) {
  return (
    <span
      data-testid="task-open-session"
      className={cn(
        "inline-flex shrink-0 transition-opacity duration-(--duration-state) group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100",
        shown ? "opacity-100" : "opacity-0",
        className,
      )}
    >
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={label}
              className="text-muted-foreground"
              onClick={(event) => {
                event.stopPropagation();
                onOpen();
              }}
            />
          }
        >
          <ArrowRightIcon />
        </TooltipTrigger>
        <TooltipContent>{label}</TooltipContent>
      </Tooltip>
    </span>
  );
}

/**
 * The header's refresh: reads the tree at once. While the read runs the glyph turns into the
 * spinner in the same box, so nothing around it moves.
 */
function RefreshButton({ busy, onRefresh }: { busy: boolean; onRefresh: () => void }) {
  const words = S.tasks;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={words.refresh}
            data-testid="task-refresh"
            aria-busy={busy || undefined}
            onClick={() => {
              if (!busy) onRefresh();
            }}
          />
        }
      >
        {busy ? <Spinner aria-label={words.refreshing} /> : <RefreshCwIcon />}
      </TooltipTrigger>
      <TooltipContent>{words.refresh}</TooltipContent>
    </Tooltip>
  );
}

/** The address of the switch on this page (`/tasks#collect`), for a link or an old bookmark of it. */
const COLLECT_HASH = "#collect";

/**
 * Whether the server collects CPU and memory, and an administrator's way to change it: an entry of
 * the header's "…" menu. It is the plugin's own setting, so wherever else its options are drawn, the
 * same value stands. `/tasks#collect` opens the menu it is in.
 */
function useCollecting(
  usage: TaskSystemUsage | undefined,
  /** Reads the page again; resolves with its answer on screen. */
  refresh: () => Promise<void>,
) {
  const writing = useRef(false);
  const header = useRef<HTMLElement>(null);
  const landed = useRef<unknown>(null);
  const canChange = usage?.canChange === true;

  // The address can be given while the page is already on screen.
  const [hash, setHash] = useState(0);
  useEffect(() => {
    const again = () => {
      landed.current = null;
      setHash((n) => n + 1);
    };
    // The app's own links push their entry, which is no "hashchange".
    const { navigation } = window as Window & { navigation?: EventTarget };
    const pushed = (event: Event) => {
      const { navigationType } = event as Event & { navigationType?: string | null };
      if (navigationType === "push" && window.location.hash === COLLECT_HASH) again();
    };
    window.addEventListener("hashchange", again);
    navigation?.addEventListener("currententrychange", pushed);
    return () => {
      window.removeEventListener("hashchange", again);
      navigation?.removeEventListener("currententrychange", pushed);
    };
  }, []);

  // Once per history entry: the page is kept, and shown again by Back.
  useEffect(() => {
    if (!canChange || window.location.hash !== COLLECT_HASH) return;
    const entry = (window.history.state as { key?: string } | null)?.key ?? "first";
    if (landed.current === entry) return;
    landed.current = entry;
    const more = header.current?.querySelector<HTMLElement>(
      '[data-slot="page-header-actions"] [aria-haspopup="dialog"]',
    );
    more?.focus({ preventScroll: true });
    if (more?.getAttribute("aria-expanded") !== "true") more?.click();
  }, [canChange, hash]);

  const write = async (collect: boolean) => {
    if (writing.current) return;
    writing.current = true;
    try {
      await setSystemUsage(collect);
      await refresh();
    } catch (err) {
      toastApiError(err, { text: S.tasks.usageFailed(collect, apiErrorText(err)) });
    } finally {
      writing.current = false;
    }
  };
  return { header, write };
}

/** What the page holds while it reads, and what it shows when the first read fails. */
interface Loaded {
  /** The last answer; null until the first one lands. */
  tree: TaskTreeResponse | null;
  /** Why the first read failed; stays while it is tried again. */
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

/** A session's place by its state: replying, compacting, only a command running, idle. */
const rank = (s: TaskSessionInfo): number =>
  s.status === "running" ? 0 : s.status === "compacting" ? 1 : isActive(s) ? 2 : 3;

/** Default monitor order: running/compacting first, then most recently active. */
export function compareSessions(a: TaskSessionInfo, b: TaskSessionInfo): number {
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
      (u) => u.apps.some((a) => a.sessions.some(isActive)) || u.sessions.some(isActive),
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

/** Copies `text` and says `done`, or `failed` when it did not reach the clipboard. */
async function copyText(text: string, done: string, failed: string) {
  if (await writeClipboard(text)) toast.success(done);
  else toast.error(failed);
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

/** A session's or process's state, as the kit's Status reads it. */
function runStatus(
  status: TaskSessionInfo["status"] | TaskProcessInfo["status"],
): "running" | "pending" | "idle" | "stopped" {
  if (status === "running" || status === "compacting") return "running";
  if (status === "pending") return "pending";
  if (status === "exited") return "stopped";
  return "idle";
}

/** The word for a state, in the Task Manager's own copy. */
function statusWord(status: TaskSessionInfo["status"] | TaskProcessInfo["status"]): string {
  const words = S.tasks;
  if (status === "running") return words.running;
  if (status === "pending") return words.pending;
  if (status === "exited") return words.exited;
  return words.idle;
}

/** The page's title row: the name, the "?" that says what it lists, the view switch and refresh. */
function TasksHeader({
  viewMode,
  onViewMode,
  sort,
  onSort,
  usageShown,
  refreshing,
  onRefresh,
  usage,
  onCollect,
  ref,
}: {
  viewMode: ViewMode;
  onViewMode: (mode: ViewMode) => void;
  sort: SortState;
  onSort: (next: SortState) => void;
  /** Whether CPU and memory are collected, and so can sort the rows. */
  usageShown: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  /** Whether CPU and memory are collected, and whether this person may change it. */
  usage: TaskSystemUsage | undefined;
  onCollect: (collect: boolean) => void;
  ref: Ref<HTMLElement>;
}) {
  const words = S.tasks;
  const sortKeys: readonly { value: SortKey; label: string }[] = [
    { value: "status", label: words.colStatus },
    { value: "tokens", label: words.colTokens },
    ...(usageShown
      ? [
          { value: "cpu" as const, label: words.colCpu },
          { value: "memory" as const, label: words.colMemory },
        ]
      : []),
  ];
  const desc = sort.dir === "desc";
  const Arrow = desc ? ArrowDownIcon : ArrowUpIcon;
  // Whether the table is stacked, read off a mark that stands in the page: the header itself may
  // stand outside it, in the window's top row.
  const mark = useRef<HTMLSpanElement>(null);
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const el = mark.current;
    if (el === null) return;
    const read = () => setStacked(getComputedStyle(el).display !== "none");
    read();
    if (typeof ResizeObserver === "undefined" || el.parentElement === null) return;
    const observer = new ResizeObserver(read);
    observer.observe(el.parentElement);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <span ref={mark} aria-hidden className={cn("absolute", STACKED)} />
      <PageHeader ref={ref}>
        <PageHeaderContent>
          <PageHeaderTitle className="flex items-center gap-1">
            {words.title}
            <InfoPopover subject={words.title}>
              {words.info}
              {usage?.canChange === true && ` ${words.usageInfo}`}
              {usage?.canChange === false && !usage.collecting && ` ${words.usageOffMember}`}
            </InfoPopover>
          </PageHeaderTitle>
        </PageHeaderContent>
        <PageHeaderActions>
          {/* On a narrow page the figure columns fold into each row, and their sortable heads with
            them: the sort is chosen here instead. */}
          <div
            hidden={!stacked}
            className="flex min-w-0 items-center gap-1 motion-fit [&[hidden]]:opacity-0"
          >
            <Select
              items={sortKeys}
              value={sort.key}
              onValueChange={(key) => {
                if (key !== null) onSort({ key: key as SortKey, dir: "desc" });
              }}
            >
              <SelectTrigger
                size="sm"
                aria-label={words.sortBy}
                data-testid="sort-select"
                className="min-w-0"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {sortKeys.map((k) => (
                  <SelectItem key={k.value} value={k.value}>
                    {k.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    variant="outline"
                    size="icon-sm"
                    data-testid="sort-direction"
                    aria-label={words.sortDirection(desc)}
                    onClick={() => onSort({ key: sort.key, dir: desc ? "asc" : "desc" })}
                  />
                }
              >
                <Arrow />
              </TooltipTrigger>
              <TooltipContent>{words.sortDirection(desc)}</TooltipContent>
            </Tooltip>
          </div>
          <Segmented
            size="sm"
            value={viewMode}
            onValueChange={(v) => onViewMode(v as ViewMode)}
            aria-label={words.viewLabel}
          >
            <SegmentedItem value="flat">{words.viewFlat}</SegmentedItem>
            <SegmentedItem value="tree">{words.viewTree}</SegmentedItem>
          </Segmented>
          <RefreshButton busy={refreshing} onRefresh={onRefresh} />
          {usage?.canChange === true && (
            <PageHeaderMore>
              <Button size="sm" variant="outline" onClick={() => onCollect(!usage.collecting)}>
                <GaugeIcon />
                {usage.collecting ? words.usageStop : words.usage}
              </Button>
            </PageHeaderMore>
          )}
        </PageHeaderActions>
      </PageHeader>
    </>
  );
}

/** What the page's line of numbers counts. */
interface Counts {
  users: number;
  apps: number;
  running: number;
  idle: number;
  processes: number;
}

function countTree(tree: TaskTreeResponse): Counts {
  const shown = tree.users.flatMap((u) => [...u.apps.flatMap((a) => a.sessions), ...u.sessions]);
  const running = shown.filter(isActive).length;
  return {
    users: tree.users.length,
    apps: tree.users.reduce((n, u) => n + u.apps.length, 0),
    running,
    idle: tree.idleTotal ?? shown.length - running,
    processes: shown.reduce((n, s) => n + atWork(s).length, 0),
  };
}

/** This browser's last number of rows: the places kept while the page loads are as many. */
const LAST_COUNTS_KEY = "penguin_tasks_counts";
function lastRows(): { running: number; idle: number } {
  try {
    const kept = JSON.parse(localStorage.getItem(LAST_COUNTS_KEY) ?? "{}") as Partial<Counts>;
    const rows = (n: unknown): number =>
      typeof n === "number" && Number.isFinite(n) ? Math.min(20, Math.max(0, n)) : 0;
    return { running: rows(kept.running), idle: rows(kept.idle) };
  } catch {
    // Nothing readable was kept.
    return { running: 0, idle: 0 };
  }
}

const NO_TOKENS: TaskTokens = {
  cacheRead: 0,
  cacheWrite: 0,
  output: 0,
  total: 0,
  requests: 0,
  cost: null,
};

/** The page's own parts with nothing in them, so the rows arrive where their places stood. */
function LoadingRows() {
  const [rows] = useState(lastRows);
  const words = S.tasks;
  const active = rows.running > 0;
  const count = active ? rows.running : Math.min(DEFAULT_IDLE_LIMIT, rows.idle || 1);
  const sessions = Array.from({ length: count }, (_, i): TaskSessionInfo => ({
    sessionId: `loading-${i}`,
    agentId: "",
    agentName: "",
    title: null,
    status: active ? "running" : "idle",
    source: "user",
    createdAt: "",
    lastActiveAt: new Date(0).toISOString(),
    tokens: NO_TOKENS,
    cpu: null,
    memory: null,
    processes: [],
  }));
  const table = (
    <Skeleton className="rounded-xl">
      <SessionTable
        kind={active ? "running" : "idle"}
        sort={{ key: "status", dir: "desc" }}
        onSort={() => undefined}
      >
        {sessions.map((session) => (
          <SessionRows key={session.sessionId} session={session} onRefresh={() => undefined} />
        ))}
      </SessionTable>
    </Skeleton>
  );
  return (
    <>
      <Skeleton className="h-5 w-80 max-w-full" />
      {active ? (
        <InsetGroup>
          <InsetGroupLabel>{words.runningCount(count)}</InsetGroupLabel>
          {table}
        </InsetGroup>
      ) : (
        <>
          <Skeleton className="w-fit">
            <InsetGroupDescription>{words.nothingRuns}</InsetGroupDescription>
          </Skeleton>
          <Fold open>
            <Skeleton className="w-fit">
              <FoldTrigger>{words.idleCount(count)}</FoldTrigger>
            </Skeleton>
            <FoldContent className="pt-2">{table}</FoldContent>
          </Fold>
        </>
      )}
    </>
  );
}

/** The numbers over all the rows, in one quiet line: what was used, by how much, on which machine. */
function Readings({ tree }: { tree: TaskTreeResponse }) {
  const formatMoney = useFormatMoney();
  const words = S.tasks;
  const { users, apps, running, idle, processes } = countTree(tree);
  const readings = [
    words.figureTokens(formatTokens(tree.tokens.total)),
    words.requestCount(tree.tokens.requests),
    tree.tokens.cost !== null &&
      words.costOf(formatCost(tree.tokens.cost, formatMoney, words.unmeasured)),
    running + idle > 0 && words.userSessions(running + idle),
    processes > 0 && words.processCount(processes),
    apps > 0 && words.appCount(apps),
    users > 1 && words.userCount(users),
    tree.machine,
  ].filter((reading): reading is string => typeof reading === "string");
  return (
    <div
      data-testid="task-readings"
      className="flex flex-wrap gap-x-4 gap-y-1 px-4 text-sm text-muted-foreground tabular-nums"
    >
      {readings.map((reading) => (
        <span key={reading} className="min-w-0 wrap-anywhere">
          {reading}
        </span>
      ))}
    </div>
  );
}

export function TaskManagerPage() {
  const { tree, error, idleLimit, loadingMore, retry, refresh, expandIdle, collapseIdle } =
    useTaskTree();
  const [viewMode, setViewMode] = useState<ViewMode>("flat");
  const [sort, setSort] = useState<SortState>({ key: "status", dir: "desc" });
  const [selected, setSelected] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const words = S.tasks;

  useEffect(() => {
    if (tree === null) return;
    try {
      localStorage.setItem(LAST_COUNTS_KEY, JSON.stringify(countTree(tree)));
    } catch {
      // Storage is full or shut: the next visit keeps the usual places.
    }
  }, [tree]);

  // The idle ones are folded away while something runs. With nothing running as the page opens they
  // are all there is; after that the fold is the person's own, whatever starts or ends.
  const [idleOpen, setIdleOpen] = useState<boolean | null>(null);
  if (tree !== null && idleOpen === null) setIdleOpen(countTree(tree).running === 0);
  const openIdle = (open: boolean) => {
    setIdleOpen(open);
    if (!open && idleLimit > DEFAULT_IDLE_LIMIT) collapseIdle();
  };

  const manualRefresh = useCallback(() => {
    setRefreshing(true);
    const started = Date.now();
    void refresh().then(() => {
      const rest = Math.max(0, MIN_REFRESH_BUSY_MS - (Date.now() - started));
      setTimeout(() => setRefreshing(false), rest);
    });
  }, [refresh]);

  const retryFirst = () => {
    if (retrying) return;
    setRetrying(true);
    void refresh().then(() => setRetrying(false));
  };
  // The button that was pressed goes with the answer: the focus it leaves on nothing goes to the
  // page, so the next Tab is the first control of what came.
  const answered = tree !== null;
  const wasRetrying = useRef(false);
  useLayoutEffect(() => {
    if (answered && wasRetrying.current && document.activeElement === document.body)
      scroller.current?.focus({ preventScroll: true });
    wasRetrying.current = retrying;
  }, [answered, retrying]);

  const handleSort = useCallback((key: SortKey) => {
    setSort((prev) =>
      prev.key === key ? { key, dir: prev.dir === "desc" ? "asc" : "desc" } : { key, dir: "desc" },
    );
  }, []);

  const usage = tree?.systemUsage;
  const collecting = useCollecting(usage, refresh);

  const header = (
    <TasksHeader
      ref={collecting.header}
      viewMode={viewMode}
      onViewMode={setViewMode}
      sort={sort}
      onSort={setSort}
      usageShown={tree?.systemUsage?.collecting ?? true}
      refreshing={refreshing}
      onRefresh={manualRefresh}
      usage={usage}
      onCollect={(collect) => void collecting.write(collect)}
    />
  );
  // One frame, whatever stands in it: a header that was drawn anew as the first data came would close
  // its open menu and lose the focus.
  const page = (content: ReactNode, usageShown: boolean) => (
    <Selection.Provider value={{ selected, select: setSelected }}>
      <UsageShown.Provider value={usageShown}>
        <PageFrame
          ref={scroller}
          tabIndex={-1}
          data-pane-scroller
          className="outline-none"
          data-task-rows={tree === null ? undefined : ""}
        >
          {header}
          {content}
        </PageFrame>
      </UsageShown.Provider>
    </Selection.Provider>
  );

  if (tree === null) {
    return page(
      error !== null ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{words.loadFailed(error)}</EmptyTitle>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              size="sm"
              aria-busy={retrying || undefined}
              onClick={retryFirst}
            >
              {retrying && <Spinner data-icon="inline-start" />}
              {words.retry}
            </Button>
          </EmptyContent>
        </Empty>
      ) : (
        <>
          <span role="status" className="sr-only">
            {words.loading}
          </span>
          <LoadingRows />
        </>
      ),
      true,
    );
  }

  const allShownSessions = tree.users
    .flatMap((u) => [...u.apps.flatMap((a) => a.sessions), ...u.sessions])
    .sort((a, b) => compareSessionsBySort(a, b, sort));
  const running = allShownSessions.filter(isActive);
  const idle = allShownSessions.filter((s) => !isActive(s));
  /** The flat list has no app header: a page's Session says which app opened it. */
  const appNames = new Map(
    tree.users.flatMap((u) => u.apps.map((a) => [a.pageId, a.workbenchName] as const)),
  );
  const idleTotal = tree.idleTotal ?? idle.length;
  const remainingIdleCount = Math.max(0, idleTotal - idle.length);
  const canCollapseIdle = idleLimit > DEFAULT_IDLE_LIMIT && idle.length > DEFAULT_IDLE_LIMIT;
  const usageShown = tree.systemUsage?.collecting ?? true;

  const idleMore = (
    <IdleMore
      remainingIdleCount={remainingIdleCount}
      canCollapseIdle={canCollapseIdle}
      loadingMore={loadingMore}
      onExpandIdle={expandIdle}
      onCollapseIdle={collapseIdle}
    />
  );

  const agentsDiffer = new Set(allShownSessions.map((s) => s.agentId)).size > 1;

  return page(
    <AgentsDiffer.Provider value={agentsDiffer}>
      {/* What was spent stands also when its conversations are gone from the list. */}
      {(allShownSessions.length > 0 || tree.tokens.requests > 0) && <Readings tree={tree} />}
      {allShownSessions.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{words.empty}</EmptyTitle>
            <EmptyDescription>{words.emptyHint}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" onClick={() => navigate("/chat/new")}>
              {words.newChat}
            </Button>
          </EmptyContent>
        </Empty>
      ) : viewMode === "flat" ? (
        <>
          {running.length === 0 ? (
            <InsetGroupDescription>{words.nothingRuns}</InsetGroupDescription>
          ) : (
            <InsetGroup>
              <InsetGroupLabel>{words.runningCount(running.length)}</InsetGroupLabel>
              <SessionTable kind="running" sort={sort} onSort={handleSort}>
                {running.map((session) => (
                  <SessionRows
                    key={session.sessionId}
                    session={session}
                    onRefresh={retry}
                    appNames={appNames}
                  />
                ))}
              </SessionTable>
            </InsetGroup>
          )}
          {idle.length > 0 && (
            <Fold open={idleOpen ?? false} onOpenChange={openIdle}>
              <FoldTrigger data-testid="idle-sessions">{words.idleCount(idleTotal)}</FoldTrigger>
              <FoldContent className="pt-2">
                <SessionTable kind="idle" sort={sort} onSort={handleSort} footer={idleMore}>
                  {idle.map((session) => (
                    <SessionRows
                      key={session.sessionId}
                      session={session}
                      onRefresh={retry}
                      appNames={appNames}
                    />
                  ))}
                </SessionTable>
              </FoldContent>
            </Fold>
          )}
        </>
      ) : (
        tree.users.map((user, index) => (
          <UserCard
            key={user.userId}
            user={user}
            sort={sort}
            onSort={handleSort}
            onRefresh={retry}
            footer={index === tree.users.length - 1 ? idleMore : null}
          />
        ))
      )}
    </AgentsDiffer.Provider>,
    usageShown,
  );
}

/** A table of sessions in its card, with what loads more of them under it. */
function SessionTable({
  kind,
  sort,
  onSort,
  footer,
  children,
}: {
  kind: TableKind;
  sort: SortState;
  onSort: (key: SortKey) => void;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Kind.Provider value={kind}>
      <Card size="sm">
        <CardContent>
          <Table className="@max-4xl/page-frame:table-fixed">
            <SessionTableHeader sort={sort} onSort={onSort} />
            <TableBody>{children}</TableBody>
          </Table>
        </CardContent>
        {footer}
      </Card>
    </Kind.Provider>
  );
}

/** Whether the CPU and memory columns stand in this table. */
function useUsageColumns(): boolean {
  const shown = useContext(UsageShown);
  return useContext(Kind) !== "idle" && shown;
}

/**
 * The session table's head: the session column, then the sortable figures. A sortable head is a
 * ghost button inside the header cell, which carries `aria-sort`.
 */
function SessionTableHeader({ sort, onSort }: { sort: SortState; onSort: (key: SortKey) => void }) {
  const words = S.tasks;
  const kind = useContext(Kind);
  const usageShown = useUsageColumns();
  const cols: readonly { key: SortKey; label: string; className: string }[] = [
    {
      key: "status",
      label: kind === "idle" ? words.colLastActive : words.colStatus,
      className: "w-24",
    },
    { key: "tokens", label: words.colTokens, className: "w-20 text-end" },
    // While CPU and memory are not collected their columns are not drawn at all.
    ...(usageShown
      ? [
          { key: "cpu" as const, label: words.colCpu, className: "w-20 text-end" },
          { key: "memory" as const, label: words.colMemory, className: "w-20 text-end" },
        ]
      : []),
  ];
  // Stacked, every column but the first folds into its row (RowStatus, UsageLine), so the head
  // would name one column: it goes, and the header's select sorts.
  return (
    <TableHeader className={WIDE}>
      <TableRow>
        <TableHead>{words.sessionCount}</TableHead>
        {cols.map((col) => {
          const active = sort.key === col.key;
          const Arrow = sort.dir === "desc" ? ArrowDownIcon : ArrowUpIcon;
          return (
            <TableHead
              key={col.key}
              className={col.className}
              aria-sort={active ? (sort.dir === "desc" ? "descending" : "ascending") : "none"}
            >
              <Button
                variant="ghost"
                size="xs"
                data-testid={`sort-${col.key}`}
                onClick={() => onSort(col.key)}
                // The head's own type and ink, as the plain "Sessions" beside it: the arrow marks
                // the sorted column.
                className="-mx-2"
              >
                {col.label}
                {active && <Arrow data-icon="inline-end" />}
              </Button>
            </TableHead>
          );
        })}
        {kind !== "idle" && (
          <TableHead className="w-32">
            <span className="sr-only">{words.stop}</span>
          </TableHead>
        )}
      </TableRow>
    </TableHeader>
  );
}

/** A row's CPU and memory cells (wide rows), or nothing while collection is off. */
function UsageCells({ cpu, memory }: { cpu: number | null; memory: number | null }) {
  const words = S.tasks;
  if (!useUsageColumns()) return null;
  return (
    <>
      <TableCell className={cn("text-end tabular-nums text-muted-foreground", WIDE)}>
        {formatCpu(cpu, words.unmeasured)}
      </TableCell>
      <TableCell className={cn("text-end tabular-nums text-muted-foreground", WIDE)}>
        {formatMemory(memory, formatBytes, words.unmeasured)}
      </TableCell>
    </>
  );
}

/**
 * A row's figures as one muted line with their units and no label row ("12.6k Token · 8.1% CPU ·
 * 96 MB"), shown only while the rows are stacked. A figure nobody could take is left out, and a row
 * with none to show draws no line at all: a line of dashes would only spend a row on nothing.
 */
function UsageLine({
  tokens,
  cpu,
  memory,
  className,
}: {
  tokens: string;
  cpu: string;
  memory: string;
  className?: string;
}) {
  const words = S.tasks;
  // While CPU and memory are not collected, their figures are not shown at all.
  const usageShown = useUsageColumns();
  const measured = (value: string) => value !== words.unmeasured;
  const figures = [
    measured(tokens) && words.figureTokens(tokens),
    usageShown && measured(cpu) && words.figureCpu(cpu),
    usageShown && measured(memory) && memory,
  ].filter((figure): figure is string => typeof figure === "string");
  if (figures.length === 0) return null;
  return (
    <span
      data-testid="row-figures"
      className={cn("block min-w-0 text-xs text-muted-foreground tabular-nums", STACKED, className)}
    >
      {figures.join(" · ")}
    </span>
  );
}

/** A stacked row's last line: its state, then its figures. */
function RowReadings({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs",
        STACKED,
        className,
      )}
    >
      {children}
    </span>
  );
}

/**
 * What a session is at: waiting for an approval, or running (what it does stands under its title);
 * idle, when it last did something.
 */
function SessionState({ session, className }: { session: TaskSessionInfo; className?: string }) {
  if (!isActive(session)) {
    return (
      <span className={cn("text-muted-foreground", className)}>
        {formatRelativeShort(session.lastActiveAt)}
      </span>
    );
  }
  return (
    <StateMark status={waitsForAnswer(session) ? "pending" : "running"} className={className} />
  );
}

/** Whether a call of the session waits for its approval. */
const waitsForAnswer = (session: TaskSessionInfo): boolean =>
  session.processes.some((p) => p.status === "pending");

/** Stops what a session does now; the conversation stays. */
function useStopSession(session: TaskSessionInfo, onRefresh: () => void) {
  const [stopping, setStopping] = useState(false);
  const stop = async () => {
    if (stopping) return;
    setStopping(true);
    try {
      if (session.status !== "idle") await abortSession(session.sessionId);
      else
        await Promise.all(
          atWork(session).map((p) => signalTaskProcess(session.sessionId, p.id, "SIGTERM")),
        );
    } catch (err) {
      toastApiError(err, { text: S.tasks.stopFailed(apiErrorText(err)) });
    } finally {
      setStopping(false);
      onRefresh();
    }
  };
  return { stopping, stop };
}

/** What Stop ends, in its own words: the reply, or between two replies what works on behind it. */
function stopWord(session: TaskSessionInfo): string {
  const words = S.tasks;
  if (session.status !== "idle") return words.stop;
  const left = atWork(session);
  const commands = left.filter((p) => p.kind === "background").length;
  if (commands === left.length) return words.stopCommands(commands);
  return commands === 0 ? words.stopSubagents(left.length) : words.stopAll;
}

function StopButton({
  word,
  title,
  stopping,
  onStop,
  className,
  "data-testid": testId = "task-stop",
}: {
  word: string;
  title: string;
  stopping: boolean;
  onStop: () => void;
  className?: string;
  "data-testid"?: string;
}) {
  return (
    <Button
      variant="outline"
      size="sm"
      data-testid={testId}
      aria-label={S.tasks.stopNamed(word, title)}
      aria-busy={stopping || undefined}
      className={className}
      onClick={(event) => {
        event.stopPropagation();
        onStop();
      }}
    >
      {stopping && <Spinner data-icon="inline-start" />}
      {word}
    </Button>
  );
}

/** The table's last cell: Stop, where something runs. A stacked row has it beside its figures. */
function StopCell({ children }: { children?: ReactNode }) {
  if (useContext(Kind) === "idle") return null;
  return <TableCell className={cn("w-32 text-end", WIDE)}>{children}</TableCell>;
}

/**
 * A state as the kit's Status with its mark at the text's own scale (14px beside 12–14px words;
 * the kit's default 16px mark stood taller than the row's figures). In a table cell it is a
 * block (`flex`): as an inline box it sat on the cell's baseline, a pixel and a half above the
 * figures' centre line.
 */
function StateMark({
  status,
  className,
}: {
  status: TaskSessionInfo["status"] | TaskProcessInfo["status"];
  className?: string;
}) {
  return (
    <Status status={runStatus(status)} className={className}>
      <StatusIcon className="size-3.5" />
      <StatusLabel>{statusWord(status)}</StatusLabel>
    </Status>
  );
}

/** The card footer that loads more idle sessions, or puts the extra ones away again. */
function IdleMore({
  remainingIdleCount,
  canCollapseIdle,
  loadingMore,
  onExpandIdle,
  onCollapseIdle,
}: {
  remainingIdleCount: number;
  canCollapseIdle: boolean;
  loadingMore: boolean;
  onExpandIdle: () => void;
  onCollapseIdle: () => void;
}) {
  const words = S.tasks;
  if (remainingIdleCount <= 0 && !canCollapseIdle) return null;
  return (
    <CardFooter className="flex flex-wrap gap-2">
      {remainingIdleCount > 0 && (
        <Button
          variant="ghost"
          size="sm"
          data-testid="expand-idle-sessions"
          disabled={loadingMore}
          onClick={onExpandIdle}
        >
          {loadingMore && <Spinner />}
          {words.showMoreIdle}
        </Button>
      )}
      {canCollapseIdle && (
        <Button
          variant="ghost"
          size="sm"
          data-testid="collapse-idle-sessions"
          disabled={loadingMore}
          onClick={onCollapseIdle}
        >
          {words.showLessIdle}
        </Button>
      )}
    </CardFooter>
  );
}

/** Whether another page of the same app stands beside this one. */
const sameApp = (apps: readonly TaskAppInfo[], app: TaskAppInfo): boolean =>
  apps.some(
    (other) =>
      other.pageId !== app.pageId &&
      other.workbenchName === app.workbenchName &&
      other.projectId === app.projectId &&
      other.agentId === app.agentId,
  );

/**
 * One user's card of the tree view: its apps and its direct sessions, each a group row
 * that folds the sessions under it.
 */
function UserCard({
  user,
  sort,
  onSort,
  onRefresh,
  footer,
}: {
  user: TaskUserInfo;
  sort: SortState;
  onSort: (key: SortKey) => void;
  onRefresh: () => void;
  footer: ReactNode;
}) {
  const words = S.tasks;
  const sessionCount =
    user.apps.reduce((n, app) => n + app.sessions.length, 0) + user.sessions.length;
  const sorted = (sessions: readonly TaskSessionInfo[]) =>
    [...sessions].sort((a, b) => compareSessionsBySort(a, b, sort));
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserIcon className="size-4 text-muted-foreground" />
          <span>{user.userId}</span>
        </CardTitle>
        <CardDescription>{words.userSessions(sessionCount)}</CardDescription>
      </CardHeader>
      <CardContent>
        <Table className="@max-4xl/page-frame:table-fixed">
          <SessionTableHeader sort={sort} onSort={onSort} />
          <TableBody>
            {user.apps.map((app) => (
              <SessionGroup
                key={`${app.projectId}/${app.agentId}/${app.pageId}`}
                icon={AppWindowIcon}
                title={app.workbenchName}
                meta={words.appMeta(app.projectName ?? app.projectId, app.agentName)}
                inApp
                // Two pages of one app share its name, Project and Agent: the page tells them apart.
                {...(sameApp(user.apps, app) ? { id: app.pageId } : {})}
                tokens={app.tokens}
                sessions={sorted(app.sessions)}
                onRefresh={onRefresh}
              />
            ))}
            {user.sessions.length > 0 && (
              <SessionGroup
                icon={MessagesSquareIcon}
                title={words.directSessions}
                tokens={sumSessionTokens(user.sessions)}
                sessions={sorted(user.sessions)}
                onRefresh={onRefresh}
              />
            )}
          </TableBody>
        </Table>
      </CardContent>
      {footer}
    </Card>
  );
}

/**
 * A group row (an app, or the direct sessions) and, while open, the sessions under it. The whole
 * row folds the group and takes the hover; the button in it is its keyboard handle.
 */
function SessionGroup({
  icon: Icon,
  title,
  meta,
  id,
  inApp = false,
  tokens,
  sessions,
  onRefresh,
}: {
  icon: LucideIcon;
  title: string;
  meta?: string;
  /** An app's group: its meta names the Agent, so its rows do not repeat it. */
  inApp?: boolean;
  /** What tells this group from another of the same title and meta (an app's page). */
  id?: string;
  tokens: TaskTokens;
  sessions: readonly TaskSessionInfo[];
  onRefresh: () => void;
}) {
  // Folded where nothing runs, as the page opens; after that it is the person's own.
  const [open, setOpen] = useState(() => sessions.some(isActive));
  const words = S.tasks;
  const resources = sumSessionResources(sessions);
  return (
    <>
      <TableRow
        data-testid="task-group-row"
        className="cursor-pointer"
        onClick={() => setOpen((prev) => !prev)}
      >
        <TableCell className="whitespace-normal">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <Button
              variant="ghost"
              size="sm"
              aria-expanded={open}
              onClick={(event) => {
                event.stopPropagation();
                setOpen((prev) => !prev);
              }}
              className="-mx-2 max-w-full min-w-0 hover:bg-transparent aria-expanded:bg-transparent"
            >
              <ChevronRightIcon
                data-icon="inline-start"
                className={cn("motion-chevron text-muted-foreground", open && "rotate-90")}
              />
              <Icon className="text-muted-foreground" />
              <span className="truncate font-medium">{title}</span>
            </Button>
            <span className={cn("shrink-0 text-xs text-muted-foreground", STACKED, "ms-auto")}>
              {words.userSessions(sessions.length)}
            </span>
            {(meta !== undefined || id !== undefined) && (
              <span className="flex min-w-0 items-center gap-x-2 text-xs text-muted-foreground @max-4xl/page-frame:basis-full @max-4xl/page-frame:ps-6">
                {meta !== undefined && <Truncate className="min-w-0">{meta}</Truncate>}
                {id !== undefined && <span className="shrink-0">{id}</span>}
              </span>
            )}
          </div>
          <UsageLine
            className="mt-1 ps-6"
            tokens={formatTokens(tokens.total)}
            cpu={formatCpu(resources.cpu, words.unmeasured)}
            memory={formatMemory(resources.memory, formatBytes, words.unmeasured)}
          />
        </TableCell>
        <TableCell className={cn("text-muted-foreground", WIDE)}>
          {words.userSessions(sessions.length)}
        </TableCell>
        <TableCell className={cn("text-end tabular-nums", WIDE)}>
          {formatTokens(tokens.total)}
        </TableCell>
        <UsageCells cpu={resources.cpu} memory={resources.memory} />
        <StopCell />
      </TableRow>
      {open &&
        sessions.map((session) => (
          <SessionRows
            key={session.sessionId}
            session={session}
            onRefresh={onRefresh}
            showAgent={!inApp}
          />
        ))}
    </>
  );
}

/**
 * What opened a Session, in words, or null: the CLI (`cli`), or in the flat list the app whose page
 * did. A person's own chat is the usual case, and says nothing. A raw source id is never shown: inside an app's group the header
 * is the page, and any other kind says nothing a reader can use.
 */
function originWords(
  source: string,
  appNames: ReadonlyMap<string, string> | undefined,
): string | null {
  if (source === "cli") return S.tasks.fromCli;
  const app = appNames?.get(source);
  return app === undefined ? null : S.tasks.fromApp(app);
}

/**
 * One session's row and, while unfolded, its processes' rows.
 * - Clicking or focusing the row selects it. Only a click on one that waits for an approval also
 *   opens it, at the question.
 * - The open button after the title, Enter on the row, or 「打开会话」 in the context menu opens
 *   `/chat/<sessionId>` in this window; the menu also opens it in a new tab.
 * - Right-click, Shift+F10, the ContextMenu key or a long press opens the session's menu.
 * - A session with processes leads with a toggle (or Right / Left on the row) that folds them in
 *   and out.
 */
function SessionRows({
  session,
  onRefresh,
  showAgent = true,
  appNames,
}: {
  session: TaskSessionInfo;
  onRefresh: () => void;
  /** Off inside an app's group: its header already names the Agent. */
  showAgent?: boolean;
  /** The flat list's page ids → app names: with no group header, the row says which app opened it. */
  appNames?: ReadonlyMap<string, string>;
}) {
  const [open, setOpen] = useState(false);
  // Kill & archive cannot be taken back (its processes stop, a reply is cut off): it confirms first.
  const [confirmKill, setConfirmKill] = useState(false);
  const longPress = useLongPressGuard();
  const row = useHandsFocusOn();
  const words = S.tasks;
  const { selected, select } = useContext(Selection);
  const rowKey = `session:${session.sessionId}`;
  const isSelected = selected === rowKey;
  const hasProcesses = session.processes.length > 0;
  const working = atWork(session).length;
  const active = isActive(session);
  const agentNamed = useContext(AgentsDiffer) && showAgent;
  const { stopping, stop } = useStopSession(session, onRefresh);
  const sessionTitle = session.title ?? words.untitledSession;
  const origin = showAgent ? originWords(session.source, appNames) : null;
  const stopProps = active
    ? { word: stopWord(session), title: sessionTitle, stopping, onStop: () => void stop() }
    : null;
  const waits = waitsForAnswer(session);
  // One that waits opens at its question, wherever its transcript was left.
  const sessionPath = `/chat/${encodeURIComponent(session.sessionId)}${waits ? "#question" : ""}`;
  const openSession = () => navigate(sessionPath);

  const setProcessesOpen = (next: boolean) => {
    if (next && !open) onRefresh();
    setOpen(next);
  };
  const toggleProcesses = () => setProcessesOpen(!open);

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
    <>
      <ContextMenu onOpenChange={longPress.onOpenChange}>
        <ContextMenuTrigger
          ref={row}
          render={<TableRow />}
          // The row is the keyboard stop: focus selects it, Enter opens it, Shift+F10 its menu.
          tabIndex={0}
          data-task-row=""
          data-testid="task-session-row"
          data-session-id={session.sessionId}
          aria-current={isSelected || undefined}
          data-state={isSelected ? "selected" : undefined}
          className={cn("group/row", waits ? "cursor-pointer" : "cursor-default")}
          onFocus={(e) => {
            if (e.target === e.currentTarget) select(rowKey);
          }}
          onClick={() => {
            if (longPress.consumed()) return;
            select(rowKey);
            if (waits) openSession();
          }}
          onKeyDown={(e) => {
            if (e.defaultPrevented) return;
            handleRowKeys(e, {
              open: openSession,
              ...(hasProcesses ? { expand: setProcessesOpen } : {}),
            });
          }}
        >
          <TableCell className="whitespace-normal">
            {/* Two columns: the toggle, then the title with its lines under it. The toggle and
                the title share the first row and centre on it, so the chevron sits on the
                title's own line. */}
            <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1">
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
                        onClick={(event) => {
                          event.stopPropagation();
                          select(rowKey);
                          toggleProcesses();
                        }}
                        className="text-muted-foreground"
                      />
                    }
                  >
                    <ChevronRightIcon className={cn("motion-chevron", open && "rotate-90")} />
                  </TooltipTrigger>
                  <TooltipContent>{words.toggleProcesses}</TooltipContent>
                </Tooltip>
              ) : (
                <span aria-hidden className="size-6 shrink-0" />
              )}
              <div className="flex min-w-0 items-center gap-2">
                {/* Whole at every width: on a phone it goes on in a second line. */}
                <span className="min-w-0 font-medium wrap-anywhere text-foreground">
                  {sessionTitle}
                </span>
                <OpenRowAction label={words.openSession} shown={isSelected} onOpen={openSession} />
              </div>
              <SessionFacts
                activity={active ? activityOf(session) : null}
                processes={working > 1 && words.processCount(working)}
                names={[agentNamed && session.agentName, origin]}
              />
              <RowReadings className="col-start-2">
                <SessionState session={session} className="text-xs" />
                <UsageLine
                  tokens={formatTokens(session.tokens.total)}
                  cpu={formatCpu(session.cpu, words.unmeasured)}
                  memory={formatMemory(session.memory, formatBytes, words.unmeasured)}
                />
                {stopProps !== null && (
                  <StopButton {...stopProps} data-testid="task-stop-stacked" className="ms-auto" />
                )}
              </RowReadings>
            </div>
          </TableCell>
          {/* The status in the figures' own size, so its word sits on their line. */}
          <TableCell className={WIDE}>
            <SessionState session={session} className="flex text-sm" />
          </TableCell>
          <TableCell className={cn("text-end tabular-nums", WIDE)}>
            {formatTokens(session.tokens.total)}
          </TableCell>
          <UsageCells cpu={session.cpu} memory={session.memory} />
          <StopCell>{stopProps !== null && <StopButton {...stopProps} />}</StopCell>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem hotkey="o" onClick={openSession}>
            {words.openSession}
          </ContextMenuItem>
          <ContextMenuItem
            hotkey="w"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.open(sessionPath, "_blank", "noopener,noreferrer");
              }
            }}
          >
            {words.openInNewTab}
          </ContextMenuItem>
          {hasProcesses && (
            <ContextMenuItem hotkey="p" onClick={toggleProcesses}>
              {open ? words.collapseProcesses : words.expandProcesses}
            </ContextMenuItem>
          )}
          {active && (
            <ContextMenuItem hotkey="s" onClick={() => void stop()}>
              {stopWord(session)}
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          <ContextMenuItem
            hotkey="c"
            onClick={() =>
              void copyText(session.sessionId, words.copiedSessionId, words.copyFailed)
            }
          >
            {words.copySessionId}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            hotkey="backspace"
            variant="destructive"
            onClick={() => setConfirmKill(true)}
          >
            {words.killSession}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <AlertDialog open={confirmKill} onOpenChange={setConfirmKill}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{words.killSessionConfirmTitle(sessionTitle)}</AlertDialogTitle>
            <AlertDialogDescription>{words.killSessionConfirmBody(working)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{words.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmKill(false);
                handleKillSession();
              }}
            >
              {words.killSessionConfirmAction}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {open &&
        session.processes.map((process) => (
          <ProcessRow
            key={process.id}
            sessionId={session.sessionId}
            process={process}
            onRefresh={onRefresh}
          />
        ))}
    </>
  );
}

/** What a running session is at, for the line under its title: always something, so no row changes height. */
function activityOf(session: TaskSessionInfo): string {
  const words = S.tasks;
  const current =
    session.processes.find((p) => p.status === "pending") ??
    session.processes.findLast((p) => p.status === "running");
  if (current === undefined)
    return session.status === "compacting" ? words.compactingNow : words.replyingNow;
  const { label, code } = formatProcessDisplay(current, words);
  return `${label} ${code}`;
}

/**
 * The lines under a session's title: only what differs from row to row. The first says what it does
 * now and how many processes it has, which change while one looks; the second its Agent and where it
 * comes from, which don't. So a row keeps its height whatever it does, and no Stop button moves. In
 * the first the activity ends in "…" when it is longer than the room beside the number.
 */
function SessionFacts({
  activity,
  processes,
  names,
}: {
  activity: string | null;
  processes: string | false;
  names: readonly (string | false | null)[];
}) {
  const shown = names.filter((name): name is string => typeof name === "string");
  if (activity === null && processes === false && shown.length === 0) return null;
  return (
    <span
      data-testid="task-facts"
      className="col-start-2 grid min-w-0 text-xs text-muted-foreground"
    >
      {(activity !== null || processes !== false) && (
        <span className="flex min-w-0 gap-x-3">
          {activity !== null && (
            <Truncate data-testid="task-doing" className="min-w-0">
              {activity}
            </Truncate>
          )}
          {processes !== false && <span className="shrink-0">{processes}</span>}
        </span>
      )}
      {shown.length > 0 && (
        <span className="flex min-w-0 gap-x-3">
          {shown.map((name) => (
            <Truncate key={name} className="max-w-48 min-w-0">
              {name}
            </Truncate>
          ))}
        </span>
      )}
    </span>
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

/**
 * One process under its session: what it is, its command (cut to one line, the whole of it a
 * hover away), and its figures in the session table's columns. A click or focus selects it; a
 * sub-agent's process opens that sub-agent's session only through its open button, Enter or its
 * menu; every process has a menu of signals and copies.
 */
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
  // SIGKILL leaves the process no chance to save or clean up, and cannot be undone: it confirms first.
  const [confirmKill, setConfirmKill] = useState(false);
  const { selected, select } = useContext(Selection);
  const rowKey = `process:${sessionId}/${process.id}`;
  const isSelected = selected === rowKey;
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
  const openSubagentSession =
    subagentSessionPath !== null ? () => navigate(subagentSessionPath) : null;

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
    <>
      <ContextMenu onOpenChange={longPress.onOpenChange}>
        <ContextMenuTrigger
          render={<TableRow />}
          // A process row is a stop of its own, so its menu opens from the keyboard (Shift+F10).
          tabIndex={0}
          aria-label={fullTitle}
          data-task-row=""
          aria-current={isSelected || undefined}
          data-state={isSelected ? "selected" : undefined}
          data-testid="task-process-row"
          data-process-id={process.id}
          data-subagent-session-id={subagentSessionId ?? undefined}
          className="group/row cursor-default"
          onFocus={(e) => {
            if (e.target === e.currentTarget) select(rowKey);
          }}
          onClick={() => {
            if (longPress.consumed()) return;
            select(rowKey);
          }}
          onKeyDown={(e) => {
            if (e.defaultPrevented) return;
            handleRowKeys(e, openSubagentSession !== null ? { open: openSubagentSession } : {});
          }}
        >
          <TableCell className="whitespace-normal">
            {/* Wide, one line: what it is, its target or command, its pid. A target with no space
                (a path) is cut in the middle, so its file name stays; a command is cut at its end,
                as the kit's TraceTarget cuts one, so its program and first arguments stay. Stacked, the command takes a line of its own and
                the pid drops under it: the command is what the row is for, so it is set at the
                figures' 14px and the words around it at 12px. */}
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 ps-8 @4xl/page-frame:flex-nowrap">
              <span className="shrink-0 text-xs font-medium text-muted-foreground">
                {display.label}
              </span>
              {openSubagentSession !== null && (
                <OpenRowAction
                  label={words.openSession}
                  shown={isSelected}
                  onOpen={openSubagentSession}
                  className="@4xl/page-frame:order-last"
                />
              )}
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span className="flex min-w-0 items-center gap-2 @max-4xl/page-frame:basis-full" />
                  }
                >
                  <code className="flex min-w-0 font-mono text-sm text-foreground">
                    <Truncate position={/\s/.test(display.code.trim()) ? "end" : "middle"}>
                      {display.code}
                    </Truncate>
                  </code>
                  {display.subtitle !== undefined && (
                    <span className="min-w-0 shrink-[2] truncate text-xs text-muted-foreground @max-4xl/page-frame:hidden">
                      {display.subtitle}
                    </span>
                  )}
                </TooltipTrigger>
                <TooltipContent className="max-w-md break-all">
                  {fullTitle}
                  {process.pid !== null && ` (${words.pid(process.pid)})`}
                </TooltipContent>
              </Tooltip>
            </div>
            <RowReadings className="mt-1 ps-8">
              <StateMark status={process.status} className="text-xs" />
              <UsageLine
                tokens={words.unmeasured}
                cpu={formatCpu(process.cpu, words.unmeasured)}
                memory={formatMemory(process.memory, formatBytes, words.unmeasured)}
              />
            </RowReadings>
          </TableCell>
          <TableCell className={WIDE}>
            <StateMark status={process.status} className="flex text-sm" />
          </TableCell>
          <TableCell className={cn("text-end text-muted-foreground", WIDE)}>
            {words.unmeasured}
          </TableCell>
          <UsageCells cpu={process.cpu} memory={process.memory} />
          {/* Its session's row has the Stop for all of them; ending one alone is in the menu. */}
          <StopCell />
        </ContextMenuTrigger>
        <ContextMenuContent>
          {subagentSessionPath !== null && (
            <>
              <ContextMenuItem hotkey="o" onClick={() => openSubagentSession?.()}>
                {words.openSession}
              </ContextMenuItem>
              <ContextMenuItem
                hotkey="w"
                onClick={() => {
                  if (typeof window !== "undefined") {
                    window.open(subagentSessionPath, "_blank", "noopener,noreferrer");
                  }
                }}
              >
                {words.openInNewTab}
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          <ContextMenuItem
            hotkey="c"
            onClick={() =>
              void copyText(display.code, words.copiedProcessCommand, words.copyFailed)
            }
          >
            {words.copyProcessCommand}
          </ContextMenuItem>
          {process.pid !== null && (
            <ContextMenuItem
              hotkey="p"
              onClick={() =>
                void copyText(String(process.pid), words.copiedProcessPid, words.copyFailed)
              }
            >
              {words.copyProcessPid}
            </ContextMenuItem>
          )}
          <ContextMenuSeparator />
          {process.status !== "exited" ? (
            <>
              <ContextMenuItem hotkey="i" onClick={() => sendSignal("SIGINT")}>
                {words.signalSigint}
              </ContextMenuItem>
              <ContextMenuItem hotkey="h" onClick={() => sendSignal("SIGHUP")}>
                {words.signalSighup}
              </ContextMenuItem>
              <ContextMenuItem hotkey="x" onClick={() => sendSignal("SIGTERM")}>
                {words.signalSigterm}
              </ContextMenuItem>
              {/* The one that asks first. */}
              <ContextMenuItem
                hotkey="backspace"
                variant="destructive"
                onClick={() => setConfirmKill(true)}
              >
                {words.signalSigkill}
              </ContextMenuItem>
            </>
          ) : (
            <ContextMenuItem hotkey="x" onClick={() => sendSignal("SIGTERM", true)}>
              {words.removeExitedProcess}
            </ContextMenuItem>
          )}
        </ContextMenuContent>
      </ContextMenu>
      <AlertDialog open={confirmKill} onOpenChange={setConfirmKill}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{words.sigkillConfirmTitle(display.code)}</AlertDialogTitle>
            <AlertDialogDescription>{words.sigkillConfirmBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{words.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setConfirmKill(false);
                sendSignal("SIGKILL");
              }}
            >
              {words.sigkillConfirmAction}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
