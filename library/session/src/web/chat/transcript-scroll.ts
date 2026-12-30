/**
 * The view on a transcript: it follows the end of the conversation as it grows, or holds what the
 * reader looks at in its place while things around it change. stream-follow.ts decides which of the
 * two; use-transcript-scroll.ts calls what is here.
 *
 * What changes the height is answered in one place, `resized`: a ResizeObserver runs after the layout
 * and before the frame is painted, so the reader never sees the text elsewhere.
 */
import { HOLD_PLACE, READER_JUMP, inEditable } from "@prismshadow/penguin-web/internal";
import type { ChatItem, HistoryTransfer } from "@prismshadow/penguin-web/internal";
import { createFlag } from "./flag-store";
import {
  driftOf,
  headShort,
  lineAgain,
  readingLine,
  readingWord,
  saveLine,
  type ReadingLine,
} from "./reading-line";
import { movedSince, type ReadingPlace } from "./reading-place";
import {
  ensureSessionUiSnapshot,
  type SessionScrollUiState,
  type SessionUiContextValue,
} from "./session-ui-state";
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
  type Edges,
  type Place,
} from "./stream-follow";
import { hasRow } from "./transcript-blocks";
import { noteTranscriptViewport } from "./transcript-rows";

/** The older messages above the transcript, and how to get them. */
export interface OlderHistoryControls {
  /** There are messages before those loaded; coming near the top asks for them. */
  hasMore: boolean;
  loading: boolean;
  /** Why the last read of them failed. */
  error: string | null;
  errorCause?: unknown;
  /** How many windows have joined above. */
  prependedCount: number;
  onLoad: () => void;
  /** Reads behind the transcript, on another machine: a window coming over, and the rest syncing. */
  transfer?: Pick<HistoryTransfer, "older" | "fill">;
  /** A window came because the reader went up for it: only then is the beginning marked. */
  beyondTail?: boolean;
  /** Changes when the transcript was read again and took its own place: the reader stays put. */
  rereads?: number;
  /** No window comes by itself any more: the page holds enough. A press asks for the next. */
  held?: boolean;
}

/** How long after a glide has landed the rows around the end may still be measured. */
const LANDING_SETTLE_MS = 1000;
/** Frames after a message has come in, or its answer, in which the browser may pull the view up. */
const COMING_IN_FRAMES = 6;
/** How long after a press or a key a move of the view can still be its doing. */
const HAND_OFF_MS = 300;
/** How long the text must have stood still for a line to be let go: groups that open, a new width. */
const LINE_SETTLES_MS = 1000;
/** How long the view must have stood still for the word the reader is at to be looked for. */
const SCROLL_RESTS_MS = 120;
/** Coming this near to the top asks for older messages. */
const OLDER_TRIGGER_PX = 300;
const SCROLL_KEYS = new Set(["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "]);
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta"]);

function goalOf({ key, metaKey, target }: KeyboardEvent): "top" | "end" | null {
  if (inEditable(target as Node)) return null;
  if (key === "Home" || (key === "ArrowUp" && metaKey)) return "top";
  return key === "End" || (key === "ArrowDown" && metaKey) ? "end" : null;
}

/** Where a scrollbar that lies over the content can be pressed (px from the edge). */
const OVERLAID_BAR_PX = 16;
/** Whether a press is on the view's own scrollbar, beside the content or over it. */
function isOnScrollbar(el: HTMLElement, { target, clientX }: PointerEvent): boolean {
  if (target !== el) return false;
  const { left, width } = el.getBoundingClientRect();
  const x = clientX - left;
  const isBeside = x < el.clientLeft || x >= el.clientLeft + el.clientWidth;
  return isBeside || Math.min(x, width - x) < OVERLAID_BAR_PX;
}

const topIn = (scroller: HTMLElement, el: Element): number =>
  el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;

/** The frame's edges: while the message box grows, the scroller itself is drawn on its way along. */
const edgesOf = (scroller: HTMLElement): Edges => {
  const { top, bottom } = scroller.parentElement!.getBoundingClientRect();
  return { top, bottom };
};

/** How far a held line is from where the reader had it on the screen, under any header. */
function driftOnScreen(scroller: HTMLElement, line: ReadingLine & { edges: Edges }): number | null {
  const drift = driftOf(scroller, line);
  return drift === null ? null : drift + edgeShift(edgesOf(scroller), line.edges);
}

/**
 * Whether the answers of an approval are in sight at the foot of the view, where the button back to
 * the latest would lie on them.
 */
function answersAtFoot(view: HTMLElement): boolean {
  const foot = view.getBoundingClientRect().bottom;
  return [...view.querySelectorAll("[data-slot=confirmation-actions]")].some((row) => {
    const { top, height } = row.getBoundingClientRect();
    const card = row.closest("[data-slot=confirmation]") ?? row;
    return top < foot && card.getBoundingClientRect().bottom > foot - height * 1.5;
  });
}

/** A line held in its place while the page changes around it. */
interface HeldLine extends ReadingLine {
  edges: Edges;
  /** When it is let go, on the page's clock. */
  until: number;
  /** The position the view was given to hold it. */
  put: number;
  /** Rows are being mounted above it, slice by slice. */
  filling?: boolean;
  /** For a search: whether the reader has acted since, and the transcript's height as it was put. */
  touched?: boolean;
  height?: number;
  /** Its word is still to be found: it was noted while the view was scrolling. */
  inPassing?: boolean;
}

/** What the transcript shows, as of the last render. */
interface Shown {
  items: ChatItem[];
  older: OlderHistoryControls | undefined;
  /** How many approvals wait. */
  approvals: number;
  taskRunning: boolean;
  /** The find bar has its groups open. */
  searched: boolean;
}

export class TranscriptScroll {
  readonly ref: { current: HTMLDivElement | null } = { current: null };
  /** The same element, kept while the page is off screen: as it comes back its rows look for it first. */
  readonly rowsRef: { current: HTMLDivElement | null } = { current: null };
  readonly follow = createStreamFollow(
    () => this.untouched,
    () => this.settling,
  );
  /** The button back to the latest message is wanted; and it would cover an approval's answers. */
  readonly jump = createFlag();
  readonly covers = createFlag();
  /** The scrollbar is held: the view is where the hand has it, and the browser is not to correct that. */
  readonly bar = createFlag();
  shown!: Shown;
  /** Set by the rows: makes up for the part of a pixel that a scroll position can't have. */
  readonly evenOutRef: { current: (() => void) | null } = { current: null };

  /** Nobody has moved the view since it was put at its end: what moves it is layout. */
  private untouched: boolean;
  /** A finger or the mouse is down, and may hold the scrollbar, which does not say when it is let go. */
  private pressed = false;
  /** The reader has acted since the glide to the end began. */
  private grabbed = false;
  private landedAt = -Infinity;
  private comingIn = false;
  /** The glide's next frame, while it is under way. */
  private gliding = 0;
  private lastTop: number | null = null;
  /** Where the view stands on the page. */
  private place: Place | null = null;
  private line: HeldLine | null = null;
  /** The word a reader who has scrolled up is at, held when the width changes. */
  private resting: (ReadingLine & { edges: Edges; inPassing: boolean }) | null = null;
  private restTimer = 0;
  /**
   * The way to the first or the last text that a key began, and where. Rows that get their height
   * bring the view to rest short of it, and it goes on from there. Over with the next input, with a
   * key that moves nothing, and once something else has the view.
   */
  private way: { to: "top" | "end"; from: number } | null = null;
  private noteFrame = 0;
  private syncFrame = 0;
  /** The width the transcript was last laid out at. */
  private width = 0;
  /** Where the reader was before the commit that changes what stands above. */
  before: ReadingPlace | null = null;
  /** Where the page was left, and is still to be put. */
  private pending: SessionScrollUiState | null;
  /** While the page is hidden: whether it followed, or where it stood. */
  private left: { follows: boolean; top: number | null; edges: Edges | null } | null = null;
  private restoreTop: { top: number; edges: Edges | null } | null = null;

  constructor(
    saved: SessionScrollUiState | null,
    /** The place it was left at has been taken, or is given up. */
    private readonly onRestored: () => void,
  ) {
    this.pending = saved?.following === false ? saved : null;
    this.untouched = this.pending === null;
    if (this.pending !== null) this.follow.wheel(-1);
  }

  /** A glide has landed or a message has come in just now, and nobody has acted since. */
  private get settling(): boolean {
    const landed = performance.now() - this.landedAt < LANDING_SETTLE_MS;
    return this.untouched && (this.comingIn || landed);
  }

  get isGliding(): boolean {
    return this.gliding !== 0;
  }

  // ---- What the rows and the replies ask.

  /** It is at its end and stays there. Not on the way: rows mounted above push back what glides past. */
  readonly isFollowing = (): boolean => this.follow.snaps && !this.isGliding;
  readonly isHeld = (): boolean => this.follow.held;
  /** A reply has moved the view to keep its text in place. */
  readonly placed = (): void => {
    if (this.ref.current) this.follow.placed(metricsOf(this.ref.current));
  };
  readonly toEnd = (): number => {
    const el = this.ref.current;
    if (!el || !this.follow.snaps) return 0;
    return Math.max(0, el.scrollHeight - el.clientHeight - el.scrollTop);
  };
  /** The row the page was left at, for as long as the view is not there and it can still come. */
  get anchor(): SessionScrollUiState | null {
    const key = this.pending?.anchorBlockKey ?? null;
    const { items } = this.shown;
    return key === null || (items.length > 0 && !hasRow(items, key)) ? null : this.pending;
  }
  readonly hasPendingAnchorRestore = (): boolean => this.anchor !== null;
  /** Rows are about to be mounted above: one line is held for all of them. */
  readonly preparePrependAnchor = (): void => {
    const el = this.ref.current;
    if (!el || this.follow.snaps) return;
    const line = this.line ?? readingLine(el);
    if (line === null) return;
    const seen = { until: 0, edges: this.seenEdges(el), put: el.scrollTop };
    this.line = { ...seen, ...line, filling: true };
  };
  /** The last of them are in: the line is held once more, for them, and then let go. */
  readonly filledAbove = (): void => {
    if (this.line?.filling) this.line.filling = false;
  };

  // ---- The line the reader is at.

  /**
   * The edges the text on screen goes with, the last ones it was placed by: as a page is left its
   * header has changed already, and the text has not been moved yet.
   */
  private seenEdges(el: HTMLElement): Edges {
    const { top, bottom } = this.place ?? edgesOf(el);
    return { top, bottom };
  }

  /** A search is about to open the groups, or to fold them: the reader's line, or the hit, stays. */
  readonly holdForSearch = (hit: Element | null): void => {
    const el = this.ref.current;
    const line = el === null || this.follow.snaps ? null : readingWord(el, hit);
    if (el === null || line === null) {
      this.line = null;
      return;
    }
    const { scrollTop: put, scrollHeight: height } = el;
    this.line = {
      ...line,
      until: Infinity,
      edges: this.seenEdges(el),
      put,
      height,
      touched: false,
    };
  };

  /**
   * Notes the word the reader is at, for the next change of width: the browser holds a block, and not
   * the row of words in it. Finding it is too much for each frame of a scroll: until that rests only
   * the line is noted.
   */
  private note(el: HTMLElement): void {
    const inPassing = this.restTimer !== 0;
    const line = inPassing ? readingLine(el) : readingWord(el);
    // Between two widths the text may stand elsewhere already, and nobody has scrolled there.
    if (this.line === null && el.clientWidth === this.width)
      this.resting = line && { ...line, edges: this.seenEdges(el), inPassing };
  }

  private noteAtRest(): void {
    window.clearTimeout(this.restTimer);
    this.restTimer = window.setTimeout(() => {
      this.restTimer = 0;
      const el = this.ref.current;
      if (el) this.goOn(el);
      if (el && el.scrollHeight > 0 && !this.follow.stick && this.line === null) this.note(el);
    }, SCROLL_RESTS_MS);
  }

  /** The view rests: short of where a key sent it, it goes on. */
  private goOn(el: HTMLElement): void {
    const { way } = this;
    // Whatever else moved it meanwhile has it follow, or glide.
    const isShort = way !== null && !this.follow.stick && !this.isGliding;
    if (isShort && way.to === "top" && el.scrollTop > 0) {
      // The scroll event of this has it rest here again, and by then more rows may have a height.
      el.scrollTop = 0;
      return;
    }
    this.way = null;
    if (isShort && way.to === "end") this.toLatest();
  }

  private noteSoon(): void {
    if (this.noteFrame !== 0 || this.follow.stick || this.pending !== null) return;
    this.noteFrame = requestAnimationFrame(() => {
      this.noteFrame = 0;
      const el = this.ref.current;
      if (el && el.scrollHeight > 0 && !this.follow.stick) this.note(el);
    });
  }

  /** The transcript has been laid out: at another width the reader's word is held where it was. */
  private holdAtNewWidth(el: HTMLElement): void {
    const width = el.clientWidth;
    const isRewrapped = this.width !== 0 && width !== this.width;
    this.width = width;
    if (this.follow.snaps || this.isGliding || this.pending !== null) return;
    const { line, resting } = this;
    const until = performance.now() + LINE_SETTLES_MS;
    if (line !== null) {
      if (isRewrapped) line.until = Math.max(line.until, until);
    } else if (resting !== null && isRewrapped) {
      this.line = { ...resting, until, put: el.scrollTop };
    } else if (
      resting === null ||
      (resting.inPassing && this.restTimer === 0) ||
      Math.abs(driftOnScreen(el, resting) ?? Infinity) >= 0.5
    ) {
      this.note(el);
    }
  }

  /**
   * The reader takes the view. A group that is still folding goes away over it: it goes on from the
   * group's head, and as far from that as they have moved already.
   */
  private letLineGo(el: HTMLElement): void {
    const { line } = this;
    this.line = this.resting = null;
    const short = line === null ? 0 : headShort(el, line);
    if (line === null || short === 0) return;
    const by = short + edgeShift(edgesOf(el), line.edges) + el.scrollTop - line.put;
    el.scrollTop = this.lastTop = Math.max(0, el.scrollTop + by);
  }

  /** Puts the view so that the held line stands where the reader had it. */
  private keepLine(el: HTMLElement, line: HeldLine, drift: number, edges: Edges): void {
    const now = performance.now();
    if (line.until === Infinity) line.until = now + LINE_SETTLES_MS;
    const isFill = line.filling !== undefined;
    // Groups move in every frame, and the last one counts. Rows come in once, and what is left over
    // then stays: the layout itself counts in 64ths of a pixel.
    if (Math.abs(drift) >= (isFill ? 1 / 64 : 0.5)) {
      const top = Math.max(0, el.scrollTop + drift);
      scrollToFraction(el, el.firstElementChild as HTMLElement, top);
      if (!isFill) line.until = now + LINE_SETTLES_MS;
      this.follow.placed(metricsOf(el));
    }
    this.lastTop = line.put = el.scrollTop;
    line.height = el.scrollHeight;
    // The scroll still ran as the width changed: from this first width on it is the word.
    if (line.inPassing) {
      line.inPassing = false;
      const word = readingWord(el);
      if (word !== null) Object.assign(line, (this.resting = { ...word, edges, inPassing: false }));
    }
    if (line.filling || now <= line.until) return;
    this.line = null;
    if (this.resting?.inPassing) this.noteAtRest();
  }

  // ---- The place it was left at.

  /** Gives up the place it was left at; `toEnd`: it opens at the latest message instead. */
  dropRestore(toEnd: boolean): void {
    if (this.line?.filling) this.line = null;
    if (this.pending === null) return;
    this.pending = null;
    if (toEnd) {
      this.untouched = true;
      this.lastTop = null;
      this.follow.resume();
      this.jump.set(false);
      if (this.ref.current) followToBottom(this.ref.current, this.follow);
      this.syncSoon();
    }
    this.onRestored();
  }

  /** Puts the view where it was left, once that row is there; false while it isn't. */
  private restore(el: HTMLDivElement): boolean {
    const { pending } = this;
    if (pending === null || (el.scrollHeight === 0 && el.clientHeight === 0)) return false;
    if (this.anchor === null) {
      this.dropRestore(true);
      return false;
    }
    const row = el.querySelector<HTMLElement>(
      `[data-stream-block="${CSS.escape(pending.anchorBlockKey!)}"]`,
    );
    if (row === null) return false;
    const { line, edges } = pending;
    // Its groups may stand another way than when it was left: the find bar has opened or closed.
    const again =
      line !== undefined && line.found !== this.shown.searched ? lineAgain(row, line) : null;
    const drift =
      (again === null ? null : driftOf(el, again)) ?? topIn(el, row) - pending.anchorOffsetPx;
    const now = edgesOf(el);
    const shift = edges === undefined ? 0 : edgeShift(now, edges);
    // First: a scroll event while this is set is the reader's.
    this.pending = null;
    const top = Math.max(0, el.scrollTop + drift + shift);
    scrollToFraction(el, el.firstElementChild as HTMLElement, top);
    this.lastTop = el.scrollTop;
    this.place = placeOf(el, now);
    // Near the end this is not a reader who came back to it.
    this.follow.scrolled(metricsOf(el));
    this.follow.wheel(-1);
    return true;
  }

  /** Keeps where the reader is, for when the conversation is opened again. */
  private save({ scopeKey, sessionId }: SessionUiContextValue): void {
    const el = this.ref.current;
    if (this.pending !== null) return;
    let scroll: SessionScrollUiState | null = null;
    if (this.follow.stick) {
      scroll = { following: true, anchorBlockKey: null, anchorOffsetPx: 0 };
    } else if (el !== null && el.scrollHeight > 0) {
      const { top } = el.getBoundingClientRect();
      const rows = [...el.querySelectorAll<HTMLElement>("[data-stream-block]")];
      const row = rows.find((r) => r.getBoundingClientRect().bottom > top) ?? rows.at(-1);
      if (row === undefined) return;
      scroll = {
        following: false,
        anchorBlockKey: row.dataset.streamBlock!,
        // To the fraction: rounded it would be off by up to a pixel more on every visit.
        anchorOffsetPx: topIn(el, row),
        edges: this.seenEdges(el),
      };
      const at = readingLine(el);
      if (at !== null && row.contains(at.line))
        scroll.line = { ...saveLine(row, at), found: this.shown.searched };
    }
    const kept = scroll === null ? null : ensureSessionUiSnapshot(scopeKey, sessionId);
    if (kept !== null) kept.scroll = scroll;
  }

  // ---- What moves the view.

  /**
   * Says whether the button back to the latest is there: off the end, with something below. After a
   * wheel too, as one at the very top moves nothing.
   */
  private syncJump(): void {
    const el = this.ref.current;
    const isAway =
      el !== null &&
      !this.isGliding &&
      !this.follow.stick &&
      el.scrollHeight - el.scrollTop - el.clientHeight > 1;
    this.jump.set(isAway);
    this.covers.set(isAway && this.shown.approvals > 0 && answersAtFoot(el));
  }

  /** In the next frame, unless what changed has changed the height too (`resized`). */
  private syncSoon(): void {
    if (this.syncFrame !== 0) return;
    this.syncFrame = requestAnimationFrame(() => {
      this.syncFrame = 0;
      const el = this.ref.current;
      if (el === null) return;
      if (!this.restore(el) && !this.isGliding) followToBottom(el, this.follow);
      this.syncJump();
    });
  }

  private cancelSync(): void {
    cancelAnimationFrame(this.syncFrame);
    this.syncFrame = 0;
  }

  /** The messages changed. Before the frame is painted: what joined above keeps the text in place. */
  committed(): void {
    const el = this.ref.current;
    const { before } = this;
    this.before = null;
    if (el === null) return;
    if (before !== null && !this.isGliding) {
      if (this.follow.snaps) {
        // Not left to `resized`: a wheel before it ends the following, and the view would stay above.
        followToBottom(el, this.follow);
      } else {
        el.scrollTop += movedSince(el, before);
        this.evenOutRef.current?.();
        // A line held from a fold on is still held: it was not the reader who moved the view.
        if (this.line !== null) this.line.put = el.scrollTop;
        this.follow.placed(metricsOf(el));
      }
      this.lastTop = el.scrollTop;
    }
    this.syncSoon();
  }

  /** The transcript or its view has another size, and is laid out with it. */
  private resized(el: HTMLDivElement, entries: readonly ResizeObserverEntry[]): void {
    this.cancelSync();
    const content = el.firstElementChild as HTMLElement;
    let height: number | null = null;
    for (const { target, borderBoxSize } of entries) {
      const size = borderBoxSize[0]!.blockSize;
      if (target === el) noteTranscriptViewport(size);
      else height = size;
    }
    const edges = edgesOf(el);
    const isShown = edges.bottom > edges.top;
    let place: Place | null = null;
    const isRewrapped = isShown && el.clientWidth !== this.width;
    if (isShown) this.holdAtNewWidth(el);
    const { line, follow, restoreTop } = this;
    const drift = line === null ? null : driftOnScreen(el, line);
    if (drift === null) this.line = null;
    if (follow.snaps) {
      if (!this.isGliding) {
        // Not for a reply being written: each step would lay the whole transcript out once more.
        if (height !== null && !this.shown.taskRunning)
          fillUpToPixel(content, height, el.clientHeight);
        followToBottom(el, follow);
      }
    } else if (this.pending !== null) {
      this.restore(el);
    } else if (line !== null && drift !== null) {
      this.keepLine(el, line, drift, edges);
    } else if (restoreTop !== null) {
      this.restoreTop = null;
      // Left under another header than it comes back to: the text stays.
      const shift = restoreTop.edges === null ? 0 : edgeShift(edges, restoreTop.edges);
      el.scrollTop = this.lastTop = Math.max(0, restoreTop.top + shift);
    } else if (!this.isGliding && this.place !== null && isShown) {
      const frame = Number(document.timeline.currentTime);
      place = holdPlace(el, follow, edges, this.place, frame);
      this.lastTop = el.scrollTop;
    }
    // At the very top a new width moves nothing, so no event tells of it.
    if (isRewrapped && !follow.snaps) follow.placed(metricsOf(el));
    this.place = isShown ? (place ?? placeOf(el, edges)) : null;
    this.syncJump();
  }

  /**
   * On the fold's way, once its line has been held: what stands above the view, as the notice, can
   * find its lines after that. The text stays where it is on the screen, and the line is held there.
   */
  private staysUnderHead(el: HTMLDivElement): void {
    const { line, place } = this;
    if (line === null || place === null) return;
    const edges = edgesOf(el);
    const shift = edgeShift(edges, place);
    // The browser may have done it: a view that gets taller at its end is pulled back by as much.
    if (shift !== 0) el.scrollTop = place.took + shift;
    this.lastTop = line.put = el.scrollTop;
    this.place = placeOf(el, edges);
    this.follow.placed(metricsOf(el));
  }

  private scrolled(el: HTMLDivElement): void {
    // The place it was left at is not taken yet: whoever scrolled now has the view.
    if (this.pending !== null) this.dropRestore(false);
    const { line, follow } = this;
    // A search's groups get shorter by more than there is left below, and the browser pulls the view
    // up: no input is behind that, and `resized` puts it right in this frame.
    if (line?.touched === false && line.height !== el.scrollHeight) return;
    const isRewrapping = el.clientWidth !== this.width;
    // Not when the view is where it was put to hold the line, but for a last step of the browser's.
    if (line !== null && !isRewrapping && Math.abs(el.scrollTop - line.put) > 1)
      if (Math.abs(driftOnScreen(el, line) ?? Infinity) > 2) this.letLineGo(el);
    if (this.line === null && !isRewrapping) this.resting = null;
    this.noteAtRest();
    const { lastTop } = this;
    this.lastTop = el.scrollTop;
    this.place = scrolledPlace(el, this.place);
    // The scrollbar or a key, against the glide. With no input it is the browser: rows are measured.
    if (!this.untouched && lastTop !== null && el.scrollTop < lastTop - 1) this.stopGlide();
    const followed = follow.stick;
    follow.scrolled(metricsOf(el));
    // As after a glide: the browser may still pull it up, while rows are measured.
    if (!followed && follow.stick && this.way?.to === "end") this.landedAt = performance.now();
    // Back at the end and let go: what moves the view from here on is layout.
    if (!followed && follow.stick && !this.pressed) this.untouched = true;
    if (this.settling && !this.isGliding) followToBottom(el, follow);
    const { older } = this.shown;
    if (older?.error === null && older.held !== true && el.scrollTop < OLDER_TRIGGER_PX)
      this.loadOlder();
    this.syncJump();
    this.noteSoon();
  }

  private loadOlder(): void {
    const { older } = this.shown;
    if (!older?.hasMore || older.loading) return;
    // What joins holds the text, or one press of Home would load the whole history page by page.
    this.way = null;
    older.onLoad();
  }

  /** The reader's hand is on the view. */
  private taken(el: HTMLDivElement, isUp: boolean): void {
    this.dropRestore(false);
    this.letLineGo(el);
    if (isUp) this.stopGlide();
    this.syncJump();
    this.noteSoon();
  }

  private stopGlide(): void {
    cancelAnimationFrame(this.gliding);
    this.gliding = 0;
  }

  /**
   * Glides to the latest message and follows from there. By hand: a smooth scroll of the browser's
   * starts its easing anew each time the end moves, so it never gets there while a reply is written,
   * and a wheel can't stop it.
   */
  toLatest(): void {
    const el = this.ref.current;
    if (el === null) return;
    this.dropRestore(false);
    this.grabbed = false;
    const land = () => {
      this.gliding = 0;
      this.untouched = !this.grabbed;
      this.landedAt = performance.now();
      this.follow.resume();
      stickToBottom(el, this.follow);
      this.syncJump();
    };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return land();
    this.stopGlide();
    this.untouched = true;
    // From three screens away at most, however far it is.
    const far = el.scrollHeight - el.clientHeight - el.scrollTop;
    if (far > 3 * el.clientHeight) el.scrollTop = el.scrollHeight - 4 * el.clientHeight;
    let last = performance.now();
    const step = (now: number) => {
      const seconds = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const rest = el.scrollHeight - el.clientHeight - el.scrollTop;
      if (rest <= 1) return land();
      // Slower towards the end, and never slower than a reply can grow.
      el.scrollTop += Math.min(rest, Math.max(rest * Math.min(1, seconds * 10), 3200 * seconds));
      this.gliding = requestAnimationFrame(step);
    };
    this.gliding = requestAnimationFrame(step);
    this.syncJump();
  }

  /** Something that hangs off a point in the text holds the view still while it is open. */
  hold(isHeld: boolean): void {
    if (this.follow.held === isHeld) return;
    this.follow.hold(isHeld);
    if (!isHeld) this.syncSoon();
  }

  /**
   * A message has come in, or its answer: the page is laid out anew around the end, and the browser may
   * pull the view up in the middle of that. For a few frames only, as a screen reader moves it too.
   */
  comesIn(): () => void {
    this.comingIn = true;
    let left = COMING_IN_FRAMES;
    let frame = 0;
    const count = () => {
      left -= 1;
      if (left > 0) frame = requestAnimationFrame(count);
      else this.comingIn = false;
    };
    frame = requestAnimationFrame(count);
    return () => cancelAnimationFrame(frame);
  }

  // ---- On screen, and off it.

  /** The page is on screen, for the first time or again, until the returned call. */
  mount(ui: SessionUiContextValue | null, isGone: () => boolean): () => void {
    const el = this.ref.current!;
    const { signal, abort } = this.listen(el);
    const { left } = this;
    this.left = null;
    this.place = null;
    if (left?.follows) {
      this.untouched = true;
      this.lastTop = null;
      this.follow.resume();
      this.jump.set(false);
      this.syncSoon();
    } else if (left !== null && this.pending === null) {
      if (left.top !== null) {
        this.restoreTop = { top: left.top, edges: left.edges };
        el.scrollTop = this.lastTop = left.top;
      }
      this.syncJump();
    }
    const observer = new ResizeObserver((entries) => {
      // While the sidebar folds the text is drawn on its way, and where the reader's line is drawn says
      // nothing. The fold tells when it stands (`HOLD_PLACE`).
      const isOnItsWay = !this.follow.snaps && el.closest("[data-page-folding]") !== null;
      if (isOnItsWay) this.staysUnderHead(el);
      else this.resized(el, entries);
    });
    observer.observe(el);
    observer.observe(el.firstElementChild!);
    signal.addEventListener("abort", () => observer.disconnect());
    return () => {
      abort();
      this.stopGlide();
      this.cancelSync();
      cancelAnimationFrame(this.noteFrame);
      window.clearTimeout(this.restTimer);
      this.noteFrame = this.restTimer = 0;
      this.way = null;
      if (ui !== null && !isGone()) this.save(ui);
      const follows = this.follow.stick;
      // One that follows is put at its end again: reading its place would lay out a page that goes. One
      // that has not taken the place it was left at still has to.
      const top =
        follows || this.pending !== null ? null : el.scrollHeight > 0 ? el.scrollTop : this.lastTop;
      this.left = { follows, top, edges: this.place };
    };
  }

  private listen(el: HTMLDivElement): { signal: AbortSignal; abort: () => void } {
    const controller = new AbortController();
    const { signal } = controller;
    const { follow } = this;
    let handOff = 0;
    let handOffFrame = 0;
    // The view still follows, so the reader's last act has moved nothing.
    const letGo = () => {
      if (this.way?.from === el.scrollTop) this.way = null;
      if (follow.stick && !this.pressed) this.untouched = true;
    };
    const cancelHandOff = () => {
      window.clearTimeout(handOff);
      cancelAnimationFrame(handOffFrame);
    };
    // A frame reports what has scrolled before it runs its callbacks.
    const letGoSoon = () => {
      cancelHandOff();
      handOff = window.setTimeout(() => {
        handOffFrame = requestAnimationFrame(letGo);
      }, HAND_OFF_MS);
    };
    signal.addEventListener("abort", cancelHandOff);

    /**
     * Whether an input can scroll the transcript: one in its frame, which holds the scrollbar and the
     * outline too, or a jump said there. With nothing focused a key scrolls where the reader pressed
     * last, and Tab goes anywhere.
     */
    const frame = el.closest('[data-slot="message-scroller"]') ?? el;
    const canScroll = (event: Event) =>
      (event.target instanceof Node && frame.contains(event.target)) ||
      (event instanceof KeyboardEvent &&
        (event.key === "Tab" || (event.target === document.body && SCROLL_KEYS.has(event.key))));
    const onInput = (event: Event) => {
      const isKey = event instanceof KeyboardEvent;
      // By itself it does nothing: the key after it does.
      if (isKey && MODIFIERS.has(event.key)) return;
      this.way = null;
      if (!canScroll(event)) {
        if (event.type === "pointerdown") this.pressed = false;
        letGo();
        return;
      }
      // The wheel runs on after it has brought the view to its end.
      if (event instanceof WheelEvent && event.deltaY >= 0 && follow.stick) return;
      const to = isKey ? goalOf(event) : null;
      const isThere = to === "top" ? el.scrollTop <= 0 : follow.stick && this.untouched;
      // The same for End, pressed again.
      if (to === "end" && isThere) return;
      this.untouched = false;
      if (to !== null && !isThere) this.way = { to, from: el.scrollTop };
      if (this.line?.touched === false) this.line.touched = true;
      this.pressed = event.type === "pointerdown" || event.type === "touchstart";
      this.bar.set(event instanceof PointerEvent && isOnScrollbar(el, event));
      if (event.type !== "keydown") this.grabbed = true;
      if (this.pressed) cancelHandOff();
      else letGoSoon();
    };
    const onRelease = () => {
      this.pressed = false;
      this.bar.set(false);
      letGoSoon();
    };
    const early = { capture: true, passive: true, signal };
    for (const type of ["pointerdown", "keydown", "wheel", "touchstart", READER_JUMP])
      document.addEventListener(type, onInput, early);
    // A scrollbar may be let go of in silence: then the next move has no button down.
    const onMove = ({ buttons }: PointerEvent) => {
      if (buttons === 0 && this.bar.get()) onRelease();
    };
    document.addEventListener("pointermove", onMove, early);
    // A drag out of the transcript ends without a pointerup.
    for (const type of ["pointerup", "touchend", "touchcancel", "dragend"])
      document.addEventListener(type, onRelease, early);

    const on = <K extends keyof HTMLElementEventMap>(
      type: K,
      listener: (event: HTMLElementEventMap[K]) => void,
      passive = true,
    ) => el.addEventListener(type, listener, { passive, signal });
    on("scroll", () => this.scrolled(el));
    // Not passive, though nothing is prevented: the browser then hands over the first tick before it
    // scrolls, and no text that comes in between can pull the view back down.
    on(
      "wheel",
      ({ deltaY }) => {
        if (deltaY === 0) return;
        follow.wheel(deltaY);
        this.taken(el, deltaY < 0);
      },
      false,
    );
    on("touchstart", ({ touches }) => follow.touchStart(touches[0]!.clientY));
    on("touchmove", ({ touches }) => {
      follow.touchMove(touches[0]!.clientY);
      this.taken(el, true);
    });
    on("touchend", () => follow.touchEnd());
    on("keydown", ({ key }) => {
      if (SCROLL_KEYS.has(key)) this.dropRestore(false);
    });
    el.addEventListener("penguin:outline-jump", () => this.dropRestore(false), { signal });
    el.addEventListener(HOLD_PLACE, () => this.resized(el, []), { signal });
    return { signal, abort: () => controller.abort() };
  }

  /** The find bar asks for older messages: also after a failure, and wherever the view is. */
  readonly loadOlderForSearch = (): void => this.loadOlder();
}
