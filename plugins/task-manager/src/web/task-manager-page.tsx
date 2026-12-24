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
 * calls and background commands. A status reads as words beside its icon, never as a pill.
 *
 * The tree is read again whenever the user event stream announces a change, every 2.5 s while a
 * session runs, and on the header's refresh button; a refresh keeps the selection, the expanded
 * rows and the scroll position, since it only replaces the data under the same rows.
 *
 * CPU and memory are sampled only while an administrator has turned collection on (the plugin's
 * setting, off by default; `systemUsage` in the answer). While it is off the two columns are not
 * drawn, and a card under the summary has an administrator's switch; a member is told who has it.
 * While it is on, stopping it is in the header's "…" menu.
 *
 * Composition (the kit's dashboard block): PageHeader with a Segmented view switch and the
 * refresh button, a StatGroup of outline Stats for the machine, and a Card per table: a Table
 * with sortable heads, Status in the status column, ContextMenus on the rows, and a CardFooter
 * for more idle sessions.
 *
 * The table answers the width the page is given, not the window's (`@container/main`): under
 * 42rem — a phone, or a tablet with the navigation open — the status and figure columns fold into
 * each row (STACKED / WIDE below), so nothing the row is for is ever off-screen.
 */
import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  Alert,
  AlertDescription,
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
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderMore,
  PageHeaderTitle,
  InfoPopover,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatValue,
  Status,
  StatusIcon,
  StatusLabel,
  Switch,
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
import { getTaskTree, killTaskSession, setSystemUsage, signalTaskProcess } from "./api";
import { S } from "./strings";
import { formatCost, formatCpu, formatMemory, formatTokens, touchesTaskTree } from "./task-format";

/** Shown only while the page is narrower than the table's columns need (stacked rows). */
const STACKED = "@2xl/main:hidden";
/** Shown only while the page holds the table's columns. */
const WIDE = "@max-2xl/main:hidden";

/** The summary row: four tiles while each has 9rem, fewer columns under that. */
const STAT_GROUP = { "--stat-min": "9rem" } as CSSProperties;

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
      className={cn(
        "inline-flex shrink-0 transition-opacity duration-(--duration-state) group-hover/row:opacity-100 group-focus-within/row:opacity-100 [@media(hover:none)]:opacity-100",
        shown ? "opacity-100" : "opacity-0",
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
/** How long the control an address named stays ringed. */
const LIT_MS = 1600;

/**
 * Whether the server collects CPU and memory, and an administrator's way to change it. It is the
 * plugin's own setting, so wherever else its options are drawn, the same value stands. There is one
 * control at a time: a card that says what it does while collection is off, and an entry of the
 * header's "…" menu while it is on, when the figures themselves say it. The focus goes from the one
 * to the other as they change places, and `/tasks#collect` lands on the one that is there.
 */
function useCollecting(
  usage: TaskSystemUsage | undefined,
  /** Reads the page again; resolves with its answer on screen. */
  refresh: () => Promise<void>,
) {
  /** The value being written, until the page's own answer has it. */
  const [writing, setWriting] = useState<boolean | null>(null);
  const card = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  /** The control that was pressed goes as its answer comes, with the focus in it. */
  const moved = useRef(false);
  const landed = useRef<unknown>(null);
  const collecting = usage?.collecting;
  const canChange = usage?.canChange === true;

  const control = () =>
    card.current?.querySelector<HTMLElement>('[role="switch"]') ??
    header.current?.querySelector<HTMLElement>(
      '[data-slot="page-header-actions"] [aria-haspopup="dialog"]',
    ) ??
    null;

  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    if (document.activeElement === null || document.activeElement === document.body) {
      // The card may be below what is on screen; the header's menu needs no scrolling to.
      control()?.focus({ preventScroll: card.current === null });
    }
  }, [collecting]);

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
    const at = control();
    if (at === null) return;
    const lit = card.current ?? at;
    lit.scrollIntoView({ block: "nearest" });
    at.focus({ preventScroll: true });
    lit.setAttribute("data-highlight", "");
    const unlit = window.setTimeout(() => lit.removeAttribute("data-highlight"), LIT_MS);
    return () => {
      clearTimeout(unlit);
      lit.removeAttribute("data-highlight");
    };
  }, [canChange, hash]);

  const write = async (collect: boolean) => {
    if (writing !== null) return;
    setWriting(collect);
    moved.current = true;
    try {
      await setSystemUsage(collect);
      await refresh();
    } catch (err) {
      moved.current = false;
      toastApiError(err, { text: S.tasks.usageFailed(collect, apiErrorText(err)) });
    } finally {
      setWriting(null);
    }
  };
  return { card, header, on: writing ?? collecting, write };
}

/** While CPU and memory are not collected: an administrator's switch, a member's note. */
function UsageOffCard({
  canChange,
  on,
  onChange,
  ref,
}: {
  canChange: boolean;
  /** The new value at once, while it is being written; it goes back when that is refused. */
  on: boolean;
  /** Absent while only the card's place is kept, as the page loads. */
  onChange?: (collect: boolean) => void;
  ref?: Ref<HTMLDivElement>;
}) {
  const words = S.tasks;
  const id = useId();
  if (!canChange) {
    return (
      <Alert>
        <AlertDescription>{words.usageOffMember}</AlertDescription>
      </Alert>
    );
  }
  return (
    <Item
      ref={ref}
      variant="outline"
      size="sm"
      className="flex-nowrap data-highlight:ring-2 data-highlight:ring-ring"
    >
      <ItemContent>
        <ItemTitle id={`${id}-name`}>{words.usage}</ItemTitle>
        <ItemDescription id={`${id}-info`} className="line-clamp-none">
          {words.usageInfo}
        </ItemDescription>
      </ItemContent>
      <ItemActions>
        <Switch
          checked={on}
          aria-labelledby={`${id}-name`}
          aria-describedby={`${id}-info`}
          onCheckedChange={onChange}
        />
      </ItemActions>
    </Item>
  );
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

/** Short tail of a session id (`session-2026-11-25-16-15-22-9efce196` → `9efce196`). */
/**
 * Counted phrases ('2 个应用', '1 idle') joined by a separator, each phrase unbroken: a line
 * may break only between phrases, never between a count's measure word and its noun.
 */
function Phrases({ parts, sep }: { parts: readonly string[]; sep: string }) {
  // A separator's trailing space (en ', ') stays outside the unbroken spans, as the break point;
  // after zh '，' the line may break on its own.
  const mark = sep.trimEnd();
  const gap = sep.slice(mark.length);
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {i > 0 && gap}
          <span className="whitespace-nowrap">
            {part}
            {i < parts.length - 1 && mark}
          </span>
        </Fragment>
      ))}
    </>
  );
}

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
  if (status === "compacting") return words.compacting;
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
  onStopCollecting,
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
  /** Turns the collection of CPU and memory off; null while it is off, and for a member. */
  onStopCollecting: (() => void) | null;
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
            <InfoPopover subject={words.title}>{words.info}</InfoPopover>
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
          {onStopCollecting !== null && (
            <PageHeaderMore>
              <Button size="sm" variant="outline" onClick={onStopCollecting}>
                <GaugeIcon />
                {words.usageStop}
              </Button>
            </PageHeaderMore>
          )}
        </PageHeaderActions>
      </PageHeader>
    </>
  );
}

/** The counts that decide how the page wraps, and whether the usage card stands (0 none, 1 to a member, 2 to an administrator). */
interface Counts {
  users: number;
  apps: number;
  running: number;
  shownIdle: number;
  idle: number;
  processes: number;
  requests: number;
  notice: number;
}

/** A first visit: collection is off until somebody turns it on. */
const USUAL: Counts = {
  users: 1,
  apps: 0,
  running: 0,
  shownIdle: 5,
  idle: 5,
  processes: 0,
  requests: 10,
  notice: 2,
};

function countTree(tree: TaskTreeResponse): Counts {
  const shown = tree.users.flatMap((u) => [...u.apps.flatMap((a) => a.sessions), ...u.sessions]);
  const running = shown.filter((s) => s.status !== "idle").length;
  const shownIdle = shown.length - running;
  const usage = tree.systemUsage;
  return {
    users: tree.users.length,
    apps: tree.users.reduce((n, u) => n + u.apps.length, 0),
    running,
    shownIdle,
    idle: tree.idleTotal ?? shownIdle,
    processes: shown.reduce((n, s) => n + s.processes.length, 0),
    requests: tree.tokens.requests,
    notice: (usage?.collecting ?? true) ? 0 : usage?.canChange === true ? 2 : 1,
  };
}

/** This browser's last counts: the places kept while the page loads are as large as what stood there then. */
const LAST_COUNTS_KEY = "penguin_tasks_counts";
function lastCounts(): Counts {
  const counts = { ...USUAL };
  try {
    const kept = JSON.parse(localStorage.getItem(LAST_COUNTS_KEY) ?? "{}") as Partial<Counts>;
    for (const key of Object.keys(counts) as Array<keyof Counts>) {
      const value = kept[key];
      if (typeof value === "number" && Number.isFinite(value)) counts[key] = value;
    }
  } catch {
    // Nothing readable was kept: the usual counts.
  }
  return counts;
}

/** The machine's readings, as the dashboard block's row of stats; before the first answer, their places. */
function Readings({ tree, counts }: { tree: TaskTreeResponse | null; counts: Counts }) {
  const formatMoney = useFormatMoney();
  const words = S.tasks;
  const { users, apps, running, shownIdle, idle, processes, requests } = counts;
  const tiles = [
    <Stat key="machine" variant="outline">
      <StatLabel>{words.machine}</StatLabel>
      {/* A name among figures: the UI face, cut with its whole text a hover away. */}
      <StatValue className="min-w-0">
        <Truncate>{tree?.machine ?? "0"}</Truncate>
      </StatValue>
      <StatDescription>
        <Phrases parts={words.machineSummary(users, apps)} sep={words.listSep} />
      </StatDescription>
    </Stat>,
    <Stat key="tokens" variant="outline">
      <StatLabel>{words.totalTokens}</StatLabel>
      <StatValue className="tabular-nums">{formatTokens(tree?.tokens.total ?? 0)}</StatValue>
      <StatDescription>{words.requestCount(requests)}</StatDescription>
    </Stat>,
    <Stat key="cost" variant="outline">
      <StatLabel>{words.totalCost}</StatLabel>
      <StatValue className="tabular-nums">
        {formatCost(tree?.tokens.cost ?? null, formatMoney, words.unmeasured)}
      </StatValue>
    </Stat>,
    <Stat key="sessions" variant="outline">
      <StatLabel>{words.sessionCount}</StatLabel>
      <StatValue className="tabular-nums">{running + idle}</StatValue>
      <StatDescription className="flex flex-wrap gap-x-3 gap-y-1">
        <span>
          <Phrases parts={words.sessionBreakdown(running, shownIdle, idle)} sep={words.listSep} />
        </span>
        <span className="whitespace-nowrap">{words.processCount(processes)}</span>
      </StatDescription>
    </Stat>,
  ];
  return (
    <StatGroup columns={4} style={STAT_GROUP} aria-busy={tree === null || undefined}>
      {tree === null
        ? tiles.map((tile) => (
            <Skeleton key={tile.key} className="rounded-xl">
              {tile}
            </Skeleton>
          ))
        : tiles}
    </StatGroup>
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

  const manualRefresh = useCallback(() => {
    setRefreshing(true);
    const started = Date.now();
    void refresh().then(() => {
      const rest = Math.max(0, MIN_REFRESH_BUSY_MS - (Date.now() - started));
      setTimeout(() => setRefreshing(false), rest);
    });
  }, [refresh]);

  const [before] = useState(lastCounts);
  useEffect(() => {
    if (tree === null) return;
    try {
      localStorage.setItem(LAST_COUNTS_KEY, JSON.stringify(countTree(tree)));
    } catch {
      // Storage is full or shut: the next visit keeps the usual places.
    }
  }, [tree]);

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
      onStopCollecting={
        usage?.collecting === true && usage.canChange ? () => void collecting.write(false) : null
      }
    />
  );
  // The dashboard block's frame: the page scrolls, and its rows answer the width it is given.
  const frame =
    "@container/main flex h-full flex-col gap-4 overflow-y-auto p-4 outline-none *:shrink-0 md:gap-6 lg:p-6";

  // One frame, whatever stands in it: a header that was drawn anew as the first data came would close
  // its open menu and lose the focus.
  const page = (content: ReactNode, usageShown: boolean) => (
    <Selection.Provider value={{ selected, select: setSelected }}>
      <UsageShown.Provider value={usageShown}>
        <div
          ref={scroller}
          tabIndex={-1}
          data-pane-scroller
          className={frame}
          data-task-rows={tree === null ? undefined : ""}
        >
          {header}
          {content}
        </div>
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
          <Readings tree={null} counts={before} />
          {before.notice > 0 && (
            <Skeleton className="rounded-lg">
              <UsageOffCard canChange={before.notice === 2} on={false} />
            </Skeleton>
          )}
          <Skeleton className="h-64 rounded-xl" />
        </>
      ),
      true,
    );
  }

  const allShownSessions = tree.users
    .flatMap((u) => [...u.apps.flatMap((a) => a.sessions), ...u.sessions])
    .sort((a, b) => compareSessionsBySort(a, b, sort));
  /** The flat list has no app header: a page's Session says which app opened it. */
  const appNames = new Map(
    tree.users.flatMap((u) => u.apps.map((a) => [a.pageId, a.workbenchName] as const)),
  );
  const shownIdleCount = allShownSessions.filter((s) => s.status === "idle").length;
  const idleTotal = tree.idleTotal ?? shownIdleCount;
  const remainingIdleCount = Math.max(0, idleTotal - shownIdleCount);
  const canCollapseIdle = idleLimit > DEFAULT_IDLE_LIMIT && shownIdleCount > DEFAULT_IDLE_LIMIT;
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

  return page(
    <>
      <Readings tree={tree} counts={countTree(tree)} />
      {usage?.collecting === false && (
        <UsageOffCard
          ref={collecting.card}
          canChange={usage.canChange}
          on={collecting.on === true}
          onChange={(collect) => void collecting.write(collect)}
        />
      )}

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
        // The Sessions stat above already counts them, so the table's card has no header.
        <Card>
          <CardContent>
            <Table className="@max-2xl/main:table-fixed">
              <SessionTableHeader sort={sort} onSort={handleSort} />
              <TableBody>
                {allShownSessions.map((session) => (
                  <SessionRows
                    key={session.sessionId}
                    session={session}
                    onRefresh={retry}
                    appNames={appNames}
                  />
                ))}
              </TableBody>
            </Table>
          </CardContent>
          {idleMore}
        </Card>
      ) : (
        tree.users.map((user, index) => (
          <UserCard
            key={user.userId}
            machine={tree.machine}
            user={user}
            sort={sort}
            onSort={handleSort}
            onRefresh={retry}
            footer={index === tree.users.length - 1 ? idleMore : null}
          />
        ))
      )}
    </>,
    usageShown,
  );
}

/**
 * The session table's head: the session column, then the four sortable figures. A sortable head
 * is a ghost button inside the header cell, which carries `aria-sort`.
 */
function SessionTableHeader({ sort, onSort }: { sort: SortState; onSort: (key: SortKey) => void }) {
  const words = S.tasks;
  const usageShown = useContext(UsageShown);
  const cols: readonly { key: SortKey; label: string; className: string }[] = [
    { key: "status", label: words.colStatus, className: "w-28" },
    { key: "tokens", label: words.colTokens, className: "w-24 text-end" },
    // While CPU and memory are not collected their columns are not drawn at all.
    ...(usageShown
      ? [
          { key: "cpu" as const, label: words.colCpu, className: "w-20 text-end" },
          { key: "memory" as const, label: words.colMemory, className: "w-24 text-end" },
        ]
      : []),
  ];
  // Stacked, every column but the first folds into its row (RowStatus, RowFigures), so the head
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
      </TableRow>
    </TableHeader>
  );
}

/** A row's CPU and memory cells (wide rows), or nothing while collection is off. */
function UsageCells({ cpu, memory }: { cpu: number | null; memory: number | null }) {
  const words = S.tasks;
  if (!useContext(UsageShown)) return null;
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
function RowFigures({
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
  const usageShown = useContext(UsageShown);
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
      className={cn(
        "block truncate text-xs text-muted-foreground tabular-nums",
        STACKED,
        className,
      )}
    >
      {figures.join(" · ")}
    </span>
  );
}

/** A row's state at the end of its first line, shown only while the rows are stacked. */
function RowStatus({ status }: { status: TaskSessionInfo["status"] | TaskProcessInfo["status"] }) {
  return <StateMark status={status} className={cn("ms-auto shrink-0 text-xs", STACKED)} />;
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
          variant="outline"
          size="sm"
          data-testid="expand-idle-sessions"
          disabled={loadingMore}
          onClick={onExpandIdle}
        >
          {loadingMore && <Spinner />}
          {words.showMoreIdle(remainingIdleCount)}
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

/**
 * One `machine > user` card of the tree view: its apps and its direct sessions, each a group row
 * that folds the sessions under it.
 */
function UserCard({
  machine,
  user,
  sort,
  onSort,
  onRefresh,
  footer,
}: {
  machine: string;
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
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <UserIcon className="size-4 text-muted-foreground" />
          <span className="font-mono">{user.userId}</span>
        </CardTitle>
        <CardDescription className="flex flex-wrap gap-x-3">
          {/* The machine only where it says something the user's name does not. */}
          {machine !== user.userId && <span>{machine}</span>}
          <span>{words.userSessions(sessionCount)}</span>
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Table className="@max-2xl/main:table-fixed">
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
                id={app.pageId}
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
  const [open, setOpen] = useState(true);
  const words = S.tasks;
  const resources = sumSessionResources(sessions);
  return (
    <>
      <TableRow
        data-testid="task-group-row"
        className="cursor-pointer bg-muted/50"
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
              <span className="flex min-w-0 items-center gap-x-2 text-xs text-muted-foreground @max-2xl/main:basis-full @max-2xl/main:ps-6">
                {meta !== undefined && <Truncate className="min-w-0">{meta}</Truncate>}
                {id !== undefined && <span className="shrink-0 font-mono">{id}</span>}
              </span>
            )}
          </div>
          <RowFigures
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
 * What opened a Session, in words, or null: a person (`user`), the CLI (`cli`), or in the flat
 * list the app whose page did. A raw source id is never shown: inside an app's group the header
 * is the page, and any other kind says nothing a reader can use.
 */
function originWords(
  source: string,
  appNames: ReadonlyMap<string, string> | undefined,
): string | null {
  if (source === "user") return S.tasks.startedByYou;
  if (source === "cli") return S.tasks.fromCli;
  const app = appNames?.get(source);
  return app === undefined ? null : S.tasks.fromApp(app);
}

/**
 * One session's row and, while unfolded, its processes' rows.
 * - Clicking or focusing the row selects it; it never navigates.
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
  const words = S.tasks;
  const { selected, select } = useContext(Selection);
  const rowKey = `session:${session.sessionId}`;
  const isSelected = selected === rowKey;
  const hasProcesses = session.processes.length > 0;
  const sessionTitle = session.title ?? words.untitledSession;
  const origin = showAgent ? originWords(session.source, appNames) : null;
  const sessionPath = `/chat/${encodeURIComponent(session.sessionId)}`;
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
          render={<TableRow />}
          // The row is the keyboard stop: focus selects it, Enter opens it, Shift+F10 its menu.
          tabIndex={0}
          data-task-row=""
          data-testid="task-session-row"
          data-session-id={session.sessionId}
          aria-current={isSelected || undefined}
          data-state={isSelected ? "selected" : undefined}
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
                <span className="min-w-0 font-medium text-foreground">
                  <Truncate>{sessionTitle}</Truncate>
                </span>
                <OpenRowAction label={words.openSession} shown={isSelected} onOpen={openSession} />
                <RowStatus status={session.status} />
              </div>
              <span className="col-start-2 flex min-w-0 flex-wrap gap-x-3 text-xs text-muted-foreground">
                <span className="font-mono">{shortSessionId(session.sessionId)}</span>
                {showAgent && <span className="truncate">{session.agentName}</span>}
                {origin !== null && <span className="truncate">{origin}</span>}
                {hasProcesses && <span>{words.processCount(session.processes.length)}</span>}
              </span>
              <RowFigures
                className="col-start-2"
                tokens={formatTokens(session.tokens.total)}
                cpu={formatCpu(session.cpu, words.unmeasured)}
                memory={formatMemory(session.memory, formatBytes, words.unmeasured)}
              />
            </div>
          </TableCell>
          {/* The status in the figures' own size, so its word sits on their line. */}
          <TableCell className={WIDE}>
            <StateMark status={session.status} className="flex text-sm" />
          </TableCell>
          <TableCell className={cn("text-end font-medium tabular-nums", WIDE)}>
            {formatTokens(session.tokens.total)}
          </TableCell>
          <UsageCells cpu={session.cpu} memory={session.memory} />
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
            <AlertDialogDescription>
              {words.killSessionConfirmBody(session.processes.length)}
            </AlertDialogDescription>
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
          className="group/row cursor-default bg-muted/30 data-[state=selected]:bg-muted"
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
            <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 ps-8 @2xl/main:flex-nowrap">
              <span className="shrink-0 text-xs font-medium text-muted-foreground">
                {display.label}
              </span>
              {subagentSessionId !== null && (
                <span className="shrink-0 font-mono text-xs text-muted-foreground">
                  {shortSessionId(subagentSessionId)}
                </span>
              )}
              {openSubagentSession !== null && (
                <OpenRowAction
                  label={words.openSession}
                  shown={isSelected}
                  onOpen={openSubagentSession}
                />
              )}
              <RowStatus status={process.status} />
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span className="flex min-w-0 flex-1 items-center gap-2 @max-2xl/main:basis-full" />
                  }
                >
                  <code className="flex min-w-0 font-mono text-sm text-foreground">
                    <Truncate position={/\s/.test(display.code.trim()) ? "end" : "middle"}>
                      {display.code}
                    </Truncate>
                  </code>
                  {display.subtitle !== undefined && (
                    <span className="min-w-0 shrink-[2] truncate text-xs text-muted-foreground @max-2xl/main:hidden">
                      {display.subtitle}
                    </span>
                  )}
                </TooltipTrigger>
                <TooltipContent className="max-w-md break-all">{fullTitle}</TooltipContent>
              </Tooltip>
              {process.pid !== null && (
                <span className="shrink-0 font-mono text-xs text-muted-foreground @max-2xl/main:basis-full">
                  {words.pid(process.pid)}
                </span>
              )}
            </div>
            <RowFigures
              className="mt-1 ps-8"
              tokens={words.unmeasured}
              cpu={formatCpu(process.cpu, words.unmeasured)}
              memory={formatMemory(process.memory, formatBytes, words.unmeasured)}
            />
          </TableCell>
          <TableCell className={WIDE}>
            <StateMark status={process.status} className="flex text-sm" />
          </TableCell>
          <TableCell className={cn("text-end text-muted-foreground", WIDE)}>
            {words.unmeasured}
          </TableCell>
          <UsageCells cpu={process.cpu} memory={process.memory} />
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
