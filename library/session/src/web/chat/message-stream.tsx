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
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type RefObject,
} from "react";

// Trusted action dispatch stays scoped to this message's A2UI blocks.
import { A2uiActionsProvider } from "@prismshadow/penguin-ui/a2ui";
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
import { exceptionReport, isReportable } from "@prismshadow/penguin-ui";
import { useNavigate } from "react-router";
import {
  FIND_LOAD_OLDER_EVENT,
  FIND_MORE_ATTR,
  FindRevealContext,
  S,
  useRegionRevealed,
} from "@prismshadow/penguin-web/internal";
import { WorkspaceLinksProvider } from "@prismshadow/penguin-web/internal-hub";
import { PlainLinksProvider } from "./linked-text";
import { LineAction, NoticeLine, PaneState, ReportAction } from "./body/transcript-parts";
import type {
  ChatItem,
  ComposerReference,
  MemoryChangeRow,
  TaskStats,
} from "@prismshadow/penguin-web/internal";

import type { ElidedBodies, HistoryTransfer, PendingApproval } from "./use-session-stream";
import { MessageItem } from "./message-item";
import type { RequestFailure } from "./request-failure-report";
import { parseUserMessageBody } from "./user-message-body";
import { interactiveReplyIndex } from "./a2ui-reply";
import { readOnlyActions } from "./a2ui-answered";

import { SessionWorkGroup, isWorkItem } from "./work-group";
import { ElidedBodiesContext } from "./elided-body";
import { HistoryTransferLine } from "./history-loading";
import { createStreamFollow, followToBottom, stickToBottom } from "./stream-follow";
import type { StreamFollow } from "./stream-follow";
import type { ForkTarget } from "./task-stats-line";
import { useStreamSelectionMenu } from "./stream-selection-menu";
import { riseIn } from "../lib/motion-token";
import { createFlag, useFlag, type Flag } from "./flag-store";
import { usePresence } from "./presence";
import { ReplyTableRule } from "./reply-table-box";
import {
  ensureSessionUiSnapshot,
  getSessionReleaseGen,
  readSessionUiSnapshot,
  useSessionUiContext,
  type SessionScrollUiState,
} from "./session-ui-state";

/**
 * The main stream's entrance: a ref for each top-level row (a prompt, a turn). Called on mount,
 * it lets the row rise in when it was added at the end after the conversation painted; rows
 * present on load, and history prepended above, stay settled. Null outside a MessageStream.
 */
interface EnterContextValue {
  enter: (el: HTMLElement | null) => void;
  paintedRef: RefObject<boolean>;
  risingParentsRef: RefObject<WeakSet<HTMLElement>>;
}
const EnterRefContext = createContext<EnterContextValue | null>(null);
const VirtualScrollContext = createContext<{
  scrollRef: RefObject<HTMLDivElement | null>;
  disabled: boolean;
  isFollowing: () => boolean;
  savedHeights: Map<string, number> | null;
  initialAnchorKey: string | null;
  hasPendingAnchorRestore: () => boolean;
  restoreEpoch: number;
  preparePrependAnchor: () => void;
} | null>(null);

const VIRTUALIZE_MIN_BLOCKS = 20;
const VIRTUAL_ESTIMATE_PX = 240;
const VIRTUAL_OVERSCAN_PX = 800;
/**
 * Floor on the initial screen coverage target (px) committed synchronously on Frame 1.
 * Matches `VirtualizedMessageBlocks`'s 800 px desktop viewport fallback so approximate height
 * estimates never under-fill the scrollport before ResizeObserver reports the real height.
 */
const FIRST_SCREEN_MIN_VIEWPORT_PX = 800;
/**
 * Minimum estimated off-screen height (px — two average `VIRTUAL_ESTIMATE_PX` blocks) required
 * before splitting a medium transcript across frames. Below this, the overhead of an extra
 * React commit and spacer swap outweighs rendering the remaining block synchronously.
 */
const FIRST_SCREEN_MIN_OFFSCREEN_PX = VIRTUAL_ESTIMATE_PX * 2;
/**
 * Minimum off-screen text volume (characters — roughly one short multi-paragraph reply) that
 * still warrants progressive slicing even when a dense block's height estimate is conservative,
 * keeping heavy off-screen Markdown parsing off Frame 1.
 */
const FIRST_SCREEN_MIN_OFFSCREEN_CHARS = 1200;
/** Per-slice text cap (~10–15 ms of Markdown + React commit) to keep each yielded fill ≤ 1 frame. */
const FILL_SLICE_MAX_CHARS = 4800;
/** Per-slice block count cap so short consecutive tool/text rows stay inside one frame budget. */
const FILL_SLICE_MAX_BLOCKS = 6;
/** Upper bound (≤ 1 s) before an unresolved scroll-anchor restore gives up and falls back to bottom follow. */
const ANCHOR_RESTORE_TIMEOUT_MS = 800;
/** Keyboard navigation keys that express explicit user scroll intent inside the transcript. */
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);

/** Passively tracked viewport height from ResizeObserver (zero layout reads in commit). */
let lastObservedViewportPx = FIRST_SCREEN_MIN_VIEWPORT_PX;

/** Yields to the browser scheduler between incremental transcript fill slices (≤ 1 frame each). */
async function yieldToMain(): Promise<void> {
  const sched = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler;
  if (typeof sched?.yield === "function") {
    await sched.yield();
    return;
  }
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
}

function nextAnimationFrame(): Promise<void> {
  if (typeof requestAnimationFrame !== "function") return Promise.resolve();
  return new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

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
    last = { anchorBlockKey: key, anchorOffsetPx: Math.round(rel.top) };
    if (rel.bottom > 0) return last;
  }
  return last;
}
import { openLinkByContributor } from "./link-actions";
import { stoppedTurnMessage, type StoppedMessage } from "./stopped-turn";

/**
 * What a reply's rich blocks (```a2ui choices and forms) read from context: whether they take
 * input, where a pick goes, and the language of its text.
 */
export type A2uiActions = ComponentProps<typeof A2uiActionsProvider>["value"];

/** No reply yet: the read-only actions a first render starts from. */
const NO_ACTIONS: ReadonlyMap<number, A2uiActions> = new Map();

/** Context passed down to nested rendering (pending approvals + approval submit callback + current origin chain). */
export interface StreamRenderContext {
  /** approvalKey(origin, toolCallId) → pending approval (disambiguates by origin when parent/child session tool_call_ids collide). */
  pendingApprovals: ReadonlyMap<string, PendingApproval>;
  onApprove: (toolCallId: string, decision: "allow" | "deny", origin: string[]) => Promise<void>;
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
   * Opens a failed or retrying model request's details — 「[详情]」 on its line: a report to copy
   * or to file as a GitHub issue. On every level (a subagent's request fails the same way). The
   * action does not render if this isn't wired up.
   */
  onShowFailure?: (failure: RequestFailure) => void;
  /**
   * Opens the Files panel and navigates to this file (a file-summary card's row, or a link in
   * the stream's Markdown naming a Workspace file; takes a Workspace-relative path). The card
   * doesn't render and links keep opening a new tab if this isn't wired up. Must be stable:
   * every rendered link reads it through context (see WorkspaceLinksProvider).
   */
  onOpenFile?: (path: string) => void;
  /** Opens the subagents panel focused on this child session (subagent chip click); `origin` is the ctx.origin at the chip's render level — the child's ancestor chain, excluding its own id. */
  onOpenSubagent?: (sessionId: string, origin: string[]) => void;
  /** Opens the Memory panel on its list (memory-changes card header); the button doesn't render if this isn't wired up. */
  onOpenMemory?: () => void;
  /** Opens the Memory panel on this row's memory content (memory-changes card row click); rows render inert if this isn't wired up. */
  onLocateMemoryChange?: (row: MemoryChangeRow) => void;
  /** Keys of changed memory files that no longer exist (deleted after the change): the card drops those rows. Absent while the listing hasn't loaded. */
  deletedMemoryKeys?: ReadonlySet<string>;
  /** Absolute Workspace path of the current Session (used by the file-summary card to normalize body paths). */
  workspace?: string | null;
  /** Batch file-existence check (with session-level caching); the card doesn't render if this isn't wired up. */
  statFiles?: (paths: string[]) => Promise<ReadonlySet<string>>;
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
  const topEnter = ctx.origin.length === 0 ? enterCtx?.enter : undefined;
  const paintedRef = enterCtx?.paintedRef;
  const risingParentsRef = enterCtx?.risingParentsRef;
  // A turn's footer enters on its own only into a turn already there: when the turn arrives with
  // it, the turn's own rise carries both (children attach first, so this waits a microtask).
  const footEnter = useCallback(
    (el: HTMLElement | null) => {
      if (el === null || topEnter === undefined || !paintedRef?.current) return;
      queueMicrotask(() => {
        const parent = el.parentElement;
        const rising = parent !== null && risingParentsRef?.current.has(parent) === true;
        if (!rising) topEnter(el);
      });
    },
    [topEnter, paintedRef, risingParentsRef],
  );
  const still =
    live === undefined ? undefined : readOnlyActions(keptActions.current, items, live.lang);
  if (still !== undefined) keptActions.current = still;

  // The stream's last item, the one place the line a run ended on may offer Retry. The ended
  // Task's own stats row can settle after it; anything else that follows — a message, a new
  // run's reply — has already sent the unfinished turn's input again.
  let tailAt = items.length - 1;
  while (tailAt >= 0 && items[tailAt]!.kind === "task_stats") tailAt--;
  const tail = items[tailAt];
  // A stop marker there may also offer Edit: the message the stopped run holds, if any.
  const stopped = tail?.kind === "abort" ? stoppedTurnMessage(items, tailAt) : null;

  const renderSeg = (seg: Seg, i: number, suppressEnter = false): ReactNode =>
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
    ) : seg.item.kind === "task_stats" && topEnter !== undefined && !suppressEnter ? (
      // The turn's footer (its stats, copy and the Task's file and memory cards) lands in a turn
      // that is already on screen: it rises in at the end like a new message, where a footer that
      // mounts with its turn (history) does not.
      <div key={seg.item.id} ref={footEnter}>
        <MessageItem item={seg.item} ctx={ctx} last={seg.item === tail} />
      </div>
    ) : (
      <MessageItem
        key={seg.item.id}
        item={seg.item}
        ctx={ctx}
        last={seg.item === tail}
        {...(seg.item === tail && stopped !== null ? { stopped } : {})}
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
  type TopBlock = {
    key: string;
    anchorId?: number;
    estHeight: number;
    estChars: number;
    render: (suppressEnter?: boolean) => ReactNode;
  };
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
  const blocks: TopBlock[] = [];
  let turn: { seg: Seg; i: number }[] = [];
  const flushTurn = () => {
    if (turn.length === 0) return;
    const first = turn[0]!.seg;
    const key = `turn-${first.type === "group" ? first.items[0]!.id : first.item.id}`;
    const body = turn;
    turn = [];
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
      render: (suppressEnter = false) => (
        <div
          key={key}
          ref={suppressEnter ? undefined : topEnter}
          data-stream-block={ctx.origin.length === 0 ? key : undefined}
          className="group"
        >
          {body.map((t) => renderSeg(t.seg, t.i, suppressEnter))}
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
      const enter = steer.replacesPending === true ? undefined : topEnter;
      const cost = estimateSeg(seg);
      blocks.push({
        key,
        estHeight: cost.height,
        estChars: cost.chars,
        render: (suppressEnter = false) =>
          ctx.origin.length === 0 ? (
            <div key={key} ref={suppressEnter ? undefined : enter} data-stream-block={key}>
              {renderSeg(seg, segIdx, suppressEnter)}
            </div>
          ) : (
            renderSeg(seg, segIdx, suppressEnter)
          ),
      });
      continue;
    }
    if (isUserMsg) {
      flushTurn();
      const segIdx = i;
      const key = `anchor-${seg.item.id}`;
      const cost = estimateSeg(seg);
      blocks.push({
        key,
        anchorId: ctx.origin.length === 0 ? seg.item.id : undefined,
        estHeight: cost.height,
        estChars: cost.chars,
        render: (suppressEnter = false) =>
          ctx.origin.length === 0 ? (
            <div
              key={key}
              ref={suppressEnter ? undefined : topEnter}
              data-outline-anchor={seg.item.id}
              data-stream-block={key}
            >
              {renderSeg(seg, segIdx, suppressEnter)}
            </div>
          ) : (
            renderSeg(seg, segIdx, suppressEnter)
          ),
      });
      continue;
    }
    turn.push({ seg, i });
    // Stats row = end of this turn; seal the container here. Anything after belongs to the next turn.
    if (seg.type === "single" && seg.item.kind === "task_stats") flushTurn();
  }
  flushTurn();

  const canWindow =
    ctx.origin.length === 0 &&
    virtualCtx !== null &&
    !virtualCtx.disabled &&
    typeof ResizeObserver !== "undefined";

  if (canWindow && blocks.length > VIRTUALIZE_MIN_BLOCKS) {
    return (
      <VirtualizedMessageBlocks
        blocks={blocks}
        scrollRef={virtualCtx.scrollRef}
        isFollowing={virtualCtx.isFollowing}
        savedHeights={virtualCtx.savedHeights}
        initialAnchorKey={virtualCtx.initialAnchorKey}
        hasPendingAnchorRestore={virtualCtx.hasPendingAnchorRestore}
        restoreEpoch={virtualCtx.restoreEpoch}
      />
    );
  }

  if (canWindow && blocks.length > 1) {
    return (
      <FirstScreenFillBlocks
        blocks={blocks}
        scrollRef={virtualCtx.scrollRef}
        isFollowing={virtualCtx.isFollowing}
        savedHeights={virtualCtx.savedHeights}
        initialAnchorKey={virtualCtx.initialAnchorKey}
        hasPendingAnchorRestore={virtualCtx.hasPendingAnchorRestore}
        preparePrependAnchor={virtualCtx.preparePrependAnchor}
      />
    );
  }

  return <>{blocks.map((b) => b.render())}</>;
}

/**
 * Computes the minimal initial block range covering one visible viewport around either the
 * bottom of the transcript (when following) or the restored message anchor (when scrolled up).
 * Uses cached measured heights when available and content-based estimates otherwise (zero
 * layout reads inside React commit).
 */
export function initialScreenRange(
  blocks: readonly { key: string; estHeight: number; estChars?: number }[],
  heights: ReadonlyMap<string, number> | null,
  anchorKey: string | null,
  viewportPx: number = lastObservedViewportPx,
): { start: number; end: number } {
  if (blocks.length === 0) return { start: 0, end: 0 };
  const target = Math.max(viewportPx, FIRST_SCREEN_MIN_VIEWPORT_PX);
  const hOf = (i: number) => heights?.get(blocks[i]!.key) ?? blocks[i]!.estHeight;
  let totalH = 0;
  for (let i = 0; i < blocks.length; i++) totalH += hOf(i);
  if (totalH <= target) return { start: 0, end: blocks.length };

  const finalize = (start: number, end: number): { start: number; end: number } => {
    if (start <= 0 && end >= blocks.length) return { start: 0, end: blocks.length };
    let offPx = 0;
    let offChars = 0;
    for (let i = 0; i < start; i++) {
      offPx += hOf(i);
      offChars += blocks[i]!.estChars ?? 0;
    }
    for (let i = end; i < blocks.length; i++) {
      offPx += hOf(i);
      offChars += blocks[i]!.estChars ?? 0;
    }
    // Don't pay an extra fill commit + layout pass for a single tiny off-screen block.
    if (offPx < FIRST_SCREEN_MIN_OFFSCREEN_PX && offChars < FIRST_SCREEN_MIN_OFFSCREEN_CHARS) {
      return { start: 0, end: blocks.length };
    }
    return { start, end };
  };

  if (anchorKey !== null) {
    const idx = blocks.findIndex((b) => b.key === anchorKey);
    if (idx >= 0) {
      let start = Math.max(0, idx - 1);
      let covered = 0;
      let end = start;
      while (end < blocks.length && (covered < target || end <= idx + 1)) {
        covered += hOf(end);
        end += 1;
      }
      while (start > 0 && covered < target) {
        start -= 1;
        covered += hOf(start);
      }
      return finalize(start, end);
    }
  }
  let covered = 0;
  let start = blocks.length;
  while (start > 0 && (covered < target || blocks.length - start < 2)) {
    start -= 1;
    covered += hOf(start);
  }
  return finalize(start, blocks.length);
}

/**
 * First-screen-first progressive filler for medium transcripts (2..VIRTUALIZE_MIN_BLOCKS blocks):
 * commits ONLY the visible screen synchronously on mount/switch, then fills the remaining
 * off-screen blocks in ≤ 1-frame idle slices (`scheduler.yield()` + `startTransition`) while
 * keeping the visible viewport anchored with zero layout reads inside commit.
 */
function FirstScreenFillBlocks({
  blocks,
  scrollRef,
  isFollowing,
  savedHeights,
  initialAnchorKey,
  hasPendingAnchorRestore,
  preparePrependAnchor,
}: {
  blocks: {
    key: string;
    anchorId?: number;
    estHeight: number;
    estChars: number;
    render: (suppressEnter?: boolean) => ReactNode;
  }[];
  scrollRef: RefObject<HTMLDivElement | null>;
  isFollowing: () => boolean;
  savedHeights: Map<string, number> | null;
  initialAnchorKey: string | null;
  hasPendingAnchorRestore: () => boolean;
  preparePrependAnchor: () => void;
}) {
  const localHeightsRef = useRef<Map<string, number> | null>(null);
  const heightsRef = useRef<Map<string, number>>(
    savedHeights ?? (localHeightsRef.current ??= new Map<string, number>()),
  );
  if (savedHeights !== null && heightsRef.current !== savedHeights) {
    heightsRef.current = savedHeights;
  }
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;

  const [range, setRange] = useState<{ start: number; end: number }>(() =>
    initialScreenRange(blocks, heightsRef.current, initialAnchorKey),
  );
  // Historical blocks omitted from Frame 1 stay settled (no rise-in) when background fill slices
  // mount them, while genuinely new live blocks appended afterwards still rise in immediately —
  // even mid-fill or if this component unmounts mid-fill (e.g. Find reveal or crossing 20 blocks).
  const [deferredHistoryKeys] = useState<ReadonlySet<string>>(() => {
    const initial = initialScreenRange(blocks, heightsRef.current, initialAnchorKey);
    const keys = new Set<string>();
    for (let i = 0; i < initial.start; i += 1) keys.add(blocks[i]!.key);
    for (let i = initial.end; i < blocks.length; i += 1) keys.add(blocks[i]!.key);
    return keys;
  });
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const filledRef = useRef(range.start === 0 && range.end >= blocks.length);
  const prevLenRef = useRef(blocks.length);

  // If live items append while already filled (or at the trailing edge), include them immediately.
  if (blocks.length !== prevLenRef.current) {
    const prevLen = prevLenRef.current;
    prevLenRef.current = blocks.length;
    if (filledRef.current) {
      if (range.start !== 0 || range.end !== blocks.length) {
        setRange({ start: 0, end: blocks.length });
      }
    } else if (range.end === prevLen && blocks.length > prevLen) {
      setRange({ start: range.start, end: blocks.length });
    }
  }

  // If history arrived while an anchor restore is pending, include the anchor on Frame 1.
  if (initialAnchorKey !== null && hasPendingAnchorRestore()) {
    const idx = blocks.findIndex((b) => b.key === initialAnchorKey);
    if (idx >= 0 && (idx < range.start || idx >= range.end)) {
      const next = initialScreenRange(blocks, heightsRef.current, initialAnchorKey);
      setRange(next);
    }
  }

  const isFilled = range.start === 0 && range.end >= blocks.length;
  if (isFilled) filledRef.current = true;

  // Cache rendered ReactNodes per block key for the current `blocks` array so incremental
  // `setRange` commits return identical element references for already-mounted blocks, letting
  // React bail out of reconciling them completely.
  const nodeCacheRef = useRef<{ blocks: typeof blocks; map: Map<string, ReactNode> }>({
    blocks,
    map: new Map(),
  });
  if (nodeCacheRef.current.blocks !== blocks) {
    nodeCacheRef.current = { blocks, map: new Map() };
  }
  const renderBlock = (b: (typeof blocks)[number]): ReactNode => {
    const cached = nodeCacheRef.current.map.get(b.key);
    if (cached !== undefined) return cached;
    const node = b.render(deferredHistoryKeys.has(b.key));
    nodeCacheRef.current.map.set(b.key, node);
    return node;
  };

  // Idle-time progressive fill: yields between ≤ 1-frame chunks via scheduler.yield()
  // so the visible screen paints first and no fill slice creates a >50 ms frame.
  useEffect(() => {
    if (isFilled) return;
    let cancelled = false;
    void (async () => {
      // Let the first-screen commit paint before scheduling off-screen fill slices.
      await nextAnimationFrame();
      let curStart = rangeRef.current.start;
      let curEnd = rangeRef.current.end;
      while (!cancelled) {
        await yieldToMain();
        if (cancelled) return;
        const list = blocksRef.current;
        curStart = Math.min(curStart, rangeRef.current.start);
        curEnd = Math.max(curEnd, rangeRef.current.end);
        if (curStart <= 0 && curEnd >= list.length) {
          filledRef.current = true;
          return;
        }
        let nextStart = curStart;
        let nextEnd = curEnd;
        let chars = 0;
        let count = 0;
        // Prefer filling upward (above the fold) first, then any trailing blocks below an anchor.
        if (nextStart > 0) {
          if (!isFollowing()) preparePrependAnchor();
          while (nextStart > 0 && count < FILL_SLICE_MAX_BLOCKS) {
            const candidate = list[nextStart - 1]!;
            if (count > 0 && chars + candidate.estChars > FILL_SLICE_MAX_CHARS) break;
            nextStart -= 1;
            chars += candidate.estChars;
            count += 1;
          }
        } else if (nextEnd < list.length) {
          while (nextEnd < list.length && count < FILL_SLICE_MAX_BLOCKS) {
            const candidate = list[nextEnd]!;
            if (count > 0 && chars + candidate.estChars > FILL_SLICE_MAX_CHARS) break;
            nextEnd += 1;
            chars += candidate.estChars;
            count += 1;
          }
        }
        curStart = nextStart;
        curEnd = nextEnd;
        startTransition(() => {
          setRange((prev) => {
            const s = Math.min(prev.start, nextStart);
            const e = Math.max(prev.end, nextEnd);
            return prev.start === s && prev.end === e ? prev : { start: s, end: e };
          });
        });
        if (curStart <= 0 && curEnd >= list.length) {
          filledRef.current = true;
          return;
        }
        await nextAnimationFrame();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isFilled, isFollowing, preparePrependAnchor]);

  // Outline jump flushes remaining blocks immediately so the target anchor exists.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || isFilled) return;
    const onJump = () => {
      filledRef.current = true;
      setRange({ start: 0, end: blocksRef.current.length });
    };
    scroller.addEventListener("penguin:outline-jump", onJump);
    return () => scroller.removeEventListener("penguin:outline-jump", onJump);
  }, [scrollRef, isFilled]);

  // Passively record rendered block heights into savedHeights only after a sliced transcript
  // finishes filling, avoiding ResizeObserver overhead during the switch frames themselves.
  const wasSlicedRef = useRef(!isFilled);
  if (!isFilled) wasSlicedRef.current = true;
  const shouldMeasureBlocks = savedHeights !== null && wasSlicedRef.current && isFilled;
  const itemRoRef = useRef<ResizeObserver | null>(null);
  const observedNodesRef = useRef<WeakSet<Element>>(new WeakSet());
  useEffect(() => {
    if (!shouldMeasureBlocks) return;
    const scroller = scrollRef.current;
    if (!scroller) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const key = (entry.target as HTMLElement).dataset?.streamBlock;
        if (!key) continue;
        const h = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height);
        if (h > 0) heightsRef.current.set(key, h);
      }
    });
    itemRoRef.current = ro;
    const seen = new WeakSet<Element>();
    observedNodesRef.current = seen;
    for (const el of scroller.querySelectorAll<HTMLElement>("[data-stream-block]")) {
      seen.add(el);
      ro.observe(el);
    }
    return () => {
      ro.disconnect();
      itemRoRef.current = null;
    };
  }, [shouldMeasureBlocks, scrollRef, blocks.length]);

  const start = Math.min(range.start, Math.max(0, blocks.length - 1));
  const end = Math.min(blocks.length, Math.max(range.end, start + 1));

  if (start === 0 && end >= blocks.length) {
    return <>{blocks.map(renderBlock)}</>;
  }

  let topSpacer = 0;
  for (let i = 0; i < start; i++) {
    topSpacer += heightsRef.current.get(blocks[i]!.key) ?? blocks[i]!.estHeight;
  }
  let bottomSpacer = 0;
  for (let i = end; i < blocks.length; i++) {
    bottomSpacer += heightsRef.current.get(blocks[i]!.key) ?? blocks[i]!.estHeight;
  }

  return (
    <>
      {topSpacer > 0 && <div aria-hidden data-stream-spacer="top" style={{ height: topSpacer }} />}
      {blocks.slice(start, end).map(renderBlock)}
      {bottomSpacer > 0 && (
        <div aria-hidden data-stream-spacer="bottom" style={{ height: bottomSpacer }} />
      )}
    </>
  );
}

function rangeForAnchor(
  blocks: readonly { key: string }[],
  anchorKey: string | null,
): { start: number; end: number } {
  if (anchorKey !== null) {
    const idx = blocks.findIndex((b) => b.key === anchorKey);
    if (idx >= 0) {
      return {
        start: Math.max(0, idx - 3),
        end: Math.min(blocks.length, idx + 12),
      };
    }
  }
  return {
    start: Math.max(0, blocks.length - 12),
    end: blocks.length,
  };
}

function VirtualizedMessageBlocks({
  blocks,
  scrollRef,
  isFollowing,
  savedHeights,
  initialAnchorKey,
  hasPendingAnchorRestore,
  restoreEpoch,
}: {
  blocks: { key: string; anchorId?: number; render: (suppressEnter?: boolean) => ReactNode }[];
  scrollRef: RefObject<HTMLDivElement | null>;
  isFollowing: () => boolean;
  savedHeights: Map<string, number> | null;
  initialAnchorKey: string | null;
  hasPendingAnchorRestore: () => boolean;
  restoreEpoch: number;
}) {
  const localHeightsRef = useRef<Map<string, number> | null>(null);
  const heightsRef = useRef<Map<string, number>>(
    savedHeights ?? (localHeightsRef.current ??= new Map<string, number>()),
  );
  if (savedHeights !== null && heightsRef.current !== savedHeights) {
    heightsRef.current = savedHeights;
  }
  const blocksRef = useRef(blocks);
  blocksRef.current = blocks;
  const [range, setRange] = useState<{ start: number; end: number }>(() =>
    rangeForAnchor(blocks, initialAnchorKey),
  );
  // If history arrived asynchronously after mount while an anchor restore is pending,
  // center the window on the anchor block immediately during render so it paints on Frame 1.
  if (initialAnchorKey !== null && hasPendingAnchorRestore()) {
    const idx = blocks.findIndex((b) => b.key === initialAnchorKey);
    if (idx >= 0 && (idx < range.start || idx >= range.end)) {
      setRange(rangeForAnchor(blocks, initialAnchorKey));
    }
  }
  const [jumpTarget, setJumpTarget] = useState<number | null>(null);
  const jumpTargetRef = useRef<number | null>(null);
  jumpTargetRef.current = jumpTarget;
  const [, bumpMeasure] = useState(0);

  const trailingStart = useCallback(
    (list: readonly { key: string }[], viewport: number): number => {
      const target = viewport + VIRTUAL_OVERSCAN_PX;
      let covered = 0;
      let start = list.length;
      while (start > 0 && (covered < target || list.length - start < 12)) {
        start -= 1;
        covered += heightsRef.current.get(list[start]!.key) ?? VIRTUAL_ESTIMATE_PX;
      }
      return start;
    },
    [],
  );

  const computeRange = useCallback(() => {
    const scroller = scrollRef.current;
    const list = blocksRef.current;
    if (!scroller || list.length === 0) return;
    if (hasPendingAnchorRestore() && initialAnchorKey !== null) {
      const next = rangeForAnchor(list, initialAnchorKey);
      setRange((prev) => (prev.start === next.start && prev.end === next.end ? prev : next));
      return;
    }
    const viewport = scroller.clientHeight || 800;
    // While auto-following at the bottom (including initial mount and <Activity> reveal before
    // scrollTop snaps to the bottom), stay pinned to a trailing window covering at least the
    // viewport + overscan (and at least 12 blocks) so short blocks never leave a blank top band.
    if (isFollowing() && jumpTargetRef.current === null) {
      const start = trailingStart(list, viewport);
      const end = list.length;
      setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
      return;
    }
    const top = Math.max(0, scroller.scrollTop - VIRTUAL_OVERSCAN_PX);
    const bottom = scroller.scrollTop + viewport + VIRTUAL_OVERSCAN_PX;
    let y = 0;
    let start = list.length;
    let end = list.length;
    for (let i = 0; i < list.length; i++) {
      const h = heightsRef.current.get(list[i]!.key) ?? VIRTUAL_ESTIMATE_PX;
      const nextY = y + h;
      if (start === list.length && nextY >= top) start = i;
      if (y > bottom) {
        end = i;
        break;
      }
      y = nextY;
    }
    if (start >= list.length) start = Math.max(0, list.length - 8);
    if (end <= start) end = Math.min(list.length, start + 8);
    setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
  }, [scrollRef, isFollowing, trailingStart, hasPendingAnchorRestore, initialAnchorKey]);

  const hiddenRef = useRef(false);
  useLayoutEffect(() => {
    if (restoreEpoch > 0) computeRange();
  }, [restoreEpoch, computeRange]);
  useLayoutEffect(() => {
    if (hiddenRef.current) {
      hiddenRef.current = false;
      if (isFollowing()) {
        const list = blocksRef.current;
        const viewport = scrollRef.current?.clientHeight || 800;
        const start = trailingStart(list, viewport);
        const end = list.length;
        setRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
      }
    }
    return () => {
      hiddenRef.current = true;
    };
  }, [isFollowing, scrollRef, trailingStart]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    let raf = 0;
    const schedule = () => {
      if (raf === 0) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          computeRange();
        });
      }
    };
    const onJump = (event: Event) => {
      const id = (event as CustomEvent<{ id?: number }>).detail?.id;
      if (typeof id !== "number") return;
      const list = blocksRef.current;
      const idx = list.findIndex((b) => b.anchorId === id);
      if (idx < 0) return;
      let offset = 0;
      for (let i = 0; i < idx; i++) {
        offset += heightsRef.current.get(list[i]!.key) ?? VIRTUAL_ESTIMATE_PX;
      }
      setJumpTarget(id);
      setRange({ start: Math.max(0, idx - 3), end: Math.min(list.length, idx + 8) });
      scroller.scrollTo({ top: Math.max(0, offset - 8) });
    };
    scroller.addEventListener("scroll", schedule, { passive: true });
    scroller.addEventListener("penguin:outline-jump", onJump);
    const ro = new ResizeObserver(schedule);
    ro.observe(scroller);
    return () => {
      scroller.removeEventListener("scroll", schedule);
      scroller.removeEventListener("penguin:outline-jump", onJump);
      ro.disconnect();
      if (raf !== 0) cancelAnimationFrame(raf);
    };
  }, [scrollRef, computeRange]);

  useEffect(() => {
    if (jumpTarget === null) return;
    const scroller = scrollRef.current;
    const anchor = scroller?.querySelector<HTMLElement>(`[data-outline-anchor="${jumpTarget}"]`);
    if (scroller && anchor) {
      scroller.scrollTo({ top: Math.max(0, anchor.offsetTop - 8) });
      setJumpTarget(null);
    }
  }, [jumpTarget, range, scrollRef]);

  const itemRoRef = useRef<ResizeObserver | null>(null);
  const nodeKeysRef = useRef(new Map<Element, string>());
  useEffect(() => {
    const ro = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const key = nodeKeysRef.current.get(entry.target);
        if (!key) continue;
        const h = Math.round(entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height);
        if (h > 0 && heightsRef.current.get(key) !== h) {
          heightsRef.current.set(key, h);
          changed = true;
        }
      }
      if (changed) {
        bumpMeasure((n) => n + 1);
        if (isFollowing()) computeRange();
      }
    });
    itemRoRef.current = ro;
    // Observe every block node whose ref attached on the initial render before this effect ran.
    for (const el of nodeKeysRef.current.keys()) ro.observe(el);
    return () => {
      ro.disconnect();
      itemRoRef.current = null;
    };
  }, [isFollowing, computeRange]);

  const start = Math.min(range.start, Math.max(0, blocks.length - 1));
  const end = Math.min(blocks.length, Math.max(range.end, start + 1));

  let topSpacer = 0;
  for (let i = 0; i < start; i++) {
    topSpacer += heightsRef.current.get(blocks[i]!.key) ?? VIRTUAL_ESTIMATE_PX;
  }
  let bottomSpacer = 0;
  for (let i = end; i < blocks.length; i++) {
    bottomSpacer += heightsRef.current.get(blocks[i]!.key) ?? VIRTUAL_ESTIMATE_PX;
  }

  return (
    <>
      {topSpacer > 0 && <div aria-hidden style={{ height: topSpacer }} />}
      {blocks.slice(start, end).map((b) => (
        <div
          key={b.key}
          ref={(el) => {
            if (!el) return;
            nodeKeysRef.current.set(el, b.key);
            itemRoRef.current?.observe(el);
            return () => {
              nodeKeysRef.current.delete(el);
              itemRoRef.current?.unobserve(el);
            };
          }}
        >
          {b.render()}
        </div>
      ))}
      {bottomSpacer > 0 && <div aria-hidden style={{ height: bottomSpacer }} />}
    </>
  );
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
  /**
   * Older history no longer loads by itself (the page holds as much as it loads unasked, see
   * HISTORY_AUTO_LOAD_BYTES): scrolling to the top loads nothing, and the row offers Load
   * earlier, one window per press.
   */
  held?: boolean;
}

/**
 * What a screen reader hears from the main conversation, politely and once: a reply finishing
 * and a tool call starting to wait for the person. Not the streamed text, token by token.
 * What is on screen when the stream mounts (history, an approval already waiting) is the
 * baseline, and is not announced.
 */
function useTranscriptAnnouncement(
  items: ChatItem[],
  pending: ReadonlyMap<string, PendingApproval>,
  enabled: boolean,
): string {
  const [said, setSaid] = useState("");
  const seenStats = useRef<number | null>(null);
  const seenApprovals = useRef<Set<string> | null>(null);
  let lastStats = -1;
  for (const item of items)
    if (item.kind === "task_stats" && item.id > lastStats) lastStats = item.id;
  useEffect(() => {
    if (!enabled) return;
    const words: string[] = [];
    if (seenStats.current !== null && lastStats > seenStats.current) {
      words.push(S.chat.announceReplyDone);
    }
    seenStats.current = Math.max(seenStats.current ?? -1, lastStats);
    const known = seenApprovals.current;
    const now = new Set(pending.keys());
    if (known !== null) {
      for (const [key, approval] of pending) {
        if (!known.has(key)) words.push(S.chat.announceApproval(approval.toolCall.payload.name));
      }
    }
    seenApprovals.current = now;
    // The same words twice (two replies in a row) still change the region: a trailing
    // no-break space alternates, which a screen reader does not read.
    const text = words.join(". ");
    if (words.length > 0) setSaid((prev) => (prev === text ? `${text}\u00a0` : text));
  }, [enabled, lastStats, pending]);
  return said;
}

/**
 * Back-to-bottom (shown once the reader scrolls away from content below the fold): it floats just
 * above the composer; a click returns to the bottom and re-enters follow, so the view keeps
 * tracking the live stream. It fades in and out (DESIGN.md §Motion, presence), out of reach while
 * it leaves, and is the scroller's own child, which the kit's mask band looks for.
 *
 * A component of its own, reading its flag itself, so coming and going (the frame the composer
 * folds in) renders the button and not the transcript.
 */
function JumpToLatest({ flag, onJump }: { flag: Flag; onJump: () => void }) {
  const shown = useFlag(flag);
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
  /**
   * The find-in-page region this transcript is (`data-find-region`). The main conversation and
   * the subagent panel are two of them, and the bar tells them apart by this value alone
   * (components/find/find-bar.tsx), which is why it is a prop rather than a constant.
   */
  findRegion?: string;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  // The Router's navigate, handed to the rendered links: an internal route (any page of the live
  // page table — a conversation, /org…, a workbench) is one the Router made, with its history
  // entry and its unsaved-form guard.
  const navigate = useNavigate();
  // A search of this region opens its collapsed work groups (lib/find-expand.ts).
  const revealedForFind = useRegionRevealed(scrollRef);
  const selectionMenu = useStreamSelectionMenu(onAddExcerpt);
  // Painted: the first frame after the conversation first showed messages. Rows that mount
  // after it are new and rise in (lib/motion-token.ts riseIn); reset on hide/unmount so
  // revealing a kept-alive <Activity> never re-runs footer checks or animations for history.
  const paintedRef = useRef(false);
  const risingParentsRef = useRef(new WeakSet<HTMLElement>());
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
  const enterRef = useCallback((el: HTMLElement | null) => {
    // Appended at the end only: nothing after it among the rows.
    if (el !== null && paintedRef.current && el.nextElementSibling === null) {
      const anim = riseIn(el);
      if (anim) {
        risingParentsRef.current.add(el);
        void anim.finished.then(
          () => risingParentsRef.current.delete(el),
          () => risingParentsRef.current.delete(el),
        );
      }
    }
  }, []);
  const enterContextValue = useMemo<EnterContextValue>(
    () => ({ enter: enterRef, paintedRef, risingParentsRef }),
    [enterRef],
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
  const pendingSliceAnchorRef = useRef<{ anchorBlockKey: string; anchorOffsetPx: number } | null>(
    null,
  );
  const lastSavedScrollRef = useRef<SessionScrollUiState | null>(savedScrollOnMountRef.current);
  const hasPendingAnchorRestore = useCallback(
    () => pendingRestoreAnchorRef.current !== null && !anchorMissingRef.current,
    [],
  );
  const isFollowing = useCallback(() => followRef.current?.snaps === true, []);
  const preparePrependAnchor = useCallback(() => {
    const el = scrollRef.current;
    if (!el || followRef.current?.snaps) return;
    pendingSliceAnchorRef.current = captureAnchorBlock(el);
  }, []);
  const initialAnchorKey =
    !anchorMissingInLoadedItems && pendingRestoreAnchorRef.current !== null
      ? pendingRestoreAnchorRef.current.anchorBlockKey
      : null;
  const virtualScrollValue = useMemo(
    () => ({
      scrollRef,
      disabled: revealedForFind,
      isFollowing,
      savedHeights,
      initialAnchorKey,
      hasPendingAnchorRestore,
      restoreEpoch,
      preparePrependAnchor,
    }),
    [
      revealedForFind,
      isFollowing,
      savedHeights,
      initialAnchorKey,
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
  if (followRef.current === null) {
    const nextFollow = createStreamFollow(() => untouched.current);
    if (savedScrollOnMountRef.current?.following === false) {
      // Restore paused-follow state without changing createStreamFollow's public signature.
      nextFollow.wheel(-1);
    }
    followRef.current = nextFollow;
  }
  const follow = followRef.current;
  // Back-to-bottom button visibility (a flag beside the follow object, which mutates outside React):
  // shown only when follow is off AND there is actually content below the fold. The second
  // condition matters: a wheel-up flick over a list that already fits the viewport exits follow
  // (stream-follow.ts keeps that rule deliberately) but must not surface a "jump to latest"
  // button with nothing to jump to. Synced after every event that can change either input
  // (wheel-up at the very top fires no scroll event, so syncing on scroll alone is not enough)
  // and in the version effect (content growing while unstuck fires no scroll event either).
  const [jump] = useState(() => createFlag());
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
  const syncJump = () => {
    const el = scrollRef.current;
    jump.set(
      !returningRef.current &&
        !follow.stick &&
        el !== null &&
        el.scrollHeight - el.scrollTop - el.clientHeight > 1,
    );
  };

  /** Held refs for prepend scroll anchoring (see the layout effect below). */
  const olderRef = useRef(older);
  olderRef.current = older;
  const lastPrependedRef = useRef(older?.prependedCount ?? 0);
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
  const persistScrollNow = (el: HTMLDivElement | null, allowUnmeasured = false) => {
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
    };
    lastSavedScrollRef.current = next;
    const snap = ensureSessionUiSnapshot(ui.scopeKey, ui.sessionId);
    if (snap) snap.scroll = next;
  };
  const schedulePersistScroll = () => {
    if (sessionUiRef.current === null || pendingRestoreAnchorRef.current !== null) return;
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
      persistScrollNow(scrollRef.current);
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
    const rel = measureBlockRelativeTop(el, node);
    const targetTop = Math.max(0, el.scrollTop + (rel.top - pending.anchorOffsetPx));
    // Clear pending restore BEFORE setting scrollTop so any scroll event fired by this assignment
    // is never misclassified as user scroll cancelling a pending restore.
    pendingRestoreAnchorRef.current = null;
    clearRestoreTimeout();
    el.scrollTop = targetTop;
    lastTopRef.current = targetTop;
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
  useLayoutEffect(() => {
    if (revealedForFind && pendingRestoreAnchorRef.current !== null) {
      dropPendingAnchorRestore(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealedForFind]);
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

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    // Any scroll event while a restore is still pending was not caused by applyPendingAnchorRestore
    // (which clears pendingRestoreAnchorRef before writing scrollTop): user scrollbar drag,
    // keyboard scroll, or find scroll takes control immediately.
    if (pendingRestoreAnchorRef.current !== null) {
      dropPendingAnchorRestore(false);
    }
    const prevTop = lastTopRef.current;
    lastTopRef.current = el.scrollTop;
    // Scrollbar-drag / keyboard scroll upward during the return cancels it (wheel/touch cancel in their own handlers).
    if (returningRef.current && prevTop !== null && el.scrollTop < prevTop - 1) {
      cancelReturn();
    }
    follow.scrolled({
      scrollTop: el.scrollTop,
      scrollHeight: el.scrollHeight,
      clientHeight: el.clientHeight,
    });
    maybeLoadOlder(el);
    recordAnchor(el);
    syncJump();
    schedulePersistScroll();
  };

  // The selection menu holds the view while it is open: it hangs off a point in the content, and
  // a snap during a live reply would scroll that point out from under it (the menu then closes,
  // as it does for any scroll that moves its anchor). Declared before the commit snap below so a
  // commit that opens the menu applies the hold first. Releasing it catches a view that was
  // following up with whatever arrived meanwhile; the user's own scrolling during the hold still
  // decides whether it was following (see stream-follow.ts).
  const menuOpen = selectionMenu.open;
  // A native anchor adjustment during reflow looks like the reader scrolling up. Let the browser
  // anchor history only while automatic follow is paused.
  useLayoutEffect(() => {
    const apply = () => {
      const el = scrollRef.current;
      if (el) el.style.overflowAnchor = jump.get() || menuOpen ? "auto" : "none";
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
  const savedScrollTopRef = useRef<number | null>(null);
  const pendingRestoreTopRef = useRef<number | null>(null);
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
      } else {
        const targetTop = savedScrollTopRef.current;
        pendingRestoreTopRef.current = targetTop;
        const el = scrollRef.current;
        if (el && targetTop !== null) {
          el.scrollTop = targetTop;
          lastTopRef.current = targetTop;
        }
        syncJump();
      }
    }
    const controller = untouched.current ? new AbortController() : null;
    if (controller) {
      const onInput = () => {
        untouched.current = false;
        controller.abort();
      };
      // A keyboard shortcut or a click in the outline can also move the transcript.
      for (const type of ["pointerdown", "keydown", "wheel", "touchstart"]) {
        document.addEventListener(type, onInput, {
          capture: true,
          passive: true,
          signal: controller.signal,
        });
      }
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
      controller?.abort();
      wasFollowingOnHideRef.current = follow.stick;
      const el = scrollRef.current;
      // React <Activity mode="hidden"> may apply display:none before cleanup (clamping scrollTop to
      // 0 while scrollHeight is 0); fall back to lastTopRef in that case.
      savedScrollTopRef.current = el && el.scrollHeight > 0 ? el.scrollTop : lastTopRef.current;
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

  // Prepend scroll anchoring runs synchronously before paint when older history lands above the
  // viewport while scrolled up. Ordinary mount, session switch, and streaming growth defer layout
  // reads out of the React commit task into ResizeObserver (which runs after Blink's natural
  // layout pass and before paint) or rAF, avoiding forced synchronous layout right after DOM writes.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const prepended = older?.prependedCount ?? 0;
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
  }, [version, follow, older?.prependedCount]);

  // Register ResizeObserver in useLayoutEffect so it observes before Frame 1 layout/paint on
  // initial mount and <Activity> reveal, snapping scrollTop to the latest reply pre-paint.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      // Cancel any queued rAF since ResizeObserver runs post-layout and pre-paint in the same frame.
      cancelFollowRaf();
      let contentHeight: number | null = null;
      let viewportHeight: number | null = null;
      for (const entry of entries) {
        const h = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
        if (entry.target === el) {
          viewportHeight = h;
          if (h > 0) lastObservedViewportPx = h;
        } else if (entry.target === el.firstElementChild) {
          contentHeight = h;
        }
      }
      if (olderRef.current?.hasMore) {
        lastHeightRef.current = contentHeight ?? el.scrollHeight;
      }
      if (pendingRestoreAnchorRef.current !== null && !follow.snaps) {
        applyPendingAnchorRestore(el);
      } else if (pendingSliceAnchorRef.current !== null && !follow.snaps) {
        const sliceAnchor = pendingSliceAnchorRef.current;
        pendingSliceAnchorRef.current = null;
        const node = el.querySelector<HTMLElement>(
          `[data-stream-block="${CSS.escape(sliceAnchor.anchorBlockKey)}"]`,
        );
        if (node) {
          const rel = measureBlockRelativeTop(el, node);
          const drift = rel.top - sliceAnchor.anchorOffsetPx;
          if (Math.abs(drift) > 1) {
            el.scrollTop = Math.max(0, el.scrollTop + drift);
            lastTopRef.current = el.scrollTop;
          }
        }
      } else if (pendingRestoreTopRef.current !== null && !follow.snaps) {
        const restore = pendingRestoreTopRef.current;
        pendingRestoreTopRef.current = null;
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
          followToBottom(el, follow);
        }
      }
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
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      follow.resume();
      stickToBottom(el, follow);
      syncJump();
      schedulePersistScroll();
      return;
    }
    cancelReturn();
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
        follow.resume();
        stickToBottom(live, follow);
        syncJump();
        schedulePersistScroll();
        return;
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

  // A read behind the transcript says so in the row (an older window loading, or the sync behind
  // the first paint); a failure keeps the row's retry. The row itself stands only where there
  // is history above, so a conversation that fits one window never gains or loses it.
  const reading =
    older !== undefined &&
    (older.loading || (older.error === null && (older.transfer?.fill ?? null) !== null));

  return (
    <MessageScrollerFrame
      aria-label={S.chat.transcriptLabel}
      ref={(el) => {
        scrollRef.current = el;
        if (scrollElRef) scrollElRef.current = el;
        selectionMenu.hostRef(el);
      }}
      data-find-region={findRegion}
      {...(older?.hasMore ? { [FIND_MORE_ATTR]: "true" } : {})}
      // The vertical padding is the content's, not the scrollport's: a work group's head sticks
      // to the scrollport's own top edge, with nothing of the transcript showing above it.
      className="px-4 md:px-6"
      // At the end the last line stands clear above the composer, whose foot lies over the
      // scrollport's last 3 units (ComposerFooter).
      contentClassName="mx-auto max-w-3xl pt-4 pb-7"
      // A selection inside the stream answers a secondary click with the app's own menu;
      // everything else keeps the browser's (see stream-selection-menu.tsx).
      onPointerDown={selectionMenu.hostProps.onPointerDown}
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
          <JumpToLatest flag={jump} onJump={jumpToLatest} />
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
        <div className="flex min-h-7 items-center justify-center">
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
                <EnterRefContext.Provider value={enterContextValue}>
                  <VirtualScrollContext.Provider value={virtualScrollValue}>
                    <ReplyTableRule>
                      <MessageItems items={items} ctx={ctx} />
                    </ReplyTableRule>
                  </VirtualScrollContext.Provider>
                </EnterRefContext.Provider>
              </ElidedBodiesContext.Provider>
            </FindRevealContext.Provider>
          </PlainLinksProvider>
        </WorkspaceLinksProvider>
      )}
    </MessageScrollerFrame>
  );
});
