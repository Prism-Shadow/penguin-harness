/**
 * Message stream container: renders the ChatItem list; auto-sticks to the
 * bottom while streaming — an upward swipe immediately pauses follow, and scrolling back near
 * the bottom resumes it (see stream-follow.ts for the exact rule).
 * StreamRenderContext threads the pending-approval map and approval callback down to tool
 * cards at any nesting depth. Text selected in the stream, and a web link in it, get the app's
 * own context menu (Copy / Add to conversation; open the link or copy its address — see
 * stream-selection-menu.tsx).
 */
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import {
  Marker,
  MarkerContent,
  MessageScrollerFloatingButton,
  MessageScrollerFrame,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { ArrowDownIcon, MessageSquareDashedIcon } from "lucide-react";
import { useNavigate } from "react-router";
import {
  A2uiActionsProvider,
  exceptionReport,
  isReportable,
  FIND_LOAD_OLDER_EVENT,
  FIND_MORE_ATTR,
  FindRevealContext,
  READER_JUMP,
  S,
  useRegionRevealed,
} from "@prismshadow/penguin-web/internal";
import { WorkspaceLinksProvider } from "@prismshadow/penguin-web/internal-hub";
import { PlainLinksProvider } from "./linked-text";
import {
  LineAction,
  NoticeLine,
  PaneState,
  ReportAction,
  TRANSCRIPT_COLUMN,
  TRANSCRIPT_SIDES,
} from "./body/transcript-parts";
import type {
  A2uiActions,
  ChatItem,
  ComposerReference,
  MemoryChangeRow,
  TaskStats,
} from "@prismshadow/penguin-web/internal";

import type { ElidedBodies, HistoryTransfer, PendingApproval } from "./use-session-stream";
import { MessageItem } from "./message-item";
import type { NamedFiles } from "./named-files";
import type { LockedSettings } from "./failure-help";
import type { FailurePress, RequestFailure } from "./request-failure-report";
import { parseUserMessageBody } from "./user-message-body";
import { interactiveReplyIndex } from "./a2ui-reply";
import { runEnd } from "./run-end";
import { useTranscriptAnnouncement } from "./use-transcript-announcement";
import { readOnlyActions } from "./a2ui-answered";

import { AnswerRoom, WaitingRow, awaitedAnswer } from "./waiting-row";
import { SessionWorkGroup, isWorkItem } from "./work-group";
import { ElidedBodiesContext } from "./elided-body";
import { HistoryTransferLine } from "./history-loading";
import {
  createStreamFollow,
  edgeShift,
  fillUpToPixel,
  followToBottom,
  holdPlace,
  metricsOf,
  placeOf,
  scrollToFraction,
  scrolledPlace,
  stickToBottom,
} from "./stream-follow";
import {
  driftOf,
  headShort,
  lineAgain,
  readingLine,
  readingWord,
  saveLine,
  type ReadingLine,
} from "./reading-line";
import { useFarText } from "./use-far-text";
import { useOpenAtQuestion } from "./open-at-question";
import { useOwnSend } from "./own-send";
import { movedSince, readingPlace, type ReadingPlace } from "./reading-place";
import type { Edges, Place, StreamFollow } from "./stream-follow";
import { WayToEndContext } from "./way-to-end";
import type { ForkTarget } from "./task-stats-line";
import { useStreamSelectionMenu } from "./stream-selection-menu";
import { riseIn } from "../lib/motion-token";
import { createFlag, useFlag, type Flag } from "./flag-store";
import { useOlderArriving } from "./arrival";
import { TranscriptRows, noteTranscriptViewport, type TranscriptRow } from "./transcript-rows";
import { usePresence } from "./presence";
import { TranscriptFollowingContext, TranscriptPaintedContext } from "./reply-markdown";
import { ReplyTableRule } from "./reply-table-box";
import {
  ensureSessionUiSnapshot,
  getSessionReleaseGen,
  readSessionUiSnapshot,
  useSessionUiContext,
  type SessionScrollUiState,
} from "./session-ui-state";

/** The keys of the main transcript's rows and of its turns with a footer, and its last row's. */
interface RowKeys {
  /** Where each row stands in the list. */
  rows: ReadonlyMap<string, number>;
  feet: ReadonlySet<string>;
  last: string | null;
}
const NO_ROWS: RowKeys = { rows: new Map(), feet: new Set(), last: null };

/**
 * The main stream's entrance: a ref for each top-level row (a prompt, a turn) and one for a
 * turn's footer. What was not there at the last commit and joins at the end is new and rises in.
 * Newness is a matter of the message, never of its element: a row that is mounted later or again
 * (history filled in, a window that moved, a transcript read afresh) stands settled from its
 * first frame. Null outside a MessageStream.
 */
interface EnterContextValue {
  row: (el: HTMLElement | null) => void;
  foot: (el: HTMLElement | null) => void;
  /** The rows being committed, and those of the commit before. */
  keys: RefObject<{ now: RowKeys; shown: RowKeys }>;
}
const EnterRefContext = createContext<EnterContextValue | null>(null);
const VirtualScrollContext = createContext<{
  scrollRef: RefObject<HTMLDivElement | null>;
  disabled: boolean;
  isFollowing: () => boolean;
  savedHeights: Map<string, number> | null;
  initialAnchorKey: string | null;
  initialAnchorOffsetPx: number;
  hasPendingAnchorRestore: () => boolean;
  restoreEpoch: number;
  preparePrependAnchor: () => void;
  filledAbove: () => void;
  evenOutRef: RefObject<(() => void) | null>;
} | null>(null);

/** Upper bound (≤ 1 s) before an unresolved scroll-anchor restore gives up and falls back to bottom follow. */
const ANCHOR_RESTORE_TIMEOUT_MS = 800;
/** How long after a glide's landing the rows around the end may still be measured, on a slow machine. */
const LANDING_SETTLE_MS = 1000;
/**
 * Frames after a message or its answer has come in, in which the browser may pull the view up: seen
 * in the first three. Few, because a screen reader moves the view too and leaves no input behind.
 */
const COMING_IN_FRAMES = 6;
/** How long after a press or a key a move of the view can still be its doing: a click's jump, the glide of Page Up. */
const HAND_OFF_MS = 300;
/**
 * Whether an input can scroll the transcript of `scroller`: one given in its frame, which holds the
 * scrollbar and the outline too, or a jump said there (`sayReaderJump`). With nothing focused a key
 * scrolls where the reader pressed last, and Tab goes anywhere. After any other input, a panel's
 * button or one in the message box, only layout moves the view.
 */
function canScroll(event: Event, scroller: Element | null): boolean {
  const frame = scroller?.closest('[data-slot="message-scroller"]') ?? scroller;
  if (event.target instanceof Node && frame?.contains(event.target)) return true;
  if (!(event instanceof KeyboardEvent)) return false;
  return event.key === "Tab" || (event.target === document.body && SCROLL_KEYS.has(event.key));
}
/** How long what a line is held for must have stood still to be done: the groups that a search has set
 * off, or a new width (use-far-text.ts). On a slow machine the whole of it can take longer. */
const LINE_SETTLES_MS = 1000;
/** How long the view must have stood still for the word the reader is at to be looked for: longer than between two steps of a wheel. */
const SCROLL_RESTS_MS = 120;
/** Keyboard navigation keys that express explicit user scroll intent inside the transcript. */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/**
 * Measures a transcript block's top/bottom edges relative to the scroll viewport's top edge.
 */
function measureBlockRelativeTop(
  scroller: HTMLElement,
  block: HTMLElement,
): { top: number; bottom: number } {
  const bRect = block.getBoundingClientRect();
  const cRect = scroller.getBoundingClientRect();
  return { top: bRect.top - cRect.top, bottom: bRect.bottom - cRect.top };
}

/**
 * The frame's edges, which are the scroller's own: while the message box grows or shrinks the
 * scroller is drawn on its way along with it, and that is no change of its place.
 */
const edgesOf = (scroller: HTMLElement): Edges => {
  const { top, bottom } = (scroller.parentElement ?? scroller).getBoundingClientRect();
  return { top, bottom };
};

/**
 * How far a held line is from where the reader had it on the screen. The find bar gives its line in
 * the header back as the groups fold, and the transcript's top edge goes up without the text.
 */
function driftOnScreen(scroller: HTMLElement, line: ReadingLine & { edges: Edges }): number | null {
  const drift = driftOf(scroller, line);
  return drift === null ? null : drift + edgeShift(edgesOf(scroller), line.edges);
}

/**
 * Checks whether `items` produces a top-level transcript block matching `targetKey`
 * (`anchor-<id>`, `steer-<id>`, or `turn-<firstId>`), using the exact same grouping rule as
 * `MessageItems`. Used to detect immediately when a saved scroll anchor is absent from the
 * loaded history window (e.g. deleted or still inside an unloaded older page).
 */
function hasTopLevelBlockKey(items: readonly ChatItem[], targetKey: string): boolean {
  let inWorkRun = false;
  let workRunFirstId: number | null = null;
  let turnFirstId: number | null = null;
  let prevSingleTakesImages = false;

  const flushWorkRun = () => {
    if (!inWorkRun || workRunFirstId === null) return;
    if (turnFirstId === null) turnFirstId = workRunFirstId;
    inWorkRun = false;
    workRunFirstId = null;
  };
  const checkAndFlushTurn = (): boolean => {
    flushWorkRun();
    if (turnFirstId === null) return false;
    const matched = `turn-${turnFirstId}` === targetKey;
    turnFirstId = null;
    return matched;
  };

  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    if (isWorkItem(item)) {
      if (!inWorkRun) {
        inWorkRun = true;
        workRunFirstId = item.id;
      }
      prevSingleTakesImages = false;
      continue;
    }
    flushWorkRun();
    if (item.kind === "user_image" && prevSingleTakesImages) {
      continue;
    }
    prevSingleTakesImages = takesImages(item);

    if (item.kind === "user_steering") {
      if (checkAndFlushTurn()) return true;
      if (`steer-${item.id}` === targetKey) return true;
      continue;
    }
    if (item.kind === "user_text" || item.kind === "user_image") {
      if (checkAndFlushTurn()) return true;
      if (`anchor-${item.id}` === targetKey) return true;
      continue;
    }
    if (turnFirstId === null) turnFirstId = item.id;
    if (item.kind === "task_stats" && checkAndFlushTurn()) return true;
  }
  return checkAndFlushTurn();
}

/**
 * Finds the first top-level transcript block intersecting or below the viewport top edge and
 * records its key and pixel offset so scroll position can be restored by message identity even
 * if surrounding block heights change.
 */
function captureAnchorBlock(
  scroller: HTMLElement,
): { anchorBlockKey: string; anchorOffsetPx: number } | null {
  const nodes = scroller.querySelectorAll<HTMLElement>("[data-stream-block]");
  let last: { anchorBlockKey: string; anchorOffsetPx: number } | null = null;
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    const key = node.dataset.streamBlock;
    if (!key) continue;
    const rel = measureBlockRelativeTop(scroller, node);
    // To the fraction: rounded, a place would be off by up to a pixel more on every visit.
    last = { anchorBlockKey: key, anchorOffsetPx: rel.top };
    if (rel.bottom > 0) return last;
  }
  return last;
}
import { openLinkByContributor } from "./link-actions";
import { stoppedTurnMessage, type StoppedMessage } from "./stopped-turn";

/** No reply yet: the read-only actions a first render starts from. */
const NO_ACTIONS: ReadonlyMap<number, A2uiActions> = new Map();

/** Context passed down to nested rendering (pending approvals + approval submit callback + current origin chain). */
export interface StreamRenderContext {
  /** approvalKey(origin, toolCallId) → pending approval (disambiguates by origin when parent/child session tool_call_ids collide). */
  pendingApprovals: ReadonlyMap<string, PendingApproval>;
  /** `id` is that of the question the card showed: another one may have taken its place since. */
  onApprove: (
    toolCallId: string,
    decision: "allow" | "deny",
    origin: string[],
    id?: string,
  ) => Promise<void>;
  /**
   * "Move to background" on an executing tool call: the call hands its work back as a
   * background task and the turn carries on. Only honored on main-session items — a
   * subagent's call belongs to the child Session's environment, which the route does not
   * target (same rule as onRetryNow). The button does not render if this isn't wired up.
   */
  onSendToBackground?: (toolCallId: string) => Promise<void>;
  /** Origin chain at the current render level (empty array for the main session; subagent cards append one level each). */
  origin: string[];
  /**
   * Whether the Task at this level is still running (taskState for the main session, its own
   * running state for a subagent card). The "Reasoning & Tools" group uses this to decide: as
   * long as the model might still call another tool, the trailing group always shows "Running".
   */
  taskRunning: boolean;
  /** Converts this turn's stats into cost (USD) at the current pricing of `model`, the model the turn ran on (the Session's own when the turn names none); returns null when no price is configured (cost is hidden). */
  taskCost?: (stats: TaskStats, model?: { provider: string; modelId: string }) => number | null;
  /**
   * "Retry now" on the live reconnect countdown: skips the remaining backoff wait
   * server-side (POST /retry-now); the line flips to "retrying" when the request_begin
   * arrives. Only honored on main-session items — a subagent's backoff belongs to the
   * child session, which the route does not target.
   */
  onRetryNow?: () => void;
  /** "Give up" on the live reconnect countdown: the ordinary session abort (same call as the Stop button). */
  onGiveUp?: () => void;
  /**
   * "Retry" on the line a run ended on (the fatal error banner, a reconnect line that gave up, or
   * the stop marker): runs the Session once with no new input, so only the unfinished turn's
   * held input is sent (POST /retry); rejects when the server refuses it. Offered only on the
   * stream's last item while no Task runs — anything after it has already resent that input —
   * and only on main-session items, since a subagent's run belongs to the child session, which
   * the route does not target. The button does not render if this isn't wired up.
   */
  onRetry?: () => Promise<void>;
  /**
   * "Edit" beside the stop marker's Retry: puts the message that opened the stopped run back in
   * the composer for the person to change and send again (stopped-turn.ts says which message).
   * Resolves true once it is there, false when the composer refused it. Offered where Retry is,
   * and only when that message was one the person sent. The action does not render if this
   * isn't wired up.
   */
  onEditStopped?: (message: StoppedMessage) => Promise<boolean>;
  /**
   * Opens a failed or retrying model request's details — 「[详情]」 on its line — with the press
   * that helps, when the line has one. On every level (a subagent's request fails the same way).
   * The action does not render if this isn't wired up.
   */
  onShowFailure?: (failure: RequestFailure, press: FailurePress | null) => void;
  /**
   * Opens what helps with a failed request (failure-help.ts): where the model's key is set, the
   * model's own settings, the proxy's, or the model picker. `model` is the model the request went to,
   * null when the records do not say. Offered where Retry is; no button renders if this isn't wired up.
   */
  onFixRequest?: (
    fix: "key" | "settings" | "network" | "model",
    model: { provider: string; modelId: string } | null,
  ) => void;
  /** Which of those settings the person may not change: a failed request then offers another way on. */
  lockedSettings?: LockedSettings;
  /**
   * Opens the Files panel and navigates to this file (a file-summary card's row, or a link in
   * the stream's Markdown naming a Workspace file; takes a Workspace-relative path). The card
   * doesn't render and links keep opening a new tab if this isn't wired up. Must be stable:
   * every rendered link reads it through context (see WorkspaceLinksProvider).
   */
  onOpenFile?: (path: string) => void;
  /** Opens the subagents panel focused on this child session (subagent chip click); `origin` is the ctx.origin at the chip's render level — the child's ancestor chain, excluding its own id. */
  onOpenSubagent?: (sessionId: string, origin: string[]) => void;
  /**
   * The server's subagent listing of the open Session (session id → running, read from each
   * child's Trace by the rule the page applies to the records it holds). A chip falls back to
   * it only for a child whose records this page does not hold (agent-topology.ts childRunning).
   */
  listedSubagents?: ReadonlyMap<string, boolean>;
  /** Opens the Memory panel on its list (memory-changes card header); the button doesn't render if this isn't wired up. */
  onOpenMemory?: () => void;
  /** Opens the Memory panel on this row's memory content (memory-changes card row click); rows render inert if this isn't wired up. */
  onLocateMemoryChange?: (row: MemoryChangeRow) => void;
  /** Keys of changed memory files that no longer exist (deleted after the change): the card drops those rows. Absent while the listing hasn't loaded. */
  deletedMemoryKeys?: ReadonlySet<string>;
  /** Absolute Workspace path of the current Session (used by the file-summary card to normalize body paths). */
  workspace?: string | null;
  /** Which of the files its replies name exist; the card doesn't render if this isn't wired up. */
  files?: NamedFiles;
  /**
   * What a menu on a file does with the Workspace's files: the address to download one from, and
   * showing it in its folder. A file's menu keeps to its path if this isn't wired up.
   */
  fileActs?: { url: (path: string) => string; reveal: (path: string) => void };
  /** Creates a new root Session through the selected completed assistant turn. */
  onFork?: (target: ForkTarget) => Promise<void>;
  /**
   * The actions of the reply whose blocks take input: `interactive` set, `fill` putting the
   * picked text in this conversation's composer (an empty fill, a choice's "Other…", empties
   * it), `lang` the interface language, and `drafts` + `draftScope` keeping a form's or a
   * multi-select's answers in progress across a reload. Honored for the main conversation only,
   * and there for the latest reply with nothing said after it (see a2ui-reply.ts); every other
   * reply gets the same language with input off, no drafts, and the text of the message that
   * answered it, which its blocks read their answers back from (a2ui-answered.ts). Must keep its
   * identity while its inputs do: the blocks read it through context, past the memoized
   * Markdown, so a fresh object per render would re-render every block on every stream frame.
   */
  a2uiActions?: A2uiActions;
  /**
   * Unfolds the values a history window carried folded (a tool's output, a long argument, a
   * thinking block) when their row is opened. Absent, a folded row keeps its preview.
   */
  bodies?: ElidedBodies;
}

/**
 * Whether the image items right behind this one belong to the same message: a prompt the person
 * wrote (its text arrives first, its images as separate items behind it), or the first image of a
 * prompt that had no text. A harness input or a source block that renders as a banner carries no
 * images of its own.
 */
function takesImages(item: ChatItem): boolean {
  if (item.kind === "user_image") return true;
  if (item.kind !== "user_text" || item.sender === "harness") return false;
  const body = parseUserMessageBody(item.text);
  return body !== null && body.backgroundDone !== true;
}

/** Pure list rendering (reused recursively inside subagent cards): consecutive thinking + tool-call items are aggregated into one "Reasoning & Tools" group. */
export function MessageItems({ items, ctx }: { items: ChatItem[]; ctx: StreamRenderContext }) {
  // Split into segments first — group (consecutive thinking + tool calls) or single (everything
  // else) — then render. ActivityGroup needs to know whether it's the last segment (current turn
  // still in progress) to decide its default expanded/collapsed state. A prompt's images arrive as
  // image items right behind its text; they join the prompt's segment, so the message draws them
  // as one row above its text with one footer, the way the composer showed them.
  type Seg =
    { type: "group"; items: ChatItem[] } | { type: "single"; item: ChatItem; images?: string[] };
  const segs: Seg[] = [];
  /** Whether a group's line says that the run was stopped. */
  const saysStopped = (seg: Seg | undefined): boolean =>
    seg?.type === "group" &&
    seg.items.some(
      (item) =>
        (item.kind === "thinking" || item.kind === "tool_call" || item.kind === "reconnect") &&
        item.workOutcome?.state === "stopped",
    );
  let run: ChatItem[] = [];
  const flushRun = () => {
    if (run.length > 0) {
      segs.push({ type: "group", items: run });
      run = [];
    }
  };
  for (const item of items) {
    if (isWorkItem(item)) run.push(item);
    else {
      flushRun();
      const prev = segs[segs.length - 1];
      if (item.kind === "user_image" && prev?.type === "single" && takesImages(prev.item)) {
        (prev.images ??= []).push(item.imageUrl);
        continue;
      }
      segs.push({ type: "single", item });
    }
  }
  flushRun();

  // A reply's choice or form takes input only as the main conversation's open question
  // (a2ui-reply.ts; the subagent panel spreads this ctx under its own origin). Every other
  // reply gets the same language with input off and the message that answered it
  // (a2ui-answered.ts). The model mutates the items in place, so this is derived on every
  // render; each reply keeps last render's actions object while its answer and language do,
  // so its blocks do not re-render on every stream frame.
  const live = ctx.a2uiActions;
  const liveReply =
    live !== undefined ? items[interactiveReplyIndex(items, ctx.origin)] : undefined;
  const keptActions = useRef(NO_ACTIONS);
  // Only the main conversation's top level enters; nested renders (a subagent card) have none.
  const enterCtx = useContext(EnterRefContext);
  const virtualCtx = useContext(VirtualScrollContext);
  const enter = ctx.origin.length === 0 ? enterCtx : null;
  const still =
    live === undefined ? undefined : readOnlyActions(keptActions.current, items, live.lang);
  if (still !== undefined) keptActions.current = still;

  // The one place the line a run ended on may offer Retry.
  const { at: tailAt, switchedTo } = runEnd(items, ctx.taskRunning);
  const tail = items[tailAt];
  // A stop marker there may also offer Edit: the message the stopped run holds, if any.
  const stopped = tail?.kind === "abort" ? stoppedTurnMessage(items, tailAt) : null;

  const renderSeg = (seg: Seg, i: number): ReactNode =>
    seg.type === "group" ? (
      <SessionWorkGroup
        key={`wg-${seg.items[0]!.id}`}
        items={seg.items}
        ctx={ctx}
        isLast={i === segs.length - 1}
      />
    ) : seg.item.kind === "assistant_text" && live !== undefined && still !== undefined ? (
      // Every reply gets a provider and only its value moves between the two: when the user
      // answers, the question's reply changes a context value rather than its place in the
      // tree, so it is not remounted (no Markdown re-parse, no diagram re-render), and only
      // the blocks of a reply whose value changed re-render.
      <A2uiActionsProvider
        key={seg.item.id}
        value={seg.item === liveReply ? live : still.get(seg.item.id)!}
      >
        <MessageItem item={seg.item} ctx={ctx} />
      </A2uiActionsProvider>
    ) : seg.item.kind === "task_stats" && enter !== null ? (
      // The turn's footer (its stats, copy and the Task's file and memory cards) lands in a turn
      // that is already on screen: it rises in at the end like a new message, where a footer that
      // comes with its turn does not.
      <div key={seg.item.id} ref={enter.foot}>
        <MessageItem item={seg.item} ctx={ctx} last={seg.item === tail} />
      </div>
    ) : (
      <MessageItem
        key={seg.item.id}
        item={seg.item}
        ctx={ctx}
        last={seg.item === tail}
        {...(seg.item === tail && stopped !== null ? { stopped } : {})}
        {...(seg.item.kind === "abort" && saysStopped(segs[i - 1]) ? { told: true } : {})}
        {...(seg.item === tail && switchedTo !== undefined ? { switchedTo } : {})}
        {...(seg.images !== undefined ? { images: seg.images } : {})}
      />
    );

  /**
   * Each turn's AI-side content (reply, reasoning-and-tools group, compaction banner, ...) plus
   * its trailing stats row shares a single group container. The stats row is that turn's footer
   * (timestamp and copy button live there, and the whole row is transparent by default), so
   * hovering **any** content within the turn must be able to reveal it.
   *
   * The stats row can't simply be paired with the adjacent assistant reply — if compaction
   * happens mid-turn, the compaction banner gets inserted between them (items:
   * assistant_text → compaction → task_stats), breaking the pairing instantly. The stats row
   * would then become a strip that's both invisible and unhoverable (the element's own `group`
   * class doesn't apply to itself: group-hover is a descendant selector).
   *
   * The container is created as soon as the turn's **first** segment appears, keyed by that
   * segment's id, and the key never changes afterward. If we waited for the stats row to arrive
   * before moving already-rendered groups into a new container, React would treat it as a
   * position change — unmount and remount — and the ActivityGroup and tool-card expanded states
   * (each backed by its own internal useState) would reset instantly: any tool details the user
   * had manually expanded would collapse the moment the reply finishes.
   *
   * User messages never enter this container: they have their own footer, and including them
   * would make hovering a user message also light up the AI's stats row. A steer is one of them:
   * it is drawn as the person's message, so the reply around it splits into two containers, and
   * the Task's stats row surfaces with the part after it.
   */
  const estimateSeg = (seg: Seg): { height: number; chars: number } => {
    if (seg.type === "group") return { height: 52, chars: 120 };
    const item = seg.item;
    if (item.kind === "assistant_text") {
      const len = item.text.length;
      const newlines = item.text.match(/\n/g)?.length ?? 0;
      const fences = (item.text.match(/```/g)?.length ?? 0) >> 1;
      const lines = Math.max(newlines + 1, Math.ceil(len / 72));
      return { height: Math.min(2800, 48 + lines * 24 + fences * 64), chars: len };
    }
    if (item.kind === "user_text" || item.kind === "user_steering") {
      const len = item.text.length;
      const lines = Math.max(1, Math.ceil(len / 68));
      const imgPx = (seg.images?.length ?? 0) * 160;
      return { height: Math.min(800, 56 + lines * 22 + imgPx), chars: len };
    }
    if (item.kind === "user_image") return { height: 200, chars: 40 };
    return { height: 48, chars: 60 };
  };
  const blocks: TranscriptRow[] = [];
  const feet = new Set<string>();
  let turn: { seg: Seg; i: number }[] = [];
  const flushTurn = () => {
    if (turn.length === 0) return;
    const first = turn[0]!.seg;
    const key = `turn-${first.type === "group" ? first.items[0]!.id : first.item.id}`;
    const body = turn;
    turn = [];
    const lastSeg = body[body.length - 1]!.seg;
    if (lastSeg.type === "single" && lastSeg.item.kind === "task_stats") feet.add(key);
    let estHeight = 0;
    let estChars = 0;
    for (const t of body) {
      const c = estimateSeg(t.seg);
      estHeight += c.height;
      estChars += c.chars;
    }
    blocks.push({
      key,
      estHeight: Math.max(48, estHeight),
      estChars,
      render: () => (
        <div
          key={key}
          ref={enter?.row}
          data-stream-block={ctx.origin.length === 0 ? key : undefined}
          className="group"
        >
          {body.map((t) => renderSeg(t.seg, t.i))}
        </div>
      ),
    });
  };

  for (let i = 0; i < segs.length; i++) {
    const seg = segs[i]!;
    const isUserMsg =
      seg.type === "single" && (seg.item.kind === "user_text" || seg.item.kind === "user_image");
    if (seg.type === "single" && seg.item.kind === "user_steering") {
      // The person's message, but no outline entry: a steer starts no Task (outline-model.ts).
      // A delivery that took the place of its queued row is drawn at once, in the same update
      // the row leaves, with no entrance.
      flushTurn();
      const segIdx = i;
      const steer = seg.item;
      const key = `steer-${steer.id}`;
      const rise = steer.replacesPending === true ? undefined : enter?.row;
      const cost = estimateSeg(seg);
      blocks.push({
        key,
        estHeight: cost.height,
        estChars: cost.chars,
        render: () =>
          ctx.origin.length === 0 ? (
            <div key={key} ref={rise} data-stream-block={key}>
              {renderSeg(seg, segIdx)}
            </div>
          ) : (
            renderSeg(seg, segIdx)
          ),
      });
      continue;
    }
    if (isUserMsg) {
      flushTurn();
      const segIdx = i;
      const key = `anchor-${seg.item.id}`;
      const inPlace = seg.item.kind === "user_text" && seg.item.replacesPending === true;
      const rise = inPlace ? undefined : enter?.row;
      const cost = estimateSeg(seg);
      blocks.push({
        key,
        anchorId: ctx.origin.length === 0 ? seg.item.id : undefined,
        estHeight: cost.height,
        estChars: cost.chars,
        render: () =>
          ctx.origin.length === 0 ? (
            <div key={key} ref={rise} data-outline-anchor={seg.item.id} data-stream-block={key}>
              {renderSeg(seg, segIdx)}
            </div>
          ) : (
            renderSeg(seg, segIdx)
          ),
      });
      continue;
    }
    turn.push({ seg, i });
    // Stats row = end of this turn; seal the container here. Anything after belongs to the next turn.
    if (seg.type === "single" && seg.item.kind === "task_stats") flushTurn();
  }
  flushTurn();

  // Written for the rows' refs, which a commit attaches before this effect runs: until then the
  // rows of the commit before are the ones on screen.
  if (enter !== null) {
    enter.keys.current.now = {
      rows: new Map(blocks.map((b, i) => [b.key, i])),
      feet,
      last: blocks[blocks.length - 1]?.key ?? null,
    };
  }
  useLayoutEffect(() => {
    if (enter !== null) enter.keys.current.shown = enter.keys.current.now;
  });

  if (ctx.origin.length === 0 && virtualCtx !== null && typeof ResizeObserver !== "undefined") {
    return (
      <TranscriptRows
        blocks={blocks}
        showAll={virtualCtx.disabled}
        scrollRef={virtualCtx.scrollRef}
        isFollowing={virtualCtx.isFollowing}
        savedHeights={virtualCtx.savedHeights}
        initialAnchorKey={virtualCtx.initialAnchorKey}
        initialAnchorOffsetPx={virtualCtx.initialAnchorOffsetPx}
        hasPendingAnchorRestore={virtualCtx.hasPendingAnchorRestore}
        restoreEpoch={virtualCtx.restoreEpoch}
        preparePrependAnchor={virtualCtx.preparePrependAnchor}
        filledAbove={virtualCtx.filledAbove}
        evenOutRef={virtualCtx.evenOutRef}
      />
    );
  }

  return <>{blocks.map((b) => b.render())}</>;
}

/** Scroll-up backfill wiring (windowed history): state + trigger for the top-of-stream affordance. */
export interface OlderHistoryControls {
  /** Older windows exist beyond the loaded history (scrolling near the top triggers onLoad). */
  hasMore: boolean;
  /** A backfill request is in flight (spinner row). */
  loading: boolean;
  /** The last backfill failed (retry row); null = fine. */
  error: string | null;
  /** What the failed backfill threw: a defect (not the reader's to fix) offers 「[报告问题]」. */
  errorCause?: unknown;
  /** Number of windows already prepended: the prepend signal for scroll anchoring, and >0 gates the beginning-of-history marker (a session that fit one window shows no extra chrome). */
  prependedCount: number;
  onLoad: () => void;
  /**
   * Reads running behind the transcript: an older window coming over (its progress replaces the
   * spinner), and the rest of the conversation syncing behind the first paint (a line in the
   * row while nothing else is in it). Absent or null for a Session on this server.
   */
  transfer?: Pick<HistoryTransfer, "older" | "fill">;
  /**
   * A window was loaded because the reader scrolled up past the Tasks the conversation opened
   * on: only then does reaching the beginning say so. Absent = true (every window counts).
   */
  beyondTail?: boolean;
  /** Changes when the transcript was read again and took its own place: the reader stays put. */
  rereads?: number;
  /**
   * Older history no longer loads by itself (the page holds as much as it loads unasked, see
   * HISTORY_AUTO_LOAD_BYTES): scrolling to the top loads nothing, and the row offers Load
   * earlier, one window per press.
   */
  held?: boolean;
}

/**
 * Back-to-bottom (shown once the reader scrolls away from content below the fold): it floats just
 * above the composer; a click returns to the bottom and re-enters follow, so the view keeps
 * tracking the live stream. It fades in and out (DESIGN.md §Motion, presence), out of reach while
 * it leaves.
 *
 * It is not there while an approval's answers stand where it would (`covers`): it would lie on Deny.
 *
 * A component of its own, reading its flags itself, so coming and going (the frame the composer
 * folds in) renders the button and not the transcript.
 */
function JumpToLatest({ flag, covers, onJump }: { flag: Flag; covers: Flag; onJump: () => void }) {
  const wanted = useFlag(flag);
  const shown = !useFlag(covers) && wanted;
  const ref = useRef<HTMLButtonElement | null>(null);
  if (!usePresence(ref, shown, false)) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        // The trigger stamps its own data-slot over the button's; the kit places the floating
        // button by its slot, so the trigger carries it.
        data-slot="message-scroller-floating-button"
        render={
          // The kit's scroll-to-end control: opaque, above the scroller's foot, off the reading
          // line. This stream keeps its own follow rules (wheel-first pause, the glide back), so it
          // is the floating button with no scroll behaviour of its own, not MessageScrollerButton.
          <MessageScrollerFloatingButton
            ref={ref}
            type="button"
            inert={!shown || undefined}
            aria-label={S.chat.jumpToLatest}
            onClick={onJump}
          />
        }
      >
        <ArrowDownIcon />
      </TooltipTrigger>
      <TooltipContent>{S.chat.jumpToLatest}</TooltipContent>
    </Tooltip>
  );
}

/**
 * Whether the answers of an approval in `view` are in sight at its foot, where the button back to the
 * latest stands. Answers still below the foot don't count: the button is the way to them.
 */
function answersAtFoot(view: HTMLElement): boolean {
  const foot = view.getBoundingClientRect().bottom;
  return [...view.querySelectorAll("[data-slot=confirmation-actions]")].some((row) => {
    const { top, height } = row.getBoundingClientRect();
    const card = row.closest("[data-slot=confirmation]") ?? row;
    // The button is as high as the answers and a quarter of that above the foot; the rest is air.
    return top < foot && card.getBoundingClientRect().bottom > foot - height * 1.5;
  });
}

/** Distance from the top (px) at which scrolling starts fetching the previous history window. */
const OLDER_TRIGGER_PX = 300;

export const MessageStream = memo(function MessageStream({
  items,
  version,
  ctx,
  scrollElRef,
  outline,
  older,
  onAddExcerpt,
  findRegion = "conversation",
  questionVisit = null,
}: {
  items: ChatItem[];
  /** View-model version number (a repaint signal for in-place updates that also drives auto-scroll). */
  version: number;
  ctx: StreamRenderContext;
  /** Mirrors the scroll container element out to the owner (the conversation outline's jump/scrollspy target). */
  scrollElRef?: RefObject<HTMLDivElement | null>;
  /**
   * Overlay slot rendered inside the stream's positioning wrapper (the conversation
   * outline's tick rail): the rail must span exactly the stream area — not the composer —
   * and anchor its absolute positioning to this wrapper, which only this component owns.
   */
  outline?: ReactNode;
  /** Scroll-up backfill of older history windows; omitted = the whole transcript is loaded (no top affordance). */
  older?: OlderHistoryControls;
  /** Stages a selection in the composer. Read-only transcripts offer Copy alone. */
  onAddExcerpt?: (reference: ComposerReference) => void;
  /** The visit that asks to see the approval that waits (open-at-question.ts). */
  questionVisit?: string | null;
  /**
   * The find-in-page region this transcript is (`data-find-region`). The main conversation and
   * the subagent panel are two of them, and the bar tells them apart by this value alone
   * (components/find/find-bar.tsx), which is why it is a prop rather than a constant.
   */
  findRegion?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // The same node for the rows in it, kept while the page is off screen: when it comes back, their
  // layout effects run before React gives `scrollRef` the node again.
  const rowsScrollerRef = useRef<HTMLDivElement>(null);
  // The Router's navigate, handed to the rendered links: an internal route (any page of the live
  // page table — a conversation, /org…, a workbench) is one the Router made, with its history
  // entry and its unsaved-form guard.
  const navigate = useNavigate();
  // The line the reader is at, held while the page changes around it: a search of this region opens
  // its collapsed work groups (lib/find-expand.ts), or the rest of a transcript come back to is
  // mounted above it (`filling`), slice by slice, or the transcript gets another width. There is one
  // line for all of these: what comes while it is held only holds it longer.
  // `put`: the position the view was given to hold it. For a search `touched` says whether the reader
  // has acted since it began, and `height` how high the transcript was when the view was put there.
  const heldLineRef = useRef<
    | (ReadingLine & {
        until: number;
        edges: Edges;
        put: number;
        filling?: boolean;
        touched?: boolean;
        height?: number;
        /** Its word is still to be found, once it is back in its place (`restingLineRef`). */
        inPassing?: boolean;
      })
    | null
  >(null);
  const revealed = useRegionRevealed(scrollRef, findRegion, (at) => {
    const el = scrollRef.current;
    const line = el === null || followRef.current?.snaps ? null : readingWord(el, at);
    heldLineRef.current =
      el === null || line === null
        ? null
        : {
            ...line,
            until: Infinity,
            edges: seenEdges(el),
            put: el.scrollTop,
            touched: false,
            height: el.scrollHeight,
          };
  });
  const revealedForFind = revealed !== null;
  const revealedForFindRef = useRef(revealedForFind);
  revealedForFindRef.current = revealedForFind;
  const selectionMenu = useStreamSelectionMenu(onAddExcerpt, items, ctx);
  // Painted: the first frame after the conversation first showed messages; reset on hide and
  // unmount, so rows that joined while it was off screen are there when it comes back.
  const paintedRef = useRef(false);
  const hasItems = items.length > 0;
  useEffect(() => {
    if (!hasItems) return;
    const frame = requestAnimationFrame(() => {
      paintedRef.current = true;
    });
    return () => {
      cancelAnimationFrame(frame);
      paintedRef.current = false;
    };
  }, [hasItems]);
  const rowKeysRef = useRef({ now: NO_ROWS, shown: NO_ROWS });
  const enterContextValue = useMemo<EnterContextValue>(
    () => ({
      keys: rowKeysRef,
      row: (el) => {
        const key = el?.dataset.streamBlock;
        if (!el || key === undefined || !paintedRef.current) return;
        const { now, shown } = rowKeysRef.current;
        const end = shown.last === null ? undefined : now.rows.get(shown.last);
        if (end !== undefined && now.rows.get(key)! > end) riseIn(el);
      },
      // A turn's footer enters on its own only into a turn already there: when the turn arrives
      // with it, the turn's own rise carries both.
      foot: (el) => {
        const turn = el?.closest<HTMLElement>("[data-stream-block]")?.dataset.streamBlock;
        if (!el || turn === undefined || !paintedRef.current) return;
        const { shown } = rowKeysRef.current;
        if (shown.rows.has(turn) && !shown.feet.has(turn)) riseIn(el);
      },
    }),
    [],
  );
  const rawSessionUi = useSessionUiContext();
  const sessionUi = ctx.origin.length === 0 ? rawSessionUi : null;
  const sessionUiRef = useRef(sessionUi);
  sessionUiRef.current = sessionUi;
  const mountReleaseGenRef = useRef<{ id: string | null; gen: number }>({
    id: sessionUi?.sessionId ?? null,
    gen: sessionUi ? getSessionReleaseGen(sessionUi.sessionId) : 0,
  });
  if (mountReleaseGenRef.current.id !== (sessionUi?.sessionId ?? null)) {
    mountReleaseGenRef.current = {
      id: sessionUi?.sessionId ?? null,
      gen: sessionUi ? getSessionReleaseGen(sessionUi.sessionId) : 0,
    };
  }
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const savedScrollOnMountRef = useRef<SessionScrollUiState | null | undefined>(undefined);
  if (savedScrollOnMountRef.current === undefined) {
    savedScrollOnMountRef.current = sessionUi
      ? (readSessionUiSnapshot(sessionUi.scopeKey, sessionUi.sessionId)?.scroll ?? null)
      : null;
  }
  const savedHeights = useMemo(
    () =>
      sessionUi
        ? (ensureSessionUiSnapshot(sessionUi.scopeKey, sessionUi.sessionId)?.blockHeights ?? null)
        : null,
    [sessionUi],
  );
  const pendingRestoreAnchorRef = useRef<SessionScrollUiState | null>(
    savedScrollOnMountRef.current?.following === false ? savedScrollOnMountRef.current : null,
  );
  const restoreTimeoutRef = useRef<number | null>(null);
  const [restoreEpoch, setRestoreEpoch] = useState(0);
  const pendingAnchorKey = pendingRestoreAnchorRef.current?.anchorBlockKey ?? null;
  const anchorMissingInLoadedItems =
    items.length > 0 && pendingAnchorKey !== null && !hasTopLevelBlockKey(items, pendingAnchorKey);
  const anchorMissingRef = useRef(anchorMissingInLoadedItems);
  anchorMissingRef.current = anchorMissingInLoadedItems;
  const lastSavedScrollRef = useRef<SessionScrollUiState | null>(savedScrollOnMountRef.current);
  const hasPendingAnchorRestore = useCallback(
    () => pendingRestoreAnchorRef.current !== null && !anchorMissingRef.current,
    [],
  );
  // Not on the way down to the latest message either: rows mounted above the screen would push
  // back what glides past. They come in once the view has landed and holds its end.
  const isFollowing = useCallback(
    () => followRef.current?.snaps === true && !returningRef.current,
    [],
  );
  const following = useMemo(
    () => ({
      isFollowing,
      isHeld: () => followRef.current?.held === true,
      placed: () => {
        if (scrollRef.current) followRef.current?.placed(metricsOf(scrollRef.current));
      },
    }),
    [isFollowing],
  );
  const wayToEnd = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !followRef.current?.snaps) return 0;
    return Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop);
  }, []);
  const preparePrependAnchor = useCallback(() => {
    const el = scrollRef.current;
    if (!el || followRef.current?.snaps) return;
    // One line for all the slices: each is drawn some time after it was asked for, and what is read
    // in between is where the browser put the text, to a whole pixel.
    const line = heldLineRef.current ?? readingLine(el);
    if (line === null) return;
    const { top, bottom } = placeRef.current ?? edgesOf(el);
    heldLineRef.current = {
      until: 0,
      edges: { top, bottom },
      put: el.scrollTop,
      ...line,
      filling: true,
    };
  }, []);
  /** The last rows above are in: held once more, for them, and then let go. */
  const filledAbove = useCallback(() => {
    if (heldLineRef.current?.filling) heldLineRef.current.filling = false;
  }, []);
  /** Set by the rows: makes up for the part of a pixel that a scroll position can't have. */
  const evenOutRef = useRef<(() => void) | null>(null);
  const initialAnchorKey =
    !anchorMissingInLoadedItems && pendingRestoreAnchorRef.current !== null
      ? pendingRestoreAnchorRef.current.anchorBlockKey
      : null;
  const initialAnchorOffsetPx = pendingRestoreAnchorRef.current?.anchorOffsetPx ?? 0;
  const virtualScrollValue = useMemo(
    () => ({
      scrollRef: rowsScrollerRef,
      disabled: revealed === "all",
      isFollowing,
      savedHeights,
      initialAnchorKey,
      initialAnchorOffsetPx,
      hasPendingAnchorRestore,
      restoreEpoch,
      preparePrependAnchor,
      filledAbove,
      evenOutRef,
    }),
    [
      revealed,
      isFollowing,
      savedHeights,
      initialAnchorKey,
      initialAnchorOffsetPx,
      hasPendingAnchorRestore,
      restoreEpoch,
      preparePrependAnchor,
    ],
  );
  // The main conversation only: a subagent's stream in its panel would repeat its approvals.
  const announcement = useTranscriptAnnouncement(
    items,
    ctx.pendingApprovals,
    ctx.origin.length === 0,
  );
  // An upward-swipe intent immediately exits auto-follow; scrolling back near the bottom resumes it — see stream-follow.ts (#75) for the exact rule.
  const followRef = useRef<StreamFollow | null>(null);
  const untouched = useRef(savedScrollOnMountRef.current?.following !== false);
  /** The reader has pressed or turned the wheel since the glide began: it does not end that. */
  const grabbed = useRef(false);
  /** A finger or the mouse is down and may hold the scrollbar, which does not say when it is let go. */
  const pressed = useRef(false);
  const landedAt = useRef(-Infinity);
  /** A message or its answer has come in within the last `COMING_IN_FRAMES`. */
  const comingIn = useRef(false);
  /** A glide has just landed, or a message or its answer come in, and nobody has acted since: see stream-follow.ts. */
  const settling = () =>
    untouched.current &&
    (comingIn.current || performance.now() - landedAt.current < LANDING_SETTLE_MS);
  if (followRef.current === null) {
    const nextFollow = createStreamFollow(() => untouched.current, settling);
    if (savedScrollOnMountRef.current?.following === false) {
      // Restore paused-follow state without changing createStreamFollow's public signature.
      nextFollow.wheel(-1);
    }
    followRef.current = nextFollow;
  }
  const follow = followRef.current;
  const writingRef = useRef(ctx.taskRunning);
  writingRef.current = ctx.taskRunning;
  // Back-to-bottom button visibility (a flag beside the follow object, which mutates outside React):
  // shown only when follow is off AND there is actually content below the fold. The second
  // condition matters: a wheel-up flick over a list that already fits the viewport exits follow
  // (stream-follow.ts keeps that rule deliberately) but must not surface a "jump to latest"
  // button with nothing to jump to. Synced after every event that can change either input
  // (wheel-up at the very top fires no scroll event, so syncing on scroll alone is not enough)
  // and in the version effect (content growing while unstuck fires no scroll event either).
  const [jump] = useState(() => createFlag());
  // Beside `jump`, which also says whether the view holds its place as the content grows.
  const [covers] = useState(() => createFlag());
  const approvalsRef = useRef(ctx.pendingApprovals);
  approvalsRef.current = ctx.pendingApprovals;
  /**
   * Animated-return phase (back-to-bottom clicked, glide in flight). The glide is a
   * self-driven rAF loop rather than native scrollTo({behavior:"smooth"}) for two
   * live-tested reasons: (1) re-aiming a native smooth scroll on every stream commit resets
   * its easing, capping descent below a fast stream's growth rate — the return then never
   * arrives; (2) an in-flight native smooth scroll cannot be interrupted, so a wheel-up
   * cancel would keep dragging the user downward for hundreds of ms. The rAF loop chases the
   * LIVE bottom each frame with a velocity floor above any realistic growth rate, and
   * cancelling it stops the descent within a frame. While returning, the button stays hidden
   * and the stick snap must not fire (an instant snap on the next commit would kill the glide).
   */
  const returningRef = useRef(false);
  const returnRafRef = useRef<number | null>(null);
  const cancelReturn = () => {
    if (returnRafRef.current !== null) {
      cancelAnimationFrame(returnRafRef.current);
      returnRafRef.current = null;
    }
    returningRef.current = false;
  };
  useEffect(() => () => cancelReturn(), []);
  /** Local previous scrollTop, only for detecting the user fighting the return animation upward (the follow object keeps its own). */
  const lastTopRef = useRef<number | null>(null);
  /** Where the view stands on the page, to hold the text there when something above it goes. */
  const placeRef = useRef<Place | null>(null);
  /**
   * The edges the text on screen goes with: the last ones it was placed by. As a page is left its
   * header has given the find bar's line back already, and the text has not been moved yet.
   */
  const seenEdges = (el: HTMLElement): Edges => {
    const { top, bottom } = placeRef.current ?? edgesOf(el);
    return { top, bottom };
  };
  const syncJump = () => {
    const el = scrollRef.current;
    jump.set(
      !returningRef.current &&
        !follow.stick &&
        el !== null &&
        el.scrollHeight - el.scrollTop - el.clientHeight > 1,
    );
    covers.set(jump.get() && el !== null && approvalsRef.current.size > 0 && answersAtFoot(el));
  };

  useOlderArriving(
    scrollRef,
    older !== undefined && older.hasMore && older.loading && older.error === null,
  );
  // A conversation opens on the newest messages that fit one small read, and the ones before them
  // join above. Where that first part is shorter than the window it stands at the foot, by the
  // message box, from its first frame on: what joins above it moves nothing. It stays there when
  // nothing more comes, so a conversation that is short as a whole does not go up either.
  // Not asked when this mounts: the page draws it, unseen, before its messages are read.
  const [fromFoot, setFromFoot] = useState(false);
  if (!fromFoot && older?.hasMore === true) setFromFoot(true);

  /** Held refs for prepend scroll anchoring (see the layout effect below). */
  const olderRef = useRef(older);
  olderRef.current = older;
  const lastPrependedRef = useRef(older?.prependedCount ?? 0);
  // Read before the commit that puts the transcript read again on screen: the old one still is.
  const lastRereadsRef = useRef(older?.rereads);
  const readingPlaceRef = useRef<ReadingPlace | null>(null);
  if (older?.rereads !== lastRereadsRef.current && scrollRef.current !== null)
    readingPlaceRef.current = readingPlace(scrollRef.current);
  const lastHeightRef = useRef(0);
  /**
   * Where the oldest loaded prompt sat in the viewport at the last scroll or commit: what
   * a prepend restores. A window landing above pushes it down by the window's height, and
   * the browser's own scroll anchoring may or may not have compensated already (it does
   * away from the top, never at scroll offset 0), so the correction is measured on the
   * node itself rather than assumed from the height delta — which would apply it twice.
   */
  const anchorRef = useRef<{ id: string; top: number } | null>(null);
  const recordAnchor = (el: HTMLDivElement) => {
    if (!olderRef.current?.hasMore) {
      anchorRef.current = null;
      return;
    }
    const node = el.querySelector<HTMLElement>("[data-outline-anchor]");
    anchorRef.current =
      node === null
        ? null
        : { id: node.dataset.outlineAnchor ?? "", top: node.getBoundingClientRect().top };
  };

  /** Near the top of loaded history: fetch the previous window (loading/error states gate re-triggering; the retry row is click-driven). */
  const maybeLoadOlder = (el: HTMLDivElement) => {
    const o = olderRef.current;
    if (!o || !o.hasMore || o.loading || o.error !== null || o.held === true) return;
    if (el.scrollTop < OLDER_TRIGGER_PX) o.onLoad();
  };

  const anchorSaveRafRef = useRef<number | null>(null);
  const cancelAnchorSaveRaf = () => {
    if (anchorSaveRafRef.current !== null) {
      cancelAnimationFrame(anchorSaveRafRef.current);
      anchorSaveRafRef.current = null;
    }
  };
  /** The width the transcript was last laid out at, as far as this page has heard. */
  const widthRef = useRef(0);
  /**
   * The word that a reader who has scrolled up is at. The browser holds the text by itself, but not
   * where the transcript's own sides change with its width, and it goes by a block, not by the rows
   * of words in it. The same word is kept from one width to the next: there and back moves nothing.
   * To find it the page is asked what stands at one place after the other, which is too much for
   * every frame of a scroll: while it runs only the line is noted (`inPassing`).
   */
  const restingLineRef = useRef<(ReadingLine & { edges: Edges; inPassing: boolean }) | null>(null);
  const restTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const noteLine = (el: HTMLDivElement): ReadingLine | null => {
    const inPassing = restTimerRef.current !== null;
    const line = inPassing ? readingLine(el) : readingWord(el);
    // Between two widths the text may stand elsewhere already, and nobody has scrolled there.
    if (heldLineRef.current === null && el.clientWidth === widthRef.current)
      restingLineRef.current = line === null ? null : { ...line, edges: seenEdges(el), inPassing };
    return line;
  };
  /** The view has moved. Once it stands still the word is looked for. */
  const noteWordAtRest = () => {
    if (restTimerRef.current !== null) clearTimeout(restTimerRef.current);
    restTimerRef.current = setTimeout(() => {
      restTimerRef.current = null;
      const el = scrollRef.current;
      if (el !== null && el.scrollHeight > 0 && !follow.stick && heldLineRef.current === null)
        noteLine(el);
    }, SCROLL_RESTS_MS);
  };
  useEffect(
    () => () => {
      if (restTimerRef.current !== null) clearTimeout(restTimerRef.current);
      restTimerRef.current = null;
    },
    [],
  );
  /** The transcript has been laid out: at another width, the reader's word is held where it was. */
  const holdAtNewWidth = (el: HTMLDivElement) => {
    const width = el.clientWidth;
    const isRewrapped = widthRef.current !== 0 && width !== widthRef.current;
    widthRef.current = width;
    if (follow.snaps || returningRef.current || pendingRestoreAnchorRef.current !== null) return;
    const held = heldLineRef.current;
    const resting = restingLineRef.current;
    if (held === null && resting !== null && isRewrapped) {
      const until = performance.now() + LINE_SETTLES_MS;
      heldLineRef.current = { ...resting, until, put: el.scrollTop };
    } else if (held !== null && isRewrapped) {
      held.until = Math.max(held.until, performance.now() + LINE_SETTLES_MS);
    } else if (
      held === null &&
      (resting === null ||
        // Another line was held as the scroll came to rest, or the conversation was left just then.
        (resting.inPassing && restTimerRef.current === null) ||
        Math.abs(driftOnScreen(el, resting) ?? Infinity) >= 0.5)
    ) {
      noteLine(el);
    }
  };
  const persistScrollNow = (
    el: HTMLDivElement | null,
    allowUnmeasured = false,
    line?: ReadingLine | null,
  ) => {
    const ui = sessionUiRef.current;
    if (!ui || pendingRestoreAnchorRef.current !== null) return;
    if (getSessionReleaseGen(ui.sessionId) !== mountReleaseGenRef.current.gen) return;
    if (follow.stick) {
      const next: SessionScrollUiState = {
        following: true,
        anchorBlockKey: null,
        anchorOffsetPx: 0,
      };
      lastSavedScrollRef.current = next;
      const snap = ensureSessionUiSnapshot(ui.scopeKey, ui.sessionId);
      if (snap) snap.scroll = next;
      return;
    }
    if (!el) return;
    // During <Activity mode="hidden">, display:none collapses scrollHeight to 0; skip measuring
    // so we keep the last visible message-anchored position intact.
    if (!allowUnmeasured && el.scrollHeight === 0 && lastSavedScrollRef.current !== null) return;
    const captured = captureAnchorBlock(el);
    if (captured === null) return;
    const next: SessionScrollUiState = {
      following: false,
      anchorBlockKey: captured.anchorBlockKey,
      anchorOffsetPx: captured.anchorOffsetPx,
      edges: seenEdges(el),
    };
    const at = line === undefined ? readingLine(el) : line;
    const row = at?.line.closest<HTMLElement>("[data-stream-block]");
    if (at !== null && row?.dataset.streamBlock === captured.anchorBlockKey)
      next.line = { ...saveLine(row, at), found: revealedForFindRef.current };
    lastSavedScrollRef.current = next;
    const snap = ensureSessionUiSnapshot(ui.scopeKey, ui.sessionId);
    if (snap) snap.scroll = next;
  };
  const schedulePersistScroll = () => {
    if (pendingRestoreAnchorRef.current !== null) return;
    if (follow.stick) {
      cancelAnchorSaveRaf();
      persistScrollNow(scrollRef.current);
      return;
    }
    if (typeof requestAnimationFrame !== "function") {
      persistScrollNow(scrollRef.current, true);
      return;
    }
    if (anchorSaveRafRef.current !== null) return;
    let ranSync = false;
    const id = requestAnimationFrame(() => {
      ranSync = true;
      anchorSaveRafRef.current = null;
      const el = scrollRef.current;
      persistScrollNow(el, false, el === null || el.scrollHeight === 0 ? undefined : noteLine(el));
    });
    if (!ranSync) anchorSaveRafRef.current = id;
  };
  const clearRestoreTimeout = () => {
    if (restoreTimeoutRef.current !== null) {
      window.clearTimeout(restoreTimeoutRef.current);
      restoreTimeoutRef.current = null;
    }
  };
  const dropPendingAnchorRestore = (fallbackToBottom: boolean) => {
    if (heldLineRef.current?.filling) heldLineRef.current = null;
    if (pendingRestoreAnchorRef.current === null) return;
    pendingRestoreAnchorRef.current = null;
    clearRestoreTimeout();
    if (fallbackToBottom) {
      untouched.current = true;
      lastTopRef.current = null;
      follow.resume();
      jump.set(false);
      const el = scrollRef.current;
      persistScrollNow(el);
      if (el) {
        if (typeof ResizeObserver === "undefined") {
          stickToBottom(el, follow);
        } else {
          followToBottom(el, follow);
          scheduleFollowSync();
        }
      }
    }
    setRestoreEpoch((n) => n + 1);
  };
  const applyPendingAnchorRestore = (el: HTMLDivElement): boolean => {
    const pending = pendingRestoreAnchorRef.current;
    if (!pending) return false;
    if (pending.following || follow.snaps) {
      pendingRestoreAnchorRef.current = null;
      clearRestoreTimeout();
      return false;
    }
    if (pending.anchorBlockKey === null) {
      dropPendingAnchorRestore(true);
      return false;
    }
    if (
      itemsRef.current.length > 0 &&
      !hasTopLevelBlockKey(itemsRef.current, pending.anchorBlockKey)
    ) {
      dropPendingAnchorRestore(true);
      return false;
    }
    if (el.scrollHeight === 0 && el.clientHeight === 0) return false;
    const node = el.querySelector<HTMLElement>(
      `[data-stream-block="${CSS.escape(pending.anchorBlockKey)}"]`,
    );
    if (!node) return false;
    // Its groups may stand another way than when it was left: with the find bar opened or closed.
    const { line, edges } = pending;
    const again =
      line !== undefined && line.found !== revealedForFindRef.current
        ? lineAgain(node, line)
        : null;
    const drift =
      (again !== null ? driftOf(el, again) : null) ??
      measureBlockRelativeTop(el, node).top - pending.anchorOffsetPx;
    const now = edgesOf(el);
    const shift = edges === undefined ? 0 : edgeShift(now, edges);
    const targetTop = Math.max(0, el.scrollTop + drift + shift);
    // Clear pending restore BEFORE setting scrollTop so any scroll event fired by this assignment
    // is never misclassified as user scroll cancelling a pending restore.
    pendingRestoreAnchorRef.current = null;
    clearRestoreTimeout();
    scrollToFraction(el, el.firstElementChild as HTMLElement, targetTop);
    lastTopRef.current = el.scrollTop;
    placeRef.current = placeOf(el, now);
    // Seed stream-follow's previous position and immediately keep follow paused so the async
    // scroll event for this programmatic assignment cannot re-engage follow near the bottom.
    follow.scrolled({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
    follow.wheel(-1);
    return true;
  };
  useLayoutEffect(() => {
    if (anchorMissingInLoadedItems) {
      dropPendingAnchorRestore(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [anchorMissingInLoadedItems]);
  // Every row is mounted for a search: a place that has not been taken by then is not in them.
  useLayoutEffect(() => {
    if (revealed === "all" && pendingRestoreAnchorRef.current !== null) {
      dropPendingAnchorRestore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed]);
  useEffect(() => {
    if (!hasItems || pendingRestoreAnchorRef.current === null) return;
    restoreTimeoutRef.current = window.setTimeout(() => {
      restoreTimeoutRef.current = null;
      dropPendingAnchorRestore(true);
    }, ANCHOR_RESTORE_TIMEOUT_MS);
    return () => clearRestoreTimeout();
    // Start the restore timeout only once the first transcript page arrives, not at mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasItems]);
  useLayoutEffect(() => {
    const mountedEl = scrollRef.current;
    return () => {
      const hadPendingSave = anchorSaveRafRef.current !== null;
      cancelAnchorSaveRaf();
      const el = scrollRef.current ?? mountedEl;
      if (follow.stick) {
        persistScrollNow(el);
      } else if (
        el &&
        (el.scrollHeight > 0 || (hadPendingSave && lastSavedScrollRef.current === null))
      ) {
        persistScrollNow(el, hadPendingSave && lastSavedScrollRef.current === null);
      }
    };
    // Cleanup flushes the latest scroll anchor on unmount using stable refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow]);

  /** The reader takes the view: from the head of a group that is still folding, and as far from it as
   * they have moved already. */
  const letLineGo = (el: HTMLElement) => {
    const line = heldLineRef.current;
    heldLineRef.current = restingLineRef.current = null;
    const short = line === null ? 0 : headShort(el, line);
    if (line === null || short === 0) return;
    const by = short + edgeShift(edgesOf(el), line.edges) + el.scrollTop - line.put;
    el.scrollTop = Math.max(0, el.scrollTop + by);
    lastTopRef.current = el.scrollTop;
  };

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    // Any scroll event while a restore is still pending was not caused by applyPendingAnchorRestore
    // (which clears pendingRestoreAnchorRef before writing scrollTop): user scrollbar drag,
    // keyboard scroll, or find scroll takes control immediately.
    if (pendingRestoreAnchorRef.current !== null) {
      dropPendingAnchorRestore(false);
    }
    // Moved by the reader, or to a hit: the line the groups open and fold around is let go. Not when
    // the view is where it was put to hold that line: the groups have gone on folding since. Their
    // last step is a little over a pixel, and the browser may answer it by itself.
    const line = heldLineRef.current;
    // Nor by the browser, which pulls the view up where a group gets shorter by more than there is
    // left below: no input is behind that, and the observer, told of the new height too, puts it
    // right in this frame.
    if (line?.touched === false && line.height !== el.scrollHeight) return;
    // The same between two widths, whatever the line is held for.
    const isRewrapping = el.clientWidth !== widthRef.current;
    const isMoved = line !== null && !isRewrapping && Math.abs(el.scrollTop - line.put) > 1;
    if (isMoved && Math.abs(driftOnScreen(el, line) ?? Infinity) > 2) letLineGo(el);
    if (heldLineRef.current === null && !isRewrapping) restingLineRef.current = null;
    noteWordAtRest();
    const prevTop = lastTopRef.current;
    lastTopRef.current = el.scrollTop;
    placeRef.current = scrolledPlace(el, placeRef.current);
    // Scrollbar-drag / keyboard scroll upward during the return cancels it (wheel/touch cancel in their own handlers).
    // One with no input behind it is the browser clamping the view against rows being measured.
    if (
      returningRef.current &&
      !untouched.current &&
      prevTop !== null &&
      el.scrollTop < prevTop - 1
    ) {
      cancelReturn();
    }
    const followed = follow.stick;
    follow.scrolled({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
      clientWidth: el.clientWidth,
    });
    // The reader is back at the end and has let go: what moves the view from here on is layout.
    if (!followed && follow.stick && !pressed.current) untouched.current = true;
    // Back at the end before this frame is painted.
    if (settling() && !returningRef.current) followToBottom(el, follow);
    maybeLoadOlder(el);
    recordAnchor(el);
    syncJump();
    schedulePersistScroll();
  };

  // The selection menu holds the view while it is open: it hangs off a point in the content, and
  // a snap during a live reply would scroll that point out from under it. Declared before the
  // commit snap below so a commit that opens the menu applies the hold first. Releasing it catches a
  // view that was following up with whatever arrived meanwhile; the user's own scrolling during the
  // hold still decides whether it was following (see stream-follow.ts).
  const menuOpen = selectionMenu.open;
  // A native anchor adjustment during reflow looks like the reader scrolling up. Let the browser
  // anchor history only while automatic follow is paused.
  useLayoutEffect(() => {
    const apply = () => {
      const el = scrollRef.current;
      if (!el) return;
      const stays = jump.get() || menuOpen;
      el.style.overflowAnchor = stays ? "auto" : "none";
      // The message box takes a transcript that follows its end along as it grows.
      el.toggleAttribute("data-following", !stays);
    };
    apply();
    return jump.subscribe(apply);
  }, [jump, menuOpen]);
  const prevMenuOpenRef = useRef(menuOpen);
  const followRafRef = useRef<number | null>(null);
  const cancelFollowRaf = () => {
    if (followRafRef.current !== null) {
      cancelAnimationFrame(followRafRef.current);
      followRafRef.current = null;
    }
  };
  const scheduleFollowSync = () => {
    if (followRafRef.current !== null) return;
    followRafRef.current = requestAnimationFrame(() => {
      followRafRef.current = null;
      const el = scrollRef.current;
      if (!el) return;
      if (olderRef.current?.hasMore) lastHeightRef.current = el.scrollHeight;
      if (!applyPendingAnchorRestore(el) && !returningRef.current) {
        followToBottom(el, follow);
      }
      recordAnchor(el);
      syncJump();
    });
  };
  useEffect(() => () => cancelFollowRaf(), []);

  // Re-opening a conversation kept warm in <Activity mode="hidden"> re-runs layout effects on
  // the same MessageStream instance. If follow was ON when hidden, re-arm untouched settling and
  // snap cleanly to the latest reply (so hidden->visible scrollTop clamping cannot break follow);
  // if the user had scrolled up before switching away, preserve their scroll position and stay
  // unfollowed.
  const hiddenRef = useRef(false);
  const wasFollowingOnHideRef = useRef(true);
  const savedScrollTopRef = useRef<{ top: number; edges: Edges | null } | null>(null);
  const pendingRestoreTopRef = useRef<{ top: number; edges: Edges | null } | null>(null);
  useLayoutEffect(() => {
    const revealed = hiddenRef.current;
    if (revealed) {
      hiddenRef.current = false;
      cancelReturn();
      cancelFollowRaf();
      if (wasFollowingOnHideRef.current) {
        pendingRestoreTopRef.current = null;
        untouched.current = true;
        lastTopRef.current = null;
        follow.resume();
        jump.set(false);
      } else if (pendingRestoreAnchorRef.current === null) {
        // Left again before its anchor was restored, the anchor still says where the reader was:
        // the offset is only the one a new scroller starts with.
        const targetTop = savedScrollTopRef.current;
        pendingRestoreTopRef.current = targetTop;
        const el = scrollRef.current;
        if (el && targetTop !== null) {
          el.scrollTop = targetTop.top;
          lastTopRef.current = targetTop.top;
        }
        syncJump();
      }
    }
    const controller = new AbortController();
    let handOff: ReturnType<typeof setTimeout> | undefined;
    let handOffFrame = 0;
    const cancelHandOff = () => {
      clearTimeout(handOff);
      cancelAnimationFrame(handOffFrame);
    };
    // The view still follows, so the reader's last act has moved nothing: what moves it from here
    // on is layout.
    const letGo = () => {
      if (follow.stick && !pressed.current) untouched.current = true;
    };
    // A frame reports what has scrolled before it runs its callbacks.
    const letGoSoon = () => {
      cancelHandOff();
      handOff = setTimeout(() => {
        handOffFrame = requestAnimationFrame(letGo);
      }, HAND_OFF_MS);
    };
    const onInput = (event: Event) => {
      if (!canScroll(event, scrollRef.current)) {
        if (event.type === "pointerdown") pressed.current = false;
        letGo();
        return;
      }
      // The wheel runs on after it has brought the view to its end.
      if (event instanceof WheelEvent && event.deltaY >= 0 && follow.stick) return;
      untouched.current = false;
      if (heldLineRef.current?.touched === false) heldLineRef.current.touched = true;
      pressed.current = event.type === "pointerdown" || event.type === "touchstart";
      if (event.type !== "keydown") grabbed.current = true;
      if (pressed.current) cancelHandOff();
      else letGoSoon();
    };
    const onRelease = () => {
      pressed.current = false;
      letGoSoon();
    };
    for (const type of ["pointerdown", "keydown", "wheel", "touchstart", READER_JUMP]) {
      document.addEventListener(type, onInput, {
        capture: true,
        passive: true,
        signal: controller.signal,
      });
    }
    // A drag out of the transcript ends without a pointerup.
    for (const type of ["pointerup", "touchend", "touchcancel", "dragend"]) {
      document.addEventListener(type, onRelease, { capture: true, signal: controller.signal });
    }
    if (revealed && wasFollowingOnHideRef.current) {
      const el = scrollRef.current;
      if (el) {
        if (typeof ResizeObserver === "undefined") {
          stickToBottom(el, follow);
        } else {
          scheduleFollowSync();
        }
      }
    }
    return () => {
      controller.abort();
      cancelHandOff();
      wasFollowingOnHideRef.current = follow.stick;
      const el = scrollRef.current;
      // React <Activity mode="hidden"> may apply display:none before cleanup (clamping scrollTop to
      // 0 while scrollHeight is 0); fall back to lastTopRef in that case.
      // Hidden before it was put back at the message it was left at, it is not at its place yet:
      // its offset says nothing, and that message still does. One that follows its end comes back
      // there: to read its offset would style and lay out a page that is about to go.
      const top =
        follow.stick || pendingRestoreAnchorRef.current !== null
          ? null
          : el && el.scrollHeight > 0
            ? el.scrollTop
            : lastTopRef.current;
      savedScrollTopRef.current = top === null ? null : { top, edges: placeRef.current };
      hiddenRef.current = true;
    };
    // cancelReturn/cancelFollowRaf/scheduleFollowSync/syncJump touch only stable refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow]);

  useLayoutEffect(() => {
    follow.hold(menuOpen);
    const changed = prevMenuOpenRef.current !== menuOpen;
    prevMenuOpenRef.current = menuOpen;
    if (!changed || menuOpen) return;
    if (typeof ResizeObserver === "undefined") {
      const el = scrollRef.current;
      if (el && !returningRef.current) followToBottom(el, follow);
      syncJump();
    } else {
      scheduleFollowSync();
    }
    // syncJump is recreated per render; the effect keys on the menu's open state only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menuOpen, follow]);

  // Where the answer will be, until the model sends the first of it (waiting-row.tsx).
  const awaited = awaitedAnswer(items, ctx.taskRunning);
  // A message comes in, or its answer: the page is laid out anew around the end, and the browser may
  // pull the view up in the middle of that, with no height changed afterwards.
  useLayoutEffect(() => {
    comingIn.current = true;
    let left = COMING_IN_FRAMES;
    let frame = 0;
    const count = () => {
      left -= 1;
      if (left > 0) frame = requestAnimationFrame(count);
      else comingIn.current = false;
    };
    frame = requestAnimationFrame(count);
    return () => cancelAnimationFrame(frame);
  }, [awaited?.id]);

  // Prepend scroll anchoring runs synchronously before paint when older history lands above the
  // viewport while scrolled up. Ordinary mount, session switch, and streaming growth defer layout
  // reads out of the React commit task into ResizeObserver (which runs after Blink's natural
  // layout pass and before paint) or rAF, avoiding forced synchronous layout right after DOM writes.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const prepended = older?.prependedCount ?? 0;
    const place = readingPlaceRef.current;
    readingPlaceRef.current = null;
    lastRereadsRef.current = older?.rereads;
    if (el && place !== null && !follow.snaps && !returningRef.current) {
      el.scrollTop += movedSince(el, place);
      evenOutRef.current?.();
      lastTopRef.current = el.scrollTop;
      follow.placed(el);
      lastPrependedRef.current = prepended;
    }
    const didPrepend = prepended > lastPrependedRef.current;
    if (el && didPrepend && !follow.snaps && !returningRef.current) {
      const a = anchorRef.current;
      const node =
        a === null
          ? null
          : el.querySelector<HTMLElement>(`[data-outline-anchor="${CSS.escape(a.id)}"]`);
      el.scrollTop +=
        a !== null && node !== null
          ? node.getBoundingClientRect().top - a.top
          : el.scrollHeight - lastHeightRef.current;
      lastHeightRef.current = el.scrollHeight;
      recordAnchor(el);
      syncJump();
      lastPrependedRef.current = prepended;
      return;
    }
    lastPrependedRef.current = prepended;
    if (!el) return;
    if (typeof ResizeObserver === "undefined") {
      if (olderRef.current?.hasMore) lastHeightRef.current = el.scrollHeight;
      if (!applyPendingAnchorRestore(el) && !returningRef.current) {
        followToBottom(el, follow);
      }
      recordAnchor(el);
      syncJump();
      return;
    }
    // In a real browser, ResizeObserver fires after Blink's natural layout and before paint
    // whenever mount/stream changes content height; rAF catches same-height updates cleanly.
    scheduleFollowSync();
    // syncJump is recreated per render; the effect intentionally keys on stream growth only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, follow, older?.prependedCount, older?.rereads]);

  // Register ResizeObserver in useLayoutEffect so it observes before Frame 1 layout/paint on
  // initial mount and <Activity> reveal, snapping scrollTop to the latest reply pre-paint.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    placeRef.current = null;
    const ro = new ResizeObserver((entries) => {
      // Cancel any queued rAF since ResizeObserver runs post-layout and pre-paint in the same frame.
      cancelFollowRaf();
      let contentHeight: number | null = null;
      let viewportHeight: number | null = null;
      for (const entry of entries) {
        const h = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
        if (entry.target === el) {
          viewportHeight = h;
          noteTranscriptViewport(h);
        } else if (entry.target === el.firstElementChild) {
          contentHeight = h;
        }
      }
      if (olderRef.current?.hasMore) {
        lastHeightRef.current = contentHeight ?? el.scrollHeight;
      }
      const edges = edgesOf(el);
      const isShown = edges.bottom > edges.top;
      let held: Place | null = null;
      if (isShown) holdAtNewWidth(el);
      const line = heldLineRef.current;
      const drift = line === null ? null : driftOnScreen(el, line);
      if (drift === null) heldLineRef.current = null;
      if (pendingRestoreAnchorRef.current !== null && !follow.snaps) {
        applyPendingAnchorRestore(el);
      } else if (line !== null && drift !== null && !follow.snaps) {
        const now = performance.now();
        if (line.until === Infinity) line.until = now + LINE_SETTLES_MS;
        // Groups fold in every frame, and the last one counts. Rows come in once, and what is left
        // over then stays: the layout itself counts in 64ths of a px.
        if (Math.abs(drift) >= (line.filling === undefined ? 0.5 : 1 / 64)) {
          const content = el.firstElementChild as HTMLElement;
          scrollToFraction(el, content, Math.max(0, el.scrollTop + drift));
          if (line.filling === undefined) line.until = now + LINE_SETTLES_MS;
          follow.placed({
            scrollTop: el.scrollTop,
            scrollHeight: el.scrollHeight,
            clientHeight: el.clientHeight,
            clientWidth: el.clientWidth,
          });
        }
        // Also where the browser itself has taken the view along with the text.
        lastTopRef.current = el.scrollTop;
        line.put = el.scrollTop;
        line.height = el.scrollHeight;
        // The scroll was still running as the width changed: from this first width on it is the word.
        if (line.inPassing) {
          const word = readingWord(el);
          line.inPassing = false;
          if (word !== null) {
            // The text stands right for the header as it is now. `noteLine` goes by the edges of the
            // frame before: `holdPlace` has still to move the text after it.
            restingLineRef.current = { ...word, edges, inPassing: false };
            Object.assign(line, restingLineRef.current);
          }
        }
        if (!line.filling && now > line.until) {
          heldLineRef.current = null;
          // Nothing need be laid out again before the next width: the word is looked for by itself.
          if (restingLineRef.current?.inPassing) noteWordAtRest();
        }
      } else if (pendingRestoreTopRef.current !== null && !follow.snaps) {
        const { top, edges: left } = pendingRestoreTopRef.current;
        pendingRestoreTopRef.current = null;
        // Left under another header than it comes back to (the find bar's line): the text stays.
        const restore = Math.max(0, top + (left === null ? 0 : edgeShift(edges, left)));
        el.scrollTop = restore;
        lastTopRef.current = restore;
      } else if (!returningRef.current && follow.snaps) {
        if (
          contentHeight !== null &&
          viewportHeight !== null &&
          contentHeight <= viewportHeight + 0.5 &&
          el.scrollTop === 0
        ) {
          follow.scrolled({
            scrollTop: 0,
            scrollHeight: contentHeight,
            clientHeight: viewportHeight,
          });
        } else {
          if (contentHeight !== null && !writingRef.current) {
            const content = el.firstElementChild as HTMLElement;
            fillUpToPixel(content, contentHeight, el.clientHeight);
          }
          followToBottom(el, follow);
        }
      } else if (!returningRef.current && placeRef.current !== null && isShown) {
        // The reader is parked here: a notice above the page moves the header, not the text.
        const frame = Number(document.timeline?.currentTime ?? Number.NaN);
        held = holdPlace(el, follow, edges, placeRef.current, frame);
        lastTopRef.current = el.scrollTop;
      }
      // A hidden page stands nowhere.
      placeRef.current = isShown ? (held ?? placeOf(el, edges)) : null;
      recordAnchor(el);
      syncJump();
    });
    ro.observe(el);
    // The content wrapper is the scroll container's only child and stays mounted for this
    // component's whole lifetime, so observing it once covers all content growth.
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      cancelFollowRaf();
      ro.disconnect();
    };
    // syncJump is recreated per render; the observer only needs the stable follow object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow]);

  // After the observer above: it puts the view where it belongs at each width, and this then sees
  // what is far from there.
  useFarText(scrollRef);

  // The wheel is heard natively, by a listener that is not passive and never prevents the
  // default. React registers its wheel handlers as passive, and the browser then scrolls on the
  // compositor first and tells the page up to a frame later: a stream commit in between would
  // still follow, and its snap would pull the view back down under the reader's first upward
  // tick. A blocking listener makes the browser hand the page the first wheel event of a gesture
  // before it scrolls (the rest of the gesture stays asynchronous), so follow is off before the
  // view moves.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      dropPendingAnchorRestore(false);
      // While the groups fold, a slow scroll would be taken back pixel by pixel.
      if (e.deltaY !== 0) letLineGo(el);
      follow.wheel(e.deltaY);
      if (e.deltaY < 0) cancelReturn(); // user takes over: the glide stops within a frame
      syncJump();
      schedulePersistScroll();
    };
    const onOutlineJump = () => {
      dropPendingAnchorRestore(false);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("penguin:outline-jump", onOutlineJump);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("penguin:outline-jump", onOutlineJump);
    };
    // cancelReturn and syncJump are recreated per render but read only refs, state setters and
    // the stable follow object.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [follow]);

  // Find bar's "load and keep searching" row (components/find/find-bar.tsx): dispatches this
  // event on the region element so the bar never needs a callback prop of its own. The guards
  // are maybeLoadOlder's minus the scrollTop threshold (the click is the request) and minus the
  // error check, so after a failed backfill the click retries it.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onFindLoadOlder = () => {
      const o = olderRef.current;
      if (o && o.hasMore && !o.loading) o.onLoad();
    };
    el.addEventListener(FIND_LOAD_OLDER_EVENT, onFindLoadOlder);
    return () => el.removeEventListener(FIND_LOAD_OLDER_EVENT, onFindLoadOlder);
  }, []);

  /** Back-to-bottom: glide down to the live bottom (reduced motion gets an instant jump); follow re-engages on arrival. */
  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (!el) return;
    dropPendingAnchorRestore(false);
    grabbed.current = false;
    const land = (at: HTMLElement) => {
      untouched.current = !grabbed.current;
      landedAt.current = performance.now();
      follow.resume();
      stickToBottom(at, follow);
      syncJump();
      schedulePersistScroll();
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return land(el);
    cancelReturn();
    untouched.current = true;
    returningRef.current = true;
    // Far away: teleport to three viewports above the bottom first, then glide the rest —
    // bounds the animation to well under a second regardless of how far the user scrolled.
    const far = el.scrollHeight - el.clientHeight - el.scrollTop;
    if (far > 3 * el.clientHeight) el.scrollTop = el.scrollHeight - 4 * el.clientHeight;
    let last = performance.now();
    const stepFrame = (now: number) => {
      returnRafRef.current = null;
      const live = scrollRef.current;
      if (!live || !returningRef.current) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const remaining = live.scrollHeight - live.clientHeight - live.scrollTop;
      if (remaining <= 1) {
        returningRef.current = false;
        return land(live);
      }
      // Proportional ease-out toward the LIVE bottom, with a time-based velocity floor
      // (3200px/s) that outruns any realistic streaming growth so the glide always lands.
      const step = Math.max(remaining * Math.min(1, dt * 10), 3200 * dt);
      live.scrollTop += Math.min(step, remaining);
      returnRafRef.current = requestAnimationFrame(stepFrame);
    };
    returnRafRef.current = requestAnimationFrame(stepFrame);
    syncJump();
  };

  // A message sent from this conversation's composer takes the reader to it (own-send.ts). A view
  // that follows, or is on its way down already, gets there by itself.
  useOwnSend({
    scrollRef,
    items,
    version,
    toLatest: () => {
      if (!follow.stick && !returningRef.current) jumpToLatest();
    },
  });

  useOpenAtQuestion({
    visit: questionVisit,
    waits: ctx.pendingApprovals.size > 0,
    scrollRef,
    resting: () => !returningRef.current,
    toLatest: () => {
      if (!follow.stick) jumpToLatest();
    },
  });

  // A read behind the transcript says so in the row (an older window loading, or the sync behind
  // the first paint); a failure keeps the row's retry. The row itself stands only where there
  // is history above, so a conversation that fits one window never gains or loses it.
  const reading =
    older !== undefined &&
    (older.loading || (older.error === null && (older.transfer?.fill ?? null) !== null));

  // One callback for the scroller's whole life: with a new one on each render React takes the ref
  // away and gives it back in every commit, and the layout effects of the rows, which run in
  // between, find no scroller.
  const { hostRef } = selectionMenu;
  const attachScroller = useCallback(
    (el: HTMLDivElement | null) => {
      scrollRef.current = el;
      if (el) rowsScrollerRef.current = el;
      if (scrollElRef) scrollElRef.current = el;
      hostRef(el);
    },
    [scrollElRef, hostRef],
  );

  return (
    <MessageScrollerFrame
      aria-label={S.chat.transcriptLabel}
      ref={attachScroller}
      data-find-region={findRegion}
      {...(older?.hasMore ? { [FIND_MORE_ATTR]: "true" } : {})}
      // The vertical padding is the content's, not the scrollport's: a work group's head sticks
      // to the scrollport's own top edge, with nothing of the transcript showing above it.
      className={fromFoot ? `content-end-safe ${TRANSCRIPT_SIDES}` : TRANSCRIPT_SIDES}
      // At the end the last line stands clear above the composer, whose foot lies over the
      // scrollport's last 3 units (ComposerFooter).
      contentClassName={`${TRANSCRIPT_COLUMN} pb-(--transcript-end,--spacing(7))`}
      // A selection inside the stream answers a secondary click with the app's own menu;
      // everything else keeps the browser's (see stream-selection-menu.tsx).
      onPointerDown={selectionMenu.hostProps.onPointerDown}
      onMouseDown={selectionMenu.hostProps.onMouseDown}
      onContextMenu={selectionMenu.hostProps.onContextMenu}
      onKeyDown={(e) => {
        if (pendingRestoreAnchorRef.current !== null && SCROLL_KEYS.has(e.key)) {
          dropPendingAnchorRestore(false);
        }
        selectionMenu.hostProps.onKeyDown(e);
      }}
      onScroll={onScroll}
      onTouchStart={(e) => {
        const t = e.touches[0];
        if (t) follow.touchStart(t.clientY);
      }}
      onTouchMove={(e) => {
        dropPendingAnchorRestore(false);
        letLineGo(e.currentTarget);
        const t = e.touches[0];
        if (t) follow.touchMove(t.clientY);
        if (returningRef.current) cancelReturn(); // touching the list mid-return = taking control
        syncJump();
        schedulePersistScroll();
      }}
      onTouchEnd={() => follow.touchEnd()}
      overlay={
        <>
          {outline}
          {selectionMenu.panel}
          <span role="status" aria-live="polite" className="sr-only">
            {announcement}
          </span>
          {/* Back-to-bottom (shows once the user scrolls away from content below the fold): floats
              just above the composer; clicking returns to the bottom and re-enters follow, so the
              view keeps tracking the live stream. */}
          <JumpToLatest flag={jump} covers={covers} onJump={jumpToLatest} />
        </>
      }
    >
      {/* Top-of-history affordance: spinner while the previous window loads, a notice with
              Retry after a failure, and — once at least one window was backfilled — a quiet
              beginning-of-conversation marker when there is nothing older. Idle-with-more shows
              nothing — scrolling near the top triggers the fetch by itself — unless the page
              already holds as much as it loads unasked (`held`): then Load earlier, one window
              per press. The row keeps
              its height the moment there IS history above: a spinner that took space only
              while spinning pushed the transcript down by its own height, and the prepend's
              anchoring could not give that back. */}
      {older && items.length > 0 && (older.hasMore || older.prependedCount > 0) && (
        <div data-history-line="" className="flex min-h-7 items-center justify-center">
          {reading ? (
            <HistoryTransferLine
              loading={older.loading}
              older={older.transfer?.older ?? null}
              fill={older.transfer?.fill ?? null}
            />
          ) : older.error !== null ? (
            // A notice line like the transcript's others, the error in it and Retry after it
            // — not a red sentence that is itself the button. A press that starts no load
            // (the stream is rebuilding after a reconnect) leaves Retry pressable.
            <NoticeLine
              actions={
                <>
                  <LineAction onClick={older.onLoad}>{S.common.retry}</LineAction>
                  {isReportable(older.errorCause) && (
                    <ReportAction
                      report={() =>
                        exceptionReport(older.errorCause, {
                          what: "earlier messages of the conversation could not be loaded",
                        })
                      }
                    />
                  )}
                </>
              }
            >
              {S.chat.loadEarlierFailed(older.error)}
            </NoticeLine>
          ) : older.hasMore && older.held === true ? (
            <LineAction onClick={older.onLoad}>{S.chat.loadEarlier}</LineAction>
          ) : !older.hasMore && older.prependedCount > 0 && older.beyondTail !== false ? (
            <Marker variant="separator" className="w-full py-1 text-xs">
              <MarkerContent>{S.chat.historyBeginning}</MarkerContent>
            </Marker>
          ) : null}
        </div>
      )}
      {items.length === 0 ? (
        <PaneState icon={<MessageSquareDashedIcon />} title={S.chat.emptyStream} />
      ) : (
        // Links in replies, reasoning and compaction summaries name files of this Session's
        // Workspace: they open in its Files panel rather than a new tab (see workspace-links.tsx).
        // A web link's plain click goes to the link actions first: in the desktop app, the
        // built-in browser opens it beside the conversation.
        <WorkspaceLinksProvider
          workspace={ctx.workspace ?? null}
          onOpenFile={ctx.onOpenFile}
          onOpenWeb={openLinkByContributor}
          navigate={navigate}
        >
          {/* The same handling for the web addresses in plain text: tool output, notices, the
              person's own messages (linked-text.tsx). */}
          <PlainLinksProvider
            workspace={ctx.workspace ?? null}
            onOpenFile={ctx.onOpenFile}
            onOpenWeb={openLinkByContributor}
            navigate={navigate}
          >
            <FindRevealContext.Provider value={revealedForFind}>
              <ElidedBodiesContext.Provider value={ctx.bodies ?? null}>
                <TranscriptPaintedContext.Provider value={paintedRef}>
                  <TranscriptFollowingContext.Provider value={following}>
                    <EnterRefContext.Provider value={enterContextValue}>
                      <VirtualScrollContext.Provider value={virtualScrollValue}>
                        <ReplyTableRule>
                          <WayToEndContext.Provider value={wayToEnd}>
                            <MessageItems items={items} ctx={ctx} />
                          </WayToEndContext.Provider>
                        </ReplyTableRule>
                        {awaited !== null && <WaitingRow key={awaited.id} awaited={awaited} />}
                        <AnswerRoom viewport={scrollRef} waiting={awaited !== null} />
                      </VirtualScrollContext.Provider>
                    </EnterRefContext.Provider>
                  </TranscriptFollowingContext.Provider>
                </TranscriptPaintedContext.Provider>
              </ElidedBodiesContext.Provider>
            </FindRevealContext.Provider>
          </PlainLinksProvider>
        </WorkspaceLinksProvider>
      )}
    </MessageScrollerFrame>
  );
});
