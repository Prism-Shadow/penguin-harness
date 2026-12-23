/**
 * Trace file view: one Trace file grouped by **round (Task)**, under the panel's sticky toolbar
 * (trace-toolbar.tsx — the file, the rounds button, the export). Two kit sections follow: the
 * **global summary** as a `StatGroup` of plain stats, then the **rounds** as a kit `Trace` — the
 * shape an agent's steps take in the chat. A round is a collapsible trace line: its number, its
 * compaction badge and four stat chips — tool calls, cache hit rate, cost, duration
 * (round-facts.tsx) — with the **context ring** after it (upper bound = the session's context
 * window, default 128000; the three segments are cacheRead / cacheWrite / output). The ring is
 * the kit's `Context`: its card lists the exact figures (round-readings.tsx), and no token figure
 * is printed on the line or in the round's body. Opened, the round shows its execution timeline
 * (the kit's lanes) and all of its messages, a nested `Trace` of one line per record; the
 * Session's own fields are the `session_meta` line's, the first of round 1. A `request_begin`
 * line where the thinking level changes says so in its summary (trace-levels.ts).
 *
 * The rounds button names the round in view (round-in-view.ts, re-read on the scroll box's
 * scroll) and opens the navigator over every round (trace-round-nav.tsx); a jump draws, opens
 * and scrolls to the round, landing its head just under the toolbar.
 *
 * Loading is per round: opening a file reads only its analysis — every number on the panel and
 * every round's message index range — and the file's newest round is open, read and scrolled
 * into view. The other rounds show their readings collapsed; opening one reads that round's
 * range alone (trace-rounds.ts). Round rows are drawn from the newest end, TRACE_ROUNDS_PAGE at
 * a time, behind an "earlier rounds" control, so a file of thousands of rounds is still a short
 * list.
 *
 * Token usage is **broken down by category** rather than given as one lump sum (a total alone
 * doesn't show where the money went): input, the portion that was a **cache hit**, output, plus
 * tool-call count / hit rate / cost / duration / output TPS. A round shows totals only; the
 * global summary adds, behind a "?" beside each, the cost's priced parts and the duration's API /
 * tool components. The conversation page's stats row only gives input/output totals — cache
 * composition and this kind of debugging detail belongs here. Every figure, cost included, is
 * the server's: the analysis prices each round with the cost center's rule, so the file's total
 * is what the toolbar shows for the same requests.
 *
 * Task attribution: model segments/tool spans carry their own taskIndex (computed by the
 * server), and a round's messages are the events in its server-given index range. Timeline ↔
 * message linked highlighting: hovering either side highlights the other (only one bar / one
 * message lights up at a time); clicking a bar scrolls to the corresponding message and pins the
 * highlight for PIN_MS.
 *
 * A Trace file is made whole on this server before its analysis is read — the `history`
 * stream's `fill` read of that one file, with the transfer row while it runs — and for a Session
 * on a machine the analysis and the rounds are then answered from what this server holds:
 * forwarded whole, a big file's analysis outlasts any one call on a slow link. Each refresh
 * brings over only what the file grew by; a Session on this server answers `filled` at once.
 */
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";

import type { AmspRecord } from "@prismshadow/amsp";
import type {
  HistoryProgress,
  TraceAnalysisResponse,
  TraceModelSegment,
  TraceOtherSpan,
  TraceTaskStats,
  TraceToolSpan,
} from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  InfoPopover,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Skeleton,
  Stat,
  StatDescription,
  StatGroup,
  StatLabel,
  StatValue,
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceLine,
  TraceTitle,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import {
  openHistoryStream,
  CostPartsRows,
  ElapsedSplitRows,
  StatHint,
  readHistory,
  S,
  computeTps,
  formatAverage,
  formatMoney,
  formatPercent,
  formatTps,
  humanizeDuration,
  humanizeTokens,
  imageRecordSrc,
  resolveContextWindow,
  useTheme,
  Currency,
  failureNode,
} from "@prismshadow/penguin-web/internal";
import { HistoryFileLoading } from "@prismshadow/penguin-web/internal-hub";
import {
  TRACE_ROUNDS_PAGE,
  expandedAfterAnalysis,
  loadRoundEvents,
  revealAfterAnalysis,
  roundSpan,
  roundsToRead,
  visibleRounds,
  type RoundRange,
  type TraceEventsSignal,
} from "./trace-rounds";

import { TimelineChart, type TraceHighlight } from "./timeline-chart";

import { EventRow } from "./trace-event-row";
import { RoundFacts, hitRateOf, inputOf, roundFactsOf } from "./round-facts";
import type { Buckets } from "./round-facts";
import { RoundContextChip, RoundReadingsList } from "./round-readings";
import { roundInView } from "./round-in-view";
import { ROUND_NAV_MIN_ROUNDS, RoundNavButton } from "./trace-round-nav";
import { TraceToolbar } from "./trace-toolbar";
import { levelChangeText, thinkingLevelChanges } from "./trace-levels";
import type { LevelChanges } from "./trace-levels";
/**
 * Badge text for a round row, or null when the round is not a compaction turn.
 *
 * Reuses the chat stream's mode-aware row title rather than a Trace-local string, so the two
 * surfaces cannot drift apart: a `discard` round reads 清空 / "Clear" here exactly as it does
 * in the conversation, because it drops the old context instead of compacting it.
 *
 * `compaction` stays the sole gate — a round analyzed before the server carried the mode has
 * no `compactionMode`, and falls back to the compaction title the badge always showed.
 */
export function compactionBadgeLabel(st: TraceTaskStats | undefined): string | null {
  if (st?.compaction !== true) return null;
  return S.chat.compactionTitle(st.compactionMode ?? "summarize");
}

/**
 * The three Token buckets (token_usage.request), zeroed. No `total` field: usage is always shown
 * broken down, and the total = input (cacheRead + cacheWrite) + output — there's no second
 * convention.
 */
const zeroBuckets = (): Buckets => ({ cacheRead: 0, cacheWrite: 0, output: 0 });

/** A round's timeline as the analysis gives it: everything a round draws without reading events. */
interface TaskTimeline {
  segments: TraceModelSegment[];
  spans: TraceToolSpan[];
  otherSpans: TraceOtherSpan[];
}

/**
 * One round's events as the view holds them, tagged with the range they were read for — a
 * refresh compares that range with the fresh analysis to find the round that grew. `rows` are
 * the round's own messages: a subagent's messages (`origin` set) are not this file's rounds.
 */
export type RoundEntry =
  | (RoundRange & { status: "loaded"; rows: AmspRecord[] })
  | (RoundRange & { status: "failed"; error: ReactNode });

/** How long the target message row stays pinned highlighted after a bar-click jump (milliseconds). */
const PIN_MS = 2500;

/** Unique key for a message row (also the DOM scroll anchor). */
const rowKeyOf = (taskIndex: number, i: number): string => `${taskIndex}-${i}`;

const isMainSession = (msg: AmspRecord): boolean => !(msg.origin && msg.origin.length > 0);

/**
 * A row as the panel draws it: a user image recorded as a scratchpad reference
 * (`penguin-file:<name>`) points at the Session's scratchpad endpoint instead, so the row's
 * picture loads like the conversation's; every other record is returned as it is.
 */
function withImageSrc(msg: AmspRecord, sessionId: string): AmspRecord {
  const p = msg.payload as { type?: string; image_url?: unknown };
  if (p.type !== "image_url" || typeof p.image_url !== "string") return msg;
  const src = imageRecordSrc(sessionId, p.image_url);
  return src === p.image_url ? msg : ({ ...msg, payload: { ...p, image_url: src } } as AmspRecord);
}

/** Identity of the range a read was issued for, so a read the analysis has since moved past is dropped. */
const rangeKey = (r: RoundRange): string => `${r.messageFrom}:${r.messageTo}`;

/**
 * The **first** message row at that instant among the open rounds' read rows; a bar-initiated
 * highlight/jump uses this to hit only one row.
 */
function firstRowKeyAt(
  rounds: ReadonlyMap<number, RoundEntry>,
  expanded: ReadonlySet<number>,
  ts: string,
): string | null {
  const open = [...expanded].sort((a, b) => a - b);
  for (const ti of open) {
    const entry = rounds.get(ti);
    if (entry?.status !== "loaded") continue;
    const i = entry.rows.findIndex((m) => m.timestamp === ts);
    if (i >= 0) return rowKeyOf(ti, i);
  }
  return null;
}

/**
 * One reading of the global summary: a plain kit stat — its name, its value, a line of detail
 * under it, and the breakdown of a total behind a "?" at its top-right.
 */
function SummaryStat({
  label,
  value,
  detail,
  hint,
}: {
  label: string;
  value: string;
  detail?: string;
  hint?: ReactNode;
}) {
  return (
    <Stat>
      {/* The "?" stands beside the label it explains, not in the tile's far corner. */}
      <StatLabel>
        {label}
        {hint !== undefined && <StatHint label={label}>{hint}</StatHint>}
      </StatLabel>
      <StatValue className="tabular-nums">{value}</StatValue>
      {detail !== undefined && <StatDescription className="tabular-nums">{detail}</StatDescription>}
    </Stat>
  );
}

/** Where focus lands once the next commit is drawn: a round's head after a jump; `seq` makes a second jump to the same round land again. */
interface FocusTarget {
  taskIndex: number;
  seq: number;
}

/** A file's analysis and what it decided: the view's state per file, reset on a switch to another file. */
export interface FileState {
  analysis: TraceAnalysisResponse | null;
  /** Open rounds, by taskIndex. Held beside the analysis: a fresh analysis decides which new round opens. */
  expanded: ReadonlySet<number>;
  /**
   * The round the latest analysis asks to scroll into view: the newest one on the analysis that
   * opened the file, null on every refresh. The view scrolls when this becomes non-null.
   */
  reveal: number | null;
}

/** What the view shows before a file's analysis lands, and after a switch to another file. */
export const EMPTY_FILE: FileState = { analysis: null, expanded: new Set(), reveal: null };

/** The view's state once an analysis of its file lands, from the state it held before. */
export function fileAfterAnalysis(prev: FileState, analysis: TraceAnalysisResponse): FileState {
  const previous = prev.analysis?.tasks ?? null;
  return {
    analysis,
    expanded: expandedAfterAnalysis(previous, analysis.tasks, prev.expanded),
    reveal: revealAfterAnalysis(previous, analysis.tasks),
  };
}

/**
 * The scroll position that puts a round's row right under the panel's sticky toolbar: measured,
 * since the toolbar is the file's own bar, not the pane header the scroll-margin token names.
 */
function rowUnderToolbar(root: HTMLElement, box: HTMLElement, row: HTMLElement): number {
  // The toolbar sticks at the box's top edge, so its height is where a row's top lands.
  const line = root.querySelector('[data-slot="toolbar"]')?.getBoundingClientRect().height ?? 0;
  return box.scrollTop + row.getBoundingClientRect().top - box.getBoundingClientRect().top - line;
}

/** `rounds` without its failed reads: a refresh retries them. The same map when there are none. */
function withoutFailures(rounds: ReadonlyMap<number, RoundEntry>): ReadonlyMap<number, RoundEntry> {
  if (![...rounds.values()].some((e) => e.status === "failed")) return rounds;
  return new Map([...rounds].filter(([, e]) => e.status !== "failed"));
}

export function TraceFileView({
  projectId,
  agentId,
  sessionId,
  index,
  reloadSignal,
  highlight,
  onHighlight,
  toolbarStart,
  toolbarEnd,
}: {
  projectId: string;
  agentId: string;
  sessionId: string;
  index: number;
  /**
   * Bumped by the panel every time it re-lists (a re-show, or a turn settling while the panel
   * is showing). Any change means "re-read this file": a Trace is APPENDED TO while the
   * Session runs, so the same `index` at a larger size is the ordinary case and a load keyed
   * on `index` alone would never re-run for it.
   */
  reloadSignal: number;
  highlight: TraceHighlight | null;
  onHighlight: (h: TraceHighlight | null) => void;
  /** The toolbar's start: the panel's file picker or file label. */
  toolbarStart?: ReactNode;
  /** The toolbar's end: the panel's export control. */
  toolbarEnd?: ReactNode;
}) {
  const { currency } = useTheme();
  const [file, setFile] = useState<FileState>(EMPTY_FILE);
  const [rounds, setRounds] = useState<ReadonlyMap<number, RoundEntry>>(new Map());
  const [shownRounds, setShownRounds] = useState(TRACE_ROUNDS_PAGE);
  const [error, setError] = useState<ReactNode>(null);
  /** The file being made whole on this server first (a Session on a machine): since when, and how far. */
  const [fetching, setFetching] = useState<{
    since: number;
    progress: HistoryProgress | null;
  } | null>(null);
  /** Message row pinned highlighted after a bar-click jump; auto-clears when its timer fires (independent of hover highlighting, and can stack with it). */
  const [pinnedRow, setPinnedRow] = useState<string | null>(null);
  /** The round in view under the toolbar; null before the panel has scrolled (the newest round, which the file opens on). */
  const [inView, setInView] = useState<number | null>(null);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const focusSeq = useRef(0);
  /** The last focus target landed on: a later commit does not land it again. */
  const landedSeq = useRef(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const pinTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (pinTimer.current) clearTimeout(pinTimer.current);
    },
    [],
  );

  // Switching to a DIFFERENT file clears the view — back to the skeleton, with the open
  // rounds, the read rounds, the revealed earlier rounds and the pinned row forgotten because
  // they name rounds this file does not have. Reset during render (React's documented "adjust
  // state when a prop changes" pattern), which is what keeps it out of the load effect below:
  // that effect also runs for a REFRESH of the file already on screen, and blanking there
  // would flash a skeleton, drop the highlight and close every round the reader opened.
  const fileKey = `${projectId}/${agentId}/${sessionId}/${index}`;
  const [renderedFileKey, setRenderedFileKey] = useState(fileKey);
  if (renderedFileKey !== fileKey) {
    setRenderedFileKey(fileKey);
    setFile(EMPTY_FILE);
    setRounds(new Map());
    setShownRounds(TRACE_ROUNDS_PAGE);
    setError(null);
    setPinnedRow(null);
    setInView(null);
    setFocusTarget(null);
  }

  // Round reads belong to the file they were issued for: switching files (or unmounting)
  // cancels them all, and the registry of reads in flight starts over with the new file.
  const fileSignal = useRef<TraceEventsSignal>({ cancelled: false });
  const inflight = useRef(new Map<number, string>());
  useEffect(() => {
    const signal = { cancelled: false };
    fileSignal.current = signal;
    inflight.current = new Map();
    return () => {
      signal.cancelled = true;
    };
  }, [fileKey]);

  // Load the analysis, and re-load it whenever the panel's signal moves. It overwrites what is
  // on screen in place — an in-flight refresh keeps the current content readable, and its
  // outcome is what clears or sets the error, since nothing was cleared up front. No event is
  // read here: the rounds to read follow from the analysis (the effect below).
  useEffect(() => {
    const signal = { cancelled: false };
    const readAnalysis = (): void => {
      api
        .getAgentTraceAnalysis(projectId, agentId, sessionId, index)
        .then((a) => {
          if (signal.cancelled) return;
          setFetching(null);
          setFile((prev) => fileAfterAnalysis(prev, a));
          setRounds(withoutFailures);
          setError(null);
        })
        .catch((err: unknown) => {
          if (signal.cancelled) return;
          setFetching(null);
          setError(failureNode(err, { what: "a Trace file's analysis could not be read" }));
        });
    };
    const since = Date.now();
    setFetching({ since, progress: null });
    const read = readHistory(
      (query, handlers) => openHistoryStream(sessionId, query, handlers),
      { kind: "fill", file: index, agent: agentId },
      {
        onProgress: (progress) => {
          if (!signal.cancelled) setFetching({ since, progress });
        },
        // The panel keeps the one loading state it shows until the analysis is in: clearing it
        // here put the skeleton back between the transfer row and the file.
        onFilled: () => {
          if (!signal.cancelled) readAnalysis();
        },
        onError: (message, cause) => {
          if (signal.cancelled) return;
          setFetching(null);
          setError(failureNode(cause, { text: message, what: "a Trace file could not be read" }));
        },
      },
    );
    return () => {
      signal.cancelled = true;
      read.close();
    };
  }, [projectId, agentId, sessionId, index, reloadSignal]);

  // Read the open rounds that need it: a round opened for the first time, and an open round
  // whose range the latest analysis moved (the running round, which grows every turn). A
  // re-read keeps the rows already on screen until it lands. A round being read for the same
  // range is not asked for twice, and a read the analysis has since moved past is dropped when
  // it lands — the newer read is the one that counts.
  const { analysis, expanded } = file;
  useEffect(() => {
    if (analysis === null) return;
    const signal = fileSignal.current;
    for (const round of roundsToRead(analysis.tasks, shownRounds, expanded, rounds)) {
      const range: RoundRange = {
        taskIndex: round.taskIndex,
        messageFrom: round.messageFrom,
        messageTo: round.messageTo,
      };
      const key = rangeKey(range);
      if (inflight.current.get(range.taskIndex) === key) continue;
      inflight.current.set(range.taskIndex, key);
      const land = (entry: RoundEntry) => {
        if (signal.cancelled || inflight.current.get(range.taskIndex) !== key) return;
        inflight.current.delete(range.taskIndex);
        setRounds((prev) => new Map(prev).set(range.taskIndex, entry));
      };
      loadRoundEvents(
        (offset, limit) =>
          api.getAgentTraceEvents(projectId, agentId, sessionId, index, offset, limit),
        range,
        { signal },
      )
        .then((events) =>
          land({
            ...range,
            status: "loaded",
            rows: events.filter(isMainSession).map((msg) => withImageSrc(msg, sessionId)),
          }),
        )
        .catch((err: unknown) =>
          land({
            ...range,
            status: "failed",
            error: failureNode(err, { what: "a round of a Trace file could not be read" }),
          }),
        );
    }
  }, [analysis, expanded, shownRounds, rounds, projectId, agentId, sessionId, index]);

  // Opening a file brings its open newest round into view: it is the last row, under the
  // global summary and the collapsed rounds drawn before it, so without this the panel opens on
  // everything but the round it just opened. The row's top goes to just under the toolbar (its
  // scroll margin). Instant, not smooth: a smooth scroll would sweep past every row above it.
  // Only the analysis that opened the file sets `reveal`; a refresh clears it, so a settled turn
  // never moves the reader's scroll.
  //
  // It waits for the round's body (read or failed): before that the page is only a little
  // taller than the panel, the browser clamps the scroll to its end, and the panel rests at an
  // offset that is no row's edge, cutting the summary's first stats under the toolbar. Once the
  // body is in, the row goes under the toolbar only if the page can scroll that far; otherwise
  // the panel stays at its top. Once per opening analysis.
  const reveal = file.reveal;
  const revealLanded = reveal === null ? false : rounds.get(reveal) !== undefined;
  const revealedFor = useRef<TraceAnalysisResponse | null>(null);
  useLayoutEffect(() => {
    if (reveal === null || !revealLanded || revealedFor.current === analysis) return;
    revealedFor.current = analysis;
    const root = rootRef.current;
    const row = root?.querySelector<HTMLElement>(`[data-round="${reveal}"]`);
    if (!root || !row) return;
    const box = root.closest<HTMLElement>("[data-scroll-box]");
    if (box === null) {
      row.scrollIntoView({ block: "start" });
      return;
    }
    const target = rowUnderToolbar(root, box, row);
    box.scrollTop = target <= box.scrollHeight - box.clientHeight + 1 ? target : 0;
  }, [reveal, revealLanded, analysis]);

  // A jump from the navigator brings the round's row to just under the toolbar and focuses its
  // toggle. Instant, like the reveal: a smooth jump across hundreds of rows would sweep past all
  // of them. The row is drawn and opened in the same commit as the request.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (focusTarget === null || root === null || focusTarget.seq === landedSeq.current) return;
    const row = root.querySelector<HTMLElement>(`[data-round="${focusTarget.taskIndex}"]`);
    if (row === null) return;
    const box = root.closest<HTMLElement>("[data-scroll-box]");
    if (box === null) row.scrollIntoView({ block: "start" });
    else box.scrollTop = rowUnderToolbar(root, box, row);
    row.querySelector<HTMLElement>("[data-round-toggle]")?.focus({ preventScroll: true });
    landedSeq.current = focusTarget.seq;
  }, [focusTarget]);

  // The round in view follows the panel's scroll: on each scroll of the panel's scroll box (once
  // per frame), the drawn rows are measured against the toolbar's bottom edge and the box's own,
  // and the box's position against its end.
  useEffect(() => {
    const root = rootRef.current;
    const box = root?.closest("[data-scroll-box]");
    if (!root || !box) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const frameBox = box.getBoundingClientRect();
      const line =
        root.querySelector('[data-slot="toolbar"]')?.getBoundingClientRect().bottom ?? frameBox.top;
      const rows = [...root.querySelectorAll<HTMLElement>("[data-round]")].map((row) => {
        const rect = row.getBoundingClientRect();
        const head = row.querySelector('[data-slot="head"]')?.getBoundingClientRect();
        return {
          taskIndex: Number(row.dataset.round),
          top: rect.top,
          bottom: rect.bottom,
          headHeight: head?.height ?? rect.height,
        };
      });
      // A pixel of slack: a fractional scroll position never quite reaches the end.
      const atEnd = box.scrollTop + box.clientHeight >= box.scrollHeight - 1;
      setInView(roundInView(rows, { line, bottom: frameBox.bottom, atEnd }));
    };
    const onScroll = () => {
      if (frame === 0) frame = requestAnimationFrame(measure);
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      box.removeEventListener("scroll", onScroll);
      if (frame !== 0) cancelAnimationFrame(frame);
    };
  }, []);

  const toggle = (ti: number) => {
    setFile((prev) => {
      const next = new Set(prev.expanded);
      if (next.has(ti)) next.delete(ti);
      else next.add(ti);
      return { ...prev, expanded: next };
    });
    // A failed read is not kept: closing and reopening the round is how it is retried.
    setRounds((prev) => {
      if (prev.get(ti)?.status !== "failed") return prev;
      const next = new Map(prev);
      next.delete(ti);
      return next;
    });
  };

  /**
   * A navigator row or the number box: draw the rows down to this round (they page from the
   * newest end), open it, and land on its head.
   */
  const jumpToRound = (taskIndex: number) => {
    if (analysis === null) return;
    const order = [...analysis.tasks].sort((a, b) => a.taskIndex - b.taskIndex);
    const position = order.findIndex((t) => t.taskIndex === taskIndex);
    if (position < 0) return;
    setShownRounds((n) => Math.max(n, order.length - position));
    setFile((prev) =>
      prev.expanded.has(taskIndex)
        ? prev
        : { ...prev, expanded: new Set(prev.expanded).add(taskIndex) },
    );
    // The jump lands this round under the toolbar; the scroll it causes measures the same.
    setInView(taskIndex);
    focusSeq.current += 1;
    setFocusTarget({ taskIndex, seq: focusSeq.current });
  };

  /** Click a bar: scroll to the corresponding message row and pin the highlight — the mouse moving away afterward shouldn't clear it, so this is stored separately from hover highlighting. */
  const jumpTo = (ts: string) => {
    const rk = firstRowKeyAt(rounds, expanded, ts);
    if (rk === null) return;
    setPinnedRow(rk);
    // The target row may have just re-rendered from the highlight; wait for this frame to commit before scrolling.
    requestAnimationFrame(() => {
      const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      rootRef.current
        ?.querySelector(`[data-trace-row="${rk}"]`)
        ?.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    });
    if (pinTimer.current) clearTimeout(pinTimer.current);
    pinTimer.current = setTimeout(() => setPinnedRow(null), PIN_MS);
  };

  return (
    <TraceFileBody
      rootRef={rootRef}
      analysis={analysis}
      currency={currency}
      expanded={expanded}
      rounds={rounds}
      shownRounds={shownRounds}
      error={error}
      highlight={highlight}
      pinnedRow={pinnedRow}
      onHighlight={onHighlight}
      onToggle={toggle}
      onShowEarlier={() => setShownRounds((n) => n + TRACE_ROUNDS_PAGE)}
      onJump={jumpTo}
      inView={inView}
      onJumpToRound={jumpToRound}
      toolbarStart={toolbarStart}
      toolbarEnd={toolbarEnd}
      pending={
        // The transfer row only once the machine reports the file coming over; a file this
        // server holds keeps the skeleton until its analysis is in.
        fetching !== null && fetching.progress !== null ? (
          <HistoryFileLoading since={fetching.since} progress={fetching.progress} />
        ) : undefined
      }
    />
  );
}

/**
 * The file as drawn from what the view holds: the analysis, which rounds are open, which have
 * been read. Separate from the loading so it renders to static markup with a
 * given state. The toolbar is drawn in every state, so the file picker stays reachable while a
 * file loads or fails to.
 */
export function TraceFileBody({
  rootRef,
  analysis,
  currency,
  expanded,
  rounds,
  shownRounds,
  error,
  highlight,
  pinnedRow,
  onHighlight,
  onToggle,
  onShowEarlier,
  onJump,
  inView,
  onJumpToRound,
  toolbarStart,
  toolbarEnd,
  pending,
}: {
  rootRef?: RefObject<HTMLDivElement | null>;
  /** null while the file's analysis is being read. */
  analysis: TraceAnalysisResponse | null;
  currency: Currency;
  expanded: ReadonlySet<number>;
  rounds: ReadonlyMap<number, RoundEntry>;
  /** How many of the newest round rows are drawn. */
  shownRounds: number;
  /** A read that failed: with an analysis on screen, what is drawn is the last read that succeeded. */
  error: ReactNode;
  highlight: TraceHighlight | null;
  pinnedRow: string | null;
  onHighlight: (h: TraceHighlight | null) => void;
  onToggle: (taskIndex: number) => void;
  onShowEarlier: () => void;
  /** A timeline bar was clicked: scroll to its message row. */
  onJump: (ts: string) => void;
  /** The round in view (the rounds button's label); null means the newest round. */
  inView: number | null;
  /** Draw, open and land on a round's row. */
  onJumpToRound: (taskIndex: number) => void;
  toolbarStart?: ReactNode;
  toolbarEnd?: ReactNode;
  /** What stands in while the analysis is read: the skeleton unless the caller has more to say. */
  pending?: ReactNode;
}) {
  // Cost is not priced here: the analysis carries each round's cost (and the file's), priced by
  // the server with the cost center's own rule — the Project's current rates for the file's
  // model, at the tier each Request's timestamp fell in — so what this file adds up to is what
  // the conversation toolbar shows for the same requests. An unpriced model (or a legacy head
  // naming no provider) simply carries no cost, and formatMoney renders that as a dash.

  // Session context window (the upper bound for each round's donut ring): the analysis reads it
  // off the file's head session_meta; an older server sends none, and the ring falls back to 128000.
  const contextMax = resolveContextWindow(analysis?.modelContextWindow);

  const { timelines, toolCallsByRound, global, globalLlmMs } = useMemo(() => {
    const g = { buckets: zeroBuckets(), toolCalls: analysis?.toolSpans.length ?? 0 };
    const byTask = new Map<number, TaskTimeline>();
    const ensure = (ti: number): TaskTimeline => {
      let d = byTask.get(ti);
      if (!d) {
        d = { segments: [], spans: [], otherSpans: [] };
        byTask.set(ti, d);
      }
      return d;
    };
    if (analysis !== null) {
      for (const s of analysis.modelSegments) ensure(s.taskIndex).segments.push(s);
      for (const s of analysis.toolSpans) ensure(s.taskIndex).spans.push(s);
      // Non-tool auxiliary phases (MCP connect); pre-otherSpans analysis payloads (cached
      // responses) may omit the field.
      for (const s of analysis.otherSpans ?? []) ensure(s.taskIndex).otherSpans.push(s);
      // Numeric values always come from analysis.tasks, computed by the server
      // over **the whole file** — never from the events, which are read one
      // open round at a time. Note the differing conventions:
      //   - context: a **snapshot** (usage at that round's last non-compaction Request), not an accumulated value;
      //   - tokens: this round's **throughput** (sum across Requests), used for
      //     Token / cost; `tokens.output` doubles as the TPS numerator;
      //   - llmMs: the TPS denominator (this round's LLM generation time, with human approval wait already deducted).
      // The global summary and the per-round rows below share **the same
      // scope** (including compaction rounds): every global figure is the sum
      // across rounds, and they must add up.
      for (const t of analysis.tasks) {
        g.buckets.cacheRead += t.tokens.cacheRead;
        g.buckets.cacheWrite += t.tokens.cacheWrite;
        g.buckets.output += t.tokens.output;
      }
    }
    const gLlm = analysis?.tasks.reduce((s, t) => s + t.llmMs, 0) ?? 0;
    const calls = new Map<number, number>();
    for (const [ti, d] of byTask) calls.set(ti, d.spans.length);
    return { timelines: byTask, toolCallsByRound: calls, global: g, globalLlmMs: gLlm };
  }, [analysis]);

  // Where the thinking level changes: the request_begin rows that say so.
  const levelChanges = useMemo(() => thinkingLevelChanges(analysis?.requests ?? []), [analysis]);
  const allRounds = useMemo(
    () => (analysis === null ? [] : visibleRounds(analysis.tasks, analysis.tasks.length)),
    [analysis],
  );
  const shown = useMemo(
    () => (analysis === null ? [] : visibleRounds(analysis.tasks, shownRounds)),
    [analysis, shownRounds],
  );
  const earlier = allRounds.length - shown.length;
  const newest = allRounds.at(-1)?.taskIndex;

  // Target row for hover highlighting: use the highlight's own rowKey (from a
  // message row) if it has one; otherwise, with only ts (from a bar), take the first row.
  const hoveredRow =
    highlight?.rowKey ??
    (highlight?.ts !== undefined ? firstRowKeyAt(rounds, expanded, highlight.ts) : null);

  return (
    <div ref={rootRef}>
      <TraceToolbar
        start={toolbarStart}
        nav={
          allRounds.length >= ROUND_NAV_MIN_ROUNDS && newest !== undefined ? (
            <RoundNavButton
              tasks={allRounds}
              toolCalls={toolCallsByRound}
              badgeOf={compactionBadgeLabel}
              currency={currency}
              current={inView ?? newest}
              onJump={onJumpToRound}
            />
          ) : undefined
        }
        end={toolbarEnd}
      />

      {/* A read that failed. With an analysis on screen, what follows is the last read that
          succeeded, so it may be a turn or two behind; without one, it is all there is. */}
      {error !== null && (
        <Alert variant="destructive" className="mb-4">
          <CircleAlertIcon />
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {analysis === null ? (
        error === null && (pending ?? <Skeleton className="h-40" />)
      ) : (
        <div className="space-y-6">
          {/* Global summary: six readings, each with the line that qualifies it. Every figure
              is the sum over every round in the file (a compaction round counts too), the same
              scope as the rounds below; the average is the two figures it divides, so a reader
              can check it. Cost and elapsed time carry their breakdowns behind a "?": the cost's
              priced parts whenever the file has a cost, the duration's two components once
              either has any time. Global TPS = every round's output ÷ the sum of LLM
              generation time. */}
          <Section>
            <SectionHeader>
              <SectionTitle render={<h3 />}>{S.traces.globalSummary}</SectionTitle>
            </SectionHeader>
            <SectionContent>
              <StatGroup style={{ "--stat-min": "9rem" } as CSSProperties}>
                <SummaryStat label={S.traces.tasksLabel} value={String(analysis.tasks.length)} />
                <SummaryStat
                  label={S.traces.toolCalls}
                  value={String(global.toolCalls)}
                  detail={`${S.traces.avgToolCalls} ${formatAverage(global.toolCalls, analysis.tasks.length)}`}
                />
                <SummaryStat
                  label={S.chat.statInput}
                  value={humanizeTokens(inputOf(global.buckets))}
                  detail={`${S.traces.cacheHit} ${humanizeTokens(global.buckets.cacheRead)} · ${formatPercent(hitRateOf(global.buckets))}`}
                />
                <SummaryStat
                  label={S.chat.statOutput}
                  value={humanizeTokens(global.buckets.output)}
                  detail={`${S.chat.statTps} ${formatTps(computeTps(global.buckets.output, globalLlmMs))}`}
                />
                <SummaryStat
                  label={S.common.cost}
                  value={formatMoney(analysis.cost ?? null, currency)}
                  hint={
                    analysis.costParts !== undefined ? (
                      <CostPartsRows parts={analysis.costParts} currency={currency} />
                    ) : undefined
                  }
                />
                <SummaryStat
                  label={S.chat.statElapsed}
                  value={humanizeDuration(Math.max(0, analysis.elapsedMs))}
                  hint={
                    analysis.apiMs > 0 || analysis.toolMs > 0 ? (
                      <ElapsedSplitRows
                        apiMs={analysis.apiMs}
                        toolMs={analysis.toolMs}
                        totalMs={Math.max(0, analysis.elapsedMs)}
                      />
                    ) : undefined
                  }
                />
              </StatGroup>
            </SectionContent>
          </Section>

          <Section>
            <SectionHeader>
              <SectionTitle render={<h3 />}>
                {S.traces.tasksLabel}
                <Badge variant="secondary" className="tabular-nums">
                  {analysis.tasks.length}
                </Badge>
              </SectionTitle>
            </SectionHeader>
            <SectionContent>
              {/* The rounds before the drawn ones: each click draws the next page of them above. */}
              {earlier > 0 && (
                <Button
                  variant="outline"
                  size="sm"
                  data-slot="earlier"
                  onClick={onShowEarlier}
                  className="mb-3 w-full"
                >
                  {S.traces.earlierRounds(earlier)}
                </Button>
              )}
              <Trace>
                {shown.map((st) => (
                  <RoundRow
                    key={st.taskIndex}
                    round={st}
                    open={expanded.has(st.taskIndex)}
                    timeline={timelines.get(st.taskIndex)}
                    entry={rounds.get(st.taskIndex)}
                    contextMax={contextMax}
                    currency={currency}
                    levelChanges={levelChanges}
                    highlight={highlight}
                    hoveredRow={hoveredRow}
                    pinnedRow={pinnedRow}
                    onHighlight={onHighlight}
                    onToggle={onToggle}
                    onJump={onJump}
                  />
                ))}
              </Trace>
            </SectionContent>
          </Section>
        </div>
      )}
    </div>
  );
}

/**
 * One round: a collapsible trace line (number, compaction badge, the four readings and the
 * context ring), and, opened, the round's exact figures, its timeline and its messages.
 */
function RoundRow({
  round: st,
  open,
  timeline,
  entry,
  contextMax,
  currency,
  levelChanges,
  highlight,
  hoveredRow,
  pinnedRow,
  onHighlight,
  onToggle,
  onJump,
}: {
  round: TraceTaskStats;
  open: boolean;
  timeline: TaskTimeline | undefined;
  entry: RoundEntry | undefined;
  contextMax: number;
  currency: Currency;
  levelChanges: LevelChanges;
  highlight: TraceHighlight | null;
  hoveredRow: string | null;
  pinnedRow: string | null;
  onHighlight: (h: TraceHighlight | null) => void;
  onToggle: (taskIndex: number) => void;
  onJump: (ts: string) => void;
}) {
  const compactionBadge = compactionBadgeLabel(st);
  return (
    // `data-round` is what a file's first open and a navigator jump scroll to, landing the head
    // right under the sticky toolbar (rowUnderToolbar); the scroll margin is only the fallback
    // outside the panel's scroll box.
    <TraceCollapsible
      data-round={st.taskIndex}
      className="scroll-mt-(--pane-header-height)"
      open={open}
      onOpenChange={() => onToggle(st.taskIndex)}
    >
      {/* One toggle, the chevron its last child: the context ring is the last of the readings,
          a static chip, so nothing follows the chevron and it stands in one column down the
          rounds. The exact figures are the opened round's first lines. */}
      <div data-slot="head" className="flex min-w-0">
        <TraceCollapsibleTrigger data-round-toggle="" className="min-w-0">
          <TraceLine className="flex-wrap gap-y-1">
            <TraceTitle className="font-medium text-foreground tabular-nums">{S.traces.task(st.taskIndex + 1)}</TraceTitle>
            {/* A compaction round is flagged: its tokens, cost and time count toward the summary
                like any round's, and the badge says it is housekeeping, not an answer to the
                user — and which housekeeping, since a discard clears the context instead. */}
            {compactionBadge !== null && <Badge variant="secondary">{compactionBadge}</Badge>}
            {/* The four readings, then the context at the round's end (the snapshot at its last
                request, not the accumulated tokens — those recount the history each round
                carries forward). Totals only: the breakdowns are in the opened round. */}
            <TraceDescription className="shrink">
              <RoundFacts facts={roundFactsOf(st, timeline?.spans.length ?? 0)} currency={currency}>
                <RoundContextChip ctx={st.context} contextMax={contextMax} />
              </RoundFacts>
            </TraceDescription>
          </TraceLine>
        </TraceCollapsibleTrigger>
      </div>

      {/* Built only while open: a round's timeline and its rows are the costly part of the page. */}
      <TraceCollapsibleContent data-round-body="" className="space-y-6 text-foreground">
        <RoundReadingsList
          tokens={st.tokens}
          llmMs={st.llmMs}
          ctx={st.context}
          contextMax={contextMax}
        />
        {/* This round's timeline: drawn from the analysis, so it is there before the messages are read. */}
        {timeline !== undefined &&
          (timeline.segments.length > 0 ||
            timeline.spans.length > 0 ||
            timeline.otherSpans.length > 0) && (
            <TimelineChart
              heading={
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  {S.traces.timeline}
                  <InfoPopover subject={S.traces.timeline}>{S.traces.linkHint}</InfoPopover>
                </p>
              }
              segments={timeline.segments}
              toolSpans={timeline.spans}
              otherSpans={timeline.otherSpans}
              highlight={highlight}
              onHighlight={onHighlight}
              onJump={onJump}
              hideTaskLabel
            />
          )}

        <RoundMessages
          round={st}
          entry={entry}
          levelChanges={levelChanges}
          hoveredRow={hoveredRow}
          pinnedRow={pinnedRow}
          onHighlight={onHighlight}
        />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/**
 * An open round's messages: its rows once read, a placeholder while the first read is out,
 * and the failure in their place when it did not come back. A re-read of a round already read
 * keeps the rows on screen until it lands.
 */
function RoundMessages({
  round,
  entry,
  levelChanges,
  hoveredRow,
  pinnedRow,
  onHighlight,
}: {
  round: TraceTaskStats;
  entry: RoundEntry | undefined;
  /** A `request_begin` row at a change point says so in its summary. */
  levelChanges: LevelChanges;
  hoveredRow: string | null;
  pinnedRow: string | null;
  onHighlight: (h: TraceHighlight | null) => void;
}) {
  // Before the read lands the count is the range's, known from the analysis alone.
  const count = entry?.status === "loaded" ? entry.rows.length : roundSpan(round);
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-sm font-medium">
        {S.traces.messages}
        <Badge variant="secondary" className="tabular-nums">
          {count}
        </Badge>
      </p>
      {entry === undefined ? (
        count === 0 ? (
          <p className="text-muted-foreground">{S.common.none}</p>
        ) : (
          <div role="status" aria-busy="true" className="space-y-2">
            <span className="sr-only">{S.traces.roundLoading}</span>
            {Array.from({ length: Math.min(3, count) }, (_, i) => (
              <Skeleton key={i} className="h-5 w-full" />
            ))}
          </div>
        )
      ) : entry.status === "failed" ? (
        <p className="text-destructive">{entry.error}</p>
      ) : entry.rows.length === 0 ? (
        <p className="text-muted-foreground">{S.common.none}</p>
      ) : (
        <Trace>
          {entry.rows.map((msg, i) => {
            const rk = rowKeyOf(round.taskIndex, i);
            const change =
              (msg.payload as { type?: string }).type === "request_begin"
                ? levelChanges.byBeginTs.get(msg.timestamp)
                : undefined;
            return (
              <EventRow
                key={i}
                msg={msg}
                rowKey={rk}
                matched={rk === hoveredRow || rk === pinnedRow}
                onHighlight={(h) => onHighlight(h)}
                {...(change !== undefined
                  ? { summary: `thinking_level=${levelChangeText(change)}` }
                  : {})}
              />
            );
          })}
        </Trace>
      )}
    </div>
  );
}
