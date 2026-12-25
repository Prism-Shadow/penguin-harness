/**
 * The rows of the main transcript that are mounted, with a spacer for those above and one for
 * those below.
 *
 * - A short transcript (up to `VIRTUALIZE_MIN_BLOCKS` rows) mounts the screen the reader lands on
 *   in the first frame and the rest in slices after it, each within a frame.
 * - A longer one mounts the rows around the screen and moves that window as the reader scrolls.
 *
 * Nothing here moves while the reader's hands are off the page. A spacer takes exactly the room its
 * rows took, the space between them included; a row is let go of further out than it is taken in;
 * and rows are let go of only once the view has gone elsewhere in the conversation. Until it does,
 * the window can only grow, by rows it does not have, so it comes to rest.
 *
 * One component draws both, and the rows stand in the same place of the same tree throughout: as
 * the rest is filled in, as older history joins above and carries the transcript past the limit,
 * as the find bar mounts every row. A row on screen is never mounted twice, so it keeps what is
 * open in it and nothing flickers. The mounted range names its rows by index, so it moves along
 * with them when rows join above (`carryRange`).
 */
import {
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

export interface TranscriptRow {
  key: string;
  /** The id an outline entry names this row by. */
  anchorId?: number;
  estHeight: number;
  estChars: number;
  render: () => ReactNode;
}

const VIRTUALIZE_MIN_BLOCKS = 20;
/** How far from the screen a row is mounted. */
const TAKE_IN_PX = 800;
/** How far from the screen a mounted row is taken out: clearly further, so no edge serves both. */
const LET_GO_PX = 1200;
/** Rows a window holds at least, however tall: short ones never leave a blank band above. */
const VIRTUAL_MIN_ROWS = 12;
/**
 * Floor on the initial screen coverage target (px) committed synchronously on Frame 1, so
 * approximate height estimates never under-fill the scrollport before its real height is read.
 */
const FIRST_SCREEN_MIN_VIEWPORT_PX = 800;
/**
 * Minimum estimated off-screen height (px, about two average rows) required before splitting a
 * medium transcript across frames. Below this, the overhead of an extra React commit and spacer
 * swap outweighs rendering the remaining row synchronously.
 */
const FIRST_SCREEN_MIN_OFFSCREEN_PX = 480;
/**
 * Minimum off-screen text volume (characters, roughly one short multi-paragraph reply) that
 * still warrants progressive slicing even when a dense row's height estimate is conservative,
 * keeping heavy off-screen Markdown parsing off Frame 1.
 */
const FIRST_SCREEN_MIN_OFFSCREEN_CHARS = 1200;
/** Per-slice text cap (~10–15 ms of Markdown + React commit) to keep each yielded fill ≤ 1 frame. */
const FILL_SLICE_MAX_CHARS = 4800;
/** Per-slice row count cap so short consecutive tool/text rows stay inside one frame budget. */
const FILL_SLICE_MAX_BLOCKS = 6;

/** The scrollport's height as last observed (no layout read in a commit). */
let lastViewportPx = FIRST_SCREEN_MIN_VIEWPORT_PX;
export const transcriptViewport = () => lastViewportPx;
export function noteTranscriptViewport(px: number): void {
  if (px > 0) lastViewportPx = px;
}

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
 * Computes the minimal initial row range covering one visible viewport around either the
 * bottom of the transcript (when following) or the restored message anchor (when scrolled up).
 * Uses cached measured heights when available and content-based estimates otherwise (zero
 * layout reads inside React commit).
 */
export function initialScreenRange(
  blocks: readonly { key: string; estHeight: number; estChars?: number }[],
  heights: ReadonlyMap<string, number> | null,
  anchorKey: string | null,
  viewportPx: number = lastViewportPx,
  /** Where the anchor's row starts, from the top of the screen: negative inside a tall row. */
  anchorOffsetPx = 0,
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
    // Don't pay an extra fill commit + layout pass for a single tiny off-screen row.
    if (offPx < FIRST_SCREEN_MIN_OFFSCREEN_PX && offChars < FIRST_SCREEN_MIN_OFFSCREEN_CHARS) {
      return { start: 0, end: blocks.length };
    }
    return { start, end };
  };

  if (anchorKey !== null) {
    const idx = blocks.findIndex((b) => b.key === anchorKey);
    if (idx >= 0) {
      let end = idx;
      let foot = anchorOffsetPx;
      while (end < blocks.length && (foot < target || end <= idx + 1)) {
        foot += hOf(end);
        end += 1;
      }
      let start = Math.max(0, idx - 1);
      let covered = 0;
      for (let i = start; i < end; i++) covered += hOf(i);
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

/** The window a long transcript opens on: around the restored anchor, else its last rows. */
function rangeForAnchor(
  blocks: readonly { key: string }[],
  anchorKey: string | null,
): { start: number; end: number } {
  if (anchorKey !== null) {
    const idx = blocks.findIndex((b) => b.key === anchorKey);
    if (idx >= 0) {
      return {
        start: Math.max(0, idx - 3),
        end: Math.min(blocks.length, idx + VIRTUAL_MIN_ROWS),
      };
    }
  }
  return {
    start: Math.max(0, blocks.length - VIRTUAL_MIN_ROWS),
    end: blocks.length,
  };
}

/** What a list of rows measures: a row's own height, and the space between it and the one above. */
export interface RowRoom {
  count: number;
  height: (index: number) => number;
  spaceOver: (index: number) => number;
}

/**
 * The rows to have mounted for a screen `viewport` px tall, counted outwards from one whose top is
 * known, in px below the screen's. A row that is not mounted comes in within `TAKE_IN_PX` of the
 * screen. One that is stays within `LET_GO_PX`, or wherever it is unless `letGo`.
 */
export function rowsInReach(
  { count, height, spaceOver }: RowRoom,
  from: { index: number; top: number },
  viewport: number,
  held: { start: number; end: number },
  letGo: boolean,
): { start: number; end: number } {
  /** Whether a row that far off the screen's edge (px, negative on it) is to be there. */
  const inReach = (index: number, off: number) =>
    off <= TAKE_IN_PX || (index >= held.start && index < held.end && (!letGo || off <= LET_GO_PX));
  let { index: start, top } = from;
  while (start > 0 && inReach(start - 1, spaceOver(start) - top)) {
    top -= spaceOver(start) + height(start - 1);
    start -= 1;
  }
  while (start < count - 1 && !inReach(start, -top - height(start))) {
    top += height(start) + spaceOver(start + 1);
    start += 1;
  }
  let end = start + 1;
  let bottom = top + height(start);
  while (end < count && inReach(end, bottom + spaceOver(end) - viewport)) {
    bottom += spaceOver(end) + height(end);
    end += 1;
  }
  return { start, end };
}

/**
 * The space over each row as it stood under its neighbour, kept with the heights it was measured
 * with. It is the margins of what is in the rows, collapsed, so only the layout knows it. For a row
 * that has only stood under the spacer it is the space it had there: what goes when the row does.
 */
const spacesWith = new WeakMap<Map<string, number>, Map<string, number>>();
function spacesFor(heights: Map<string, number>): Map<string, number> {
  let spaces = spacesWith.get(heights);
  if (spaces === undefined) spacesWith.set(heights, (spaces = new Map()));
  return spaces;
}

/** A mounted row, and where it stands: px below the top of the screen. */
interface StandingRow {
  key: string;
  el: Element;
  top: number;
  bottom: number;
}

/** The mounted rows as they are laid out. Notes their heights and the space over each. */
function measureRows(scroller: HTMLElement, heights: Map<string, number>): StandingRow[] {
  const content = scroller.firstElementChild as HTMLElement | null;
  const rows: StandingRow[] = [];
  if (content === null) return rows;
  const spaces = spacesFor(heights);
  const screen = scroller.getBoundingClientRect().top;
  /** Where what stands over a row ends, and whether that is the spacer and not its neighbour. */
  let foot = 0;
  let underSpacer = false;
  for (const el of content.children) {
    const { streamBlock: key, streamSpacer: spacer } = (el as HTMLElement).dataset;
    const rect = el.getBoundingClientRect();
    const height = rect.bottom - rect.top;
    if (key !== undefined && height > 0) {
      // The conversation's first row, with nothing over it.
      if (el === content.firstElementChild) {
        const inset = parseFloat(getComputedStyle(content).paddingTop) || 0;
        foot = content.getBoundingClientRect().top + inset;
      }
      heights.set(key, height);
      if (!underSpacer || !spaces.has(key)) spaces.set(key, rect.top - foot);
      rows.push({ key, el, top: rect.top - screen, bottom: rect.bottom - screen });
    }
    foot = rect.bottom;
    underSpacer = spacer !== undefined;
  }
  return rows;
}

/** The first row that reaches into the screen, or the one nearest above it. */
function rowOnScreen(rows: readonly StandingRow[]): StandingRow {
  return rows.find((row) => row.bottom > 0) ?? rows[rows.length - 1]!;
}

/** What is being read, and where on the screen it starts. */
interface Reading {
  el: Element;
  top: number;
}

/**
 * The row on screen, or in a reply that began above the screen its first part that reaches into it:
 * what is above the screen in the same reply may get another height too (a picture, a diagram).
 */
function readingIn(row: StandingRow, screen: number): Reading {
  if (row.top < 0) {
    for (const el of row.el.querySelectorAll(".pk-typography > *")) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom > screen && rect.bottom > rect.top) return { el, top: rect.top - screen };
    }
  }
  return { el: row.el, top: row.top };
}

/** The mounted rows, and the list their indexes count in. */
interface RowRange {
  start: number;
  end: number;
  /** Keys of the first row mounted and of the last. */
  from: string | undefined;
  to: string | undefined;
  /** Key of the list's first row, and how many rows it has. */
  first: string | undefined;
  length: number;
}

export function rangeIn(
  list: readonly { key: string }[],
  { start, end }: { start: number; end: number },
): RowRange {
  const [from, to] = [list[start]?.key, list[end - 1]?.key];
  return { start, end, from, to, first: list[0]?.key, length: list.length };
}

/**
 * The same rows in the list as it is now: older history joined above moves them down by as many
 * rows, a row that came in among them is mounted with them, and a range that reached the end still
 * does. A short transcript that was mounted whole stays whole. In a list read afresh, with none of
 * the rows, a range at the end opens anew (null) and one in the middle keeps its place.
 */
export function carryRange(
  held: RowRange,
  blocks: readonly { key: string }[],
  short: boolean,
): RowRange | null {
  const at = (key: string | undefined) => blocks.findIndex((b) => b.key === key);
  const toEnd = held.end >= held.length;
  if (short && toEnd && held.start === 0) return rangeIn(blocks, { start: 0, end: blocks.length });
  const [from, to, first] = [at(held.from), at(held.to), at(held.first)];
  if (from < 0 && first < 0 && toEnd) return null;
  const by = Math.max(0, first);
  const end = to < 0 ? held.end + by : to + 1;
  return rangeIn(blocks, {
    start: Math.min(from < 0 ? held.start + by : from, blocks.length),
    end: toEnd ? blocks.length : Math.min(end, blocks.length),
  });
}

/**
 * The room of the rows that are not mounted. The browser keeps a reader's place by the first thing
 * it finds on screen, and never by this: a spacer an edge of which is on screen stays where it is
 * as rows of another height than estimated take its place, and the text under it would move.
 *
 * `space` is what its neighbour stood from the row that was there. As a margin it collapses with
 * the neighbour's own, as that row's did, so the neighbour stands where it stood.
 */
function Spacer({ at, height, space }: { at: "top" | "bottom"; height: number; space: number }) {
  const margin = at === "top" ? { marginBottom: space } : { marginTop: space };
  return (
    <div
      aria-hidden
      data-stream-spacer={at}
      style={{ height, ...margin, overflowAnchor: "none" }}
    />
  );
}

export function TranscriptRows({
  blocks,
  showAll,
  scrollRef,
  isFollowing,
  savedHeights,
  initialAnchorKey,
  initialAnchorOffsetPx,
  hasPendingAnchorRestore,
  restoreEpoch,
  preparePrependAnchor,
  filledAbove,
  evenOutRef,
}: {
  blocks: readonly TranscriptRow[];
  /** Every row mounted, whatever is on screen: the find bar searches them. */
  showAll: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  isFollowing: () => boolean;
  savedHeights: Map<string, number> | null;
  initialAnchorKey: string | null;
  initialAnchorOffsetPx: number;
  hasPendingAnchorRestore: () => boolean;
  restoreEpoch: number;
  /** Before rows are asked for above the reader: from here on their line is held. */
  preparePrependAnchor: () => void;
  /** The last of them are mounted. */
  filledAbove: () => void;
  /** Takes the function that puts the text back on the pixels it was drawn on. */
  evenOutRef: RefObject<(() => void) | null>;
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
  const windowed = blocks.length > VIRTUALIZE_MIN_BLOCKS;

  const opening = (): RowRange =>
    rangeIn(
      blocks,
      windowed
        ? rangeForAnchor(blocks, initialAnchorKey)
        : initialScreenRange(
            blocks,
            heightsRef.current,
            initialAnchorKey,
            lastViewportPx,
            initialAnchorOffsetPx,
          ),
    );
  const [held, setHeld] = useState<RowRange>(opening);
  let range = held;
  if (range.length !== blocks.length || range.first !== blocks[0]?.key) {
    range = carryRange(range, blocks, !windowed) ?? opening();
    setHeld(range);
  }
  // History that arrives while an anchor restore is pending mounts the anchor's row at once.
  if (initialAnchorKey !== null && hasPendingAnchorRestore()) {
    const idx = blocks.findIndex((b) => b.key === initialAnchorKey);
    if (idx >= 0 && (idx < range.start || idx >= range.end)) {
      range = opening();
      setHeld(range);
    }
  }
  // Find reads every row. The window stays whole for the commit that ends it too: the rows on
  // screen are never taken out, and the layout effect below then closes it around them.
  if (showAll && (range.start > 0 || range.end < blocks.length)) {
    range = rangeIn(blocks, { start: 0, end: blocks.length });
    setHeld(range);
  }
  const showAllRef = useRef(showAll);
  showAllRef.current = showAll;
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const filling = !windowed && !showAll && (range.start > 0 || range.end < blocks.length);

  const setRange = useCallback((start: number, end: number) => {
    const list = blocksRef.current;
    const next = rangeIn(list, { start, end });
    // What is decided again before this one is drawn goes on from it.
    rangeRef.current = next;
    setHeld((prev) =>
      prev.start === start && prev.end === end && prev.length === list.length ? prev : next,
    );
  }, []);

  // ---- A short transcript: the rest is filled in between frames, upwards first.
  const listFirst = blocks[0]?.key;
  const listLength = blocks.length;
  useEffect(() => {
    if (!filling) return;
    let cancelled = false;
    void (async () => {
      // Let the first-screen commit paint before scheduling off-screen fill slices.
      await nextAnimationFrame();
      let { start, end } = rangeRef.current;
      while (!cancelled && (start > 0 || end < listLength)) {
        await yieldToMain();
        if (cancelled) return;
        const list = blocksRef.current;
        // Another list is being drawn, or is drawn and has not ended this filling yet: these
        // indexes are not its own.
        if (list.length !== listLength || list[0]?.key !== listFirst) {
          await nextAnimationFrame();
          continue;
        }
        let chars = 0;
        let count = 0;
        const fits = (candidate: TranscriptRow) => {
          if (count >= FILL_SLICE_MAX_BLOCKS) return false;
          if (count > 0 && chars + candidate.estChars > FILL_SLICE_MAX_CHARS) return false;
          chars += candidate.estChars;
          count += 1;
          return true;
        };
        if (start > 0) {
          if (!isFollowing()) preparePrependAnchor();
          while (start > 0 && fits(list[start - 1]!)) start -= 1;
        } else {
          while (end < listLength && fits(list[end]!)) end += 1;
        }
        const next = { start, end };
        startTransition(() => {
          // Rows that joined meanwhile restart the filling, in the new list's indexes.
          setHeld((prev) => {
            if (prev.first !== listFirst || prev.length !== listLength) return prev;
            const s = Math.min(prev.start, next.start);
            const e = Math.max(prev.end, next.end);
            return prev.start === s && prev.end === e ? prev : rangeIn(list, { start: s, end: e });
          });
        });
        await nextAnimationFrame();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [filling, listFirst, listLength, isFollowing, preparePrependAnchor]);

  const above = filling && range.start > 0;
  useLayoutEffect(() => {
    if (!above) filledAbove();
  }, [above, filledAbove]);

  // Outline jump mounts the remaining rows immediately so the target anchor exists.
  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !filling) return;
    const onJump = () => setRange(0, blocksRef.current.length);
    scroller.addEventListener("penguin:outline-jump", onJump);
    return () => scroller.removeEventListener("penguin:outline-jump", onJump);
  }, [scrollRef, filling, setRange]);

  // ---- A long transcript: the window follows the scroll position.
  const [jumpTarget, setJumpTarget] = useState<number | null>(null);
  const jumpTargetRef = useRef<number | null>(null);
  jumpTargetRef.current = jumpTarget;
  const heightOf = useCallback(
    (row: TranscriptRow) => heightsRef.current.get(row.key) ?? row.estHeight,
    [],
  );
  /** The space over a row; none for one that was never mounted. */
  const spaceOver = useCallback(
    (row: TranscriptRow) => spacesFor(heightsRef.current).get(row.key) ?? 0,
    [],
  );
  /**
   * What the spacer above is taller by than the rows it stands for. When what is above the text
   * turns out taller or shorter than it was, the browser scrolls after the text by whole device
   * pixels: the fraction that is left is made up here, so the text stays on the pixels it is drawn
   * on.
   */
  const evenRef = useRef(0);
  /** What is being read, and where it stood when the page was last looked at. */
  const textRef = useRef<Reading | null>(null);
  const keepOnPixel = useCallback(() => {
    const scroller = scrollRef.current;
    const text = textRef.current;
    const spacer = scroller?.querySelector<HTMLElement>('[data-stream-spacer="top"]');
    if (!scroller || !spacer || !text?.el.isConnected) return;
    const top = text.el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const pixels = window.devicePixelRatio || 1;
    const off = (top - text.top) * pixels;
    // The reader scrolls by whole pixels too: what is less than one is all the browser's.
    const rest = (Math.abs(off) < 1 ? off : off - Math.round(off)) / pixels;
    // The layout itself counts in 64ths of a px.
    if (Math.abs(rest) < 1 / 64) return;
    evenRef.current -= rest;
    // The height the next render gives it too.
    spacer.style.height = `${parseFloat(spacer.style.height) - rest}px`;
  }, [scrollRef]);
  /** Where the reader was when rows were last let go of: a row there, and the scroll position. */
  const placeRef = useRef<{ key: string; top: number; scrollTop: number } | null>(null);
  /**
   * Whether the view has gone elsewhere in the conversation since. Rows that come in, or whose
   * height settles, change either the scroll position (the browser holds the text where it is) or
   * where the text stands (it does not), never both. A screen with none of the rows on it is
   * elsewhere however it got there.
   */
  const wentElsewhere = useCallback(
    (rows: readonly StandingRow[], scrollTop: number, viewport: number) => {
      const was = placeRef.current;
      const at = rowOnScreen(rows);
      if (was !== null && at.bottom > 0 && at.top < viewport) {
        if (Math.abs(scrollTop - was.scrollTop) <= 1) return false;
        const there = rows.find((row) => row.key === was.key);
        if (there !== undefined && Math.abs(there.top - was.top) <= 1) return false;
      }
      placeRef.current = { key: at.key, top: at.top, scrollTop };
      return true;
    },
    [],
  );

  const computeRange = useCallback(() => {
    const scroller = scrollRef.current;
    const list = blocksRef.current;
    if (!scroller || showAllRef.current || list.length <= VIRTUALIZE_MIN_BLOCKS) return;
    if (hasPendingAnchorRestore() && initialAnchorKey !== null) {
      const next = rangeForAnchor(list, initialAnchorKey);
      setRange(next.start, next.end);
      return;
    }
    const viewport = scroller.clientHeight || 800;
    // Before the text's new place is noted: what is above it may have got its height since (a
    // picture), and this may hear of it before the observer of the rows does.
    keepOnPixel();
    const rows = measureRows(scroller, heightsRef.current);
    const held = rangeRef.current;
    const room: RowRoom = {
      count: list.length,
      height: (i) => heightOf(list[i]!),
      spaceOver: (i) => spaceOver(list[i]!),
    };
    // While auto-following at the bottom (including initial mount and <Activity> reveal before
    // scrollTop snaps to the bottom), stay pinned to a trailing window covering at least the
    // viewport and what is taken in above it: counted from the end, wherever the view still is.
    if (isFollowing() && jumpTargetRef.current === null) {
      textRef.current = null;
      const last = list.length - 1;
      const { start } = rowsInReach(
        room,
        { index: last, top: viewport - room.height(last) },
        viewport,
        held,
        true,
      );
      setRange(Math.max(0, Math.min(start, list.length - VIRTUAL_MIN_ROWS)), list.length);
      return;
    }
    const first = rows[0];
    if (first === undefined) return;
    const { scrollTop } = scroller;
    const index = list.findIndex((b) => b.key === first.key);
    const next = rowsInReach(
      room,
      { index: Math.max(0, index), top: first.top },
      viewport,
      held,
      wentElsewhere(rows, scrollTop, viewport),
    );
    textRef.current = readingIn(rowOnScreen(rows), scroller.getBoundingClientRect().top);
    setRange(next.start, next.end);
  }, [
    scrollRef,
    isFollowing,
    heightOf,
    spaceOver,
    keepOnPixel,
    wentElsewhere,
    setRange,
    hasPendingAnchorRestore,
    initialAnchorKey,
  ]);

  // Before the frame is drawn in which rows above the text came in or went.
  useLayoutEffect(keepOnPixel, [range.start, keepOnPixel]);
  useLayoutEffect(() => {
    evenOutRef.current = keepOnPixel;
  }, [evenOutRef, keepOnPixel]);

  useLayoutEffect(() => {
    if (restoreEpoch > 0) computeRange();
  }, [restoreEpoch, computeRange]);
  // The find bar closed: back to the window around where the reader is.
  const wasShowingAll = useRef(showAll);
  useLayoutEffect(() => {
    if (wasShowingAll.current && !showAll) {
      placeRef.current = null;
      computeRange();
    }
    wasShowingAll.current = showAll;
  }, [showAll, computeRange]);
  const hiddenRef = useRef(false);
  useLayoutEffect(() => {
    if (hiddenRef.current) {
      hiddenRef.current = false;
      if (isFollowing()) computeRange();
    }
    return () => {
      hiddenRef.current = true;
    };
  }, [isFollowing, computeRange]);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || !windowed || showAll) return;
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
      let offset = spaceOver(list[idx]!);
      for (let i = 0; i < idx; i++) offset += spaceOver(list[i]!) + heightOf(list[i]!);
      setJumpTarget(id);
      setRange(Math.max(0, idx - 3), Math.min(list.length, idx + 8));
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
  }, [scrollRef, windowed, showAll, computeRange, heightOf, spaceOver, setRange]);

  useEffect(() => {
    if (jumpTarget === null) return;
    const scroller = scrollRef.current;
    const anchor = scroller?.querySelector<HTMLElement>(`[data-outline-anchor="${jumpTarget}"]`);
    if (scroller && anchor) {
      scroller.scrollTo({ top: Math.max(0, anchor.offsetTop - 8) });
      setJumpTarget(null);
    }
  }, [jumpTarget, range, scrollRef]);

  // ---- Heights: what a spacer stands for once its rows are taken out. A short transcript is
  // measured only after it was filled in slices, off the frames of the switch itself.
  const slicedRef = useRef(filling);
  if (filling) slicedRef.current = true;
  const measuring = windowed || (savedHeights !== null && slicedRef.current && !filling);
  const measureRef = useRef<{ ro: ResizeObserver; seen: Set<Element> } | null>(null);
  const observeRows = useCallback(() => {
    const measure = measureRef.current;
    const content = scrollRef.current?.firstElementChild;
    if (!measure || !content) return;
    const mounted = new Set<Element>();
    for (const el of content.children) {
      if (!(el instanceof HTMLElement) || el.dataset.streamBlock === undefined) continue;
      mounted.add(el);
      if (!measure.seen.has(el)) measure.ro.observe(el);
    }
    for (const el of measure.seen) if (!mounted.has(el)) measure.ro.unobserve(el);
    measure.seen = mounted;
  }, [scrollRef]);
  useLayoutEffect(observeRows);
  useEffect(() => {
    if (!measuring) return;
    const ro = new ResizeObserver((entries) => {
      let changed = false;
      for (const entry of entries) {
        const key = (entry.target as HTMLElement).dataset.streamBlock;
        // To the fraction: a spacer stands for many rows, and rounding each would add up.
        const h = entry.borderBoxSize?.[0]?.blockSize ?? entry.contentRect.height;
        if (key === undefined || h <= 0 || heightsRef.current.get(key) === h) continue;
        heightsRef.current.set(key, h);
        changed = true;
      }
      if (!changed) return;
      // The layout is clean here, so this reads it for nothing. Also with the reader further up: a
      // row above the text may get its height late (a picture), and one that folds brings the end
      // of the window closer, and neither fires a scroll event.
      computeRange();
    });
    measureRef.current = { ro, seen: new Set() };
    observeRows();
    return () => {
      ro.disconnect();
      measureRef.current = null;
    };
  }, [measuring, computeRange, observeRows]);

  // A row's element is kept while the list is the same one, so a move of the range hands React
  // the rows it already has and it renders only those that come in.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const drawn = useMemo(() => new Map<TranscriptRow, ReactNode>(), [blocks]);
  const draw = (row: TranscriptRow): ReactNode => {
    let node = drawn.get(row);
    if (node === undefined) drawn.set(row, (node = row.render()));
    return node;
  };

  const start = Math.min(range.start, Math.max(0, blocks.length - 1));
  const end = Math.min(blocks.length, Math.max(range.end, start + 1));
  // The first row mounted: nothing is estimated above the text any more.
  if (start === 0) evenRef.current = 0;
  const room = (rows: readonly TranscriptRow[]) =>
    rows.reduce((sum, b) => sum + spaceOver(b) + heightOf(b), 0);
  return (
    <>
      {start > 0 && (
        <Spacer
          at="top"
          height={room(blocks.slice(0, start)) + evenRef.current}
          space={spaceOver(blocks[start]!)}
        />
      )}
      {blocks.slice(start, end).map(draw)}
      {end < blocks.length && (
        <Spacer
          at="bottom"
          height={room(blocks.slice(end)) - spaceOver(blocks[end]!)}
          space={spaceOver(blocks[end]!)}
        />
      )}
    </>
  );
}
