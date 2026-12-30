/**
 * The rows of the main transcript that are mounted, with a spacer for those above and one for those
 * below. A short transcript mounts the screen the reader lands on first and fills in the rest, a slice
 * a frame. A longer one mounts the rows around the screen and moves that window as the reader scrolls.
 *
 * Nothing moves while the reader's hands are off the page: a spacer takes exactly the room its rows
 * took, a row is let go of further out than it is taken in, and only once the view has gone elsewhere.
 *
 * The rows stand in the same place of the same tree throughout, as the rest is filled in, as older
 * history joins above, as the find bar mounts all: one on screen is never mounted twice.
 *
 * The rows a selection starts and ends in stay wherever the reader goes, or the browser would move
 * its ends, and so does the row the keyboard is in. Those between come in for whoever reads the text
 * of the selection, a copy above all.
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
import { flushSync } from "react-dom";
import { toast } from "@prismshadow/penguin-kit";
import { S, canCopyLater, writeClipboardLater } from "@prismshadow/penguin-web/internal";
import { READS, REPLY_READ, focusedRow, pickedRows, wordsInSteps } from "./picked-rows";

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
/** The height a first screen covers at least, before the real one is known. */
const FIRST_SCREEN_MIN_VIEWPORT_PX = 800;
/** Less than both of these off the screen is mounted with it: a commit of its own costs more. */
const FIRST_SCREEN_MIN_OFFSCREEN_PX = 480;
const FIRST_SCREEN_MIN_OFFSCREEN_CHARS = 1200;
/** What a slice holds at most, by its text and its rows, to fit in a frame. */
const FILL_SLICE_MAX_CHARS = 4800;
const FILL_SLICE_MAX_BLOCKS = 6;
/** More rows than these come in for a copy a few a frame: at once they would hold the page up. */
const COPY_AT_ONCE_ROWS = 120;
const NO_KEYS: ReadonlySet<string> = new Set();

/** The scrollport's height as last observed (no layout read in a commit). */
let lastViewportPx = FIRST_SCREEN_MIN_VIEWPORT_PX;
export const transcriptViewport = () => lastViewportPx;
export function noteTranscriptViewport(px: number): void {
  if (px > 0) lastViewportPx = px;
}

const nextTask = (): Promise<void> => {
  const { scheduler } = globalThis as { scheduler?: { yield?: () => Promise<void> } };
  return scheduler?.yield?.() ?? new Promise((resolve) => setTimeout(resolve, 0));
};
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

/** The rows of the first frame: a screen of them around the end, or around `anchorKey`. */
export function initialScreenRange(
  blocks: readonly { key: string; estHeight: number; estChars?: number }[],
  heights: ReadonlyMap<string, number> | null,
  anchorKey: string | null,
  viewportPx: number = lastViewportPx,
  /** Where the anchor's row starts, from the top of the screen: negative inside a tall row. */
  anchorOffsetPx = 0,
): { start: number; end: number } {
  const { length } = blocks;
  const target = Math.max(viewportPx, FIRST_SCREEN_MIN_VIEWPORT_PX);
  const heightOf = (i: number) => heights?.get(blocks[i]!.key) ?? blocks[i]!.estHeight;
  const at = anchorKey === null ? -1 : blocks.findIndex((b) => b.key === anchorKey);
  let start = length;
  let end = length;
  let covered = 0;
  if (at >= 0) {
    end = at;
    let foot = anchorOffsetPx;
    while (end < length && (foot < target || end <= at + 1)) foot += heightOf(end++);
    start = Math.max(0, at - 1);
    for (let i = start; i < end; i++) covered += heightOf(i);
  }
  while (start > 0 && (covered < target || length - start < 2)) covered += heightOf(--start);

  let offPx = 0;
  let offChars = 0;
  for (let i = 0; i < length; i++) {
    if (i >= start && i < end) continue;
    offPx += heightOf(i);
    offChars += blocks[i]!.estChars ?? 0;
  }
  const isLittle =
    offPx < FIRST_SCREEN_MIN_OFFSCREEN_PX && offChars < FIRST_SCREEN_MIN_OFFSCREEN_CHARS;
  return isLittle ? { start: 0, end: length } : { start, end };
}

/** The window a long transcript opens on: around the restored anchor, else its last rows. */
function rangeForAnchor(
  blocks: readonly { key: string }[],
  anchorKey: string | null,
): { start: number; end: number } {
  const at = anchorKey === null ? -1 : blocks.findIndex((b) => b.key === anchorKey);
  return at >= 0
    ? { start: Math.max(0, at - 3), end: Math.min(blocks.length, at + VIRTUAL_MIN_ROWS) }
    : { start: Math.max(0, blocks.length - VIRTUAL_MIN_ROWS), end: blocks.length };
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
 * The space over each row as it stood under its neighbour, kept with the heights: the margins of what
 * is in the rows, collapsed. For a row that has only stood under the spacer, the space it had there.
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
 * The same rows in the list as it is now: moved down by what joined above, with what came in among
 * them, and to the end if they reached it. In a list with none of them a range at the end opens anew
 * (null), and one in the middle keeps its place.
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
 * The room of the rows that are not mounted. The browser must not hold a reader's place by it, or the
 * text under it moves as rows of another height take its place. `space` is what its neighbour stood
 * from the row that was there: a margin, as it collapses with the neighbour's own like that row's.
 */
function Spacer({
  at,
  height,
  space,
  over,
}: {
  /** The one over the rows around the screen, the one at the end, or one beside selected rows. */
  at: "top" | "bottom" | "between";
  height: number;
  space: number;
  /** The space over it, where rows stand on both sides. */
  over?: number;
}) {
  const margin = at === "bottom" ? { marginTop: space } : { marginBottom: space, marginTop: over };
  return (
    <div
      aria-hidden
      data-stream-spacer={at}
      style={{ height, ...margin, overflowAnchor: "none" }}
    />
  );
}

/** What the rows need of the view they stand in (transcript-scroll.ts). */
export interface RowsView {
  scrollRef: RefObject<HTMLDivElement | null>;
  /** Every row mounted, whatever is on screen: the find bar searches them. */
  showAll: boolean;
  isFollowing: () => boolean;
  /** Row heights kept from an earlier visit, and for the next. */
  savedHeights: Map<string, number> | null;
  /** The row the reader is to be put back at, and where it starts from the top of the screen. */
  initialAnchorKey: string | null;
  initialAnchorOffsetPx: number;
  hasPendingAnchorRestore: () => boolean;
  /** Changes when that has been given up. */
  restoreEpoch: number;
  /** Before rows are asked for above the reader: from here on their line is held. */
  preparePrependAnchor: () => void;
  /** The last of them are mounted. */
  filledAbove: () => void;
  /** Takes the function that puts the text back on the pixels it was drawn on. */
  evenOutRef: RefObject<(() => void) | null>;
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
}: RowsView & { blocks: readonly TranscriptRow[] }) {
  const [ownHeights] = useState(() => new Map<string, number>());
  const heightsRef = useRef(ownHeights);
  heightsRef.current = savedHeights ?? ownHeights;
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
  // As the find bar closes this holds for one commit more: a layout effect then closes the window
  // around the rows on screen, which never go.
  if (showAll && (range.start > 0 || range.end < blocks.length)) {
    range = rangeIn(blocks, { start: 0, end: blocks.length });
    setHeld(range);
  }
  const showAllRef = useRef(showAll);
  showAllRef.current = showAll;
  const rangeRef = useRef(range);
  rangeRef.current = range;
  /** Rows that are mounted wherever the window is: what is selected of them, and the focused one. */
  const [pinned, setPinned] = useState(NO_KEYS);
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned;
  const filling = !windowed && !showAll && (range.start > 0 || range.end < blocks.length);

  /**
   * Keeps the content as tall as it is until the next commit. React takes the rows out before it puts
   * in the room of those among them, and may be measured in between: the browser would pull the view up.
   * The spacers over and under all rows are no rows of the list, and the one above is there in time.
   */
  const holdRoom = useCallback(() => {
    const content = scrollRef.current?.firstElementChild as HTMLElement | null | undefined;
    if (content) content.style.minHeight = `${content.getBoundingClientRect().height}px`;
  }, [scrollRef]);
  useLayoutEffect(() => {
    const content = scrollRef.current?.firstElementChild as HTMLElement | null | undefined;
    if (content) content.style.minHeight = "";
  }, [scrollRef, held, pinned]);

  const setRange = useCallback(
    (start: number, end: number) => {
      const list = blocksRef.current;
      const next = rangeIn(list, { start, end });
      const was = rangeRef.current;
      const isSame = was.start === start && was.end === end && was.length === list.length;
      if (pinnedRef.current.size > 0 && !isSame) holdRoom();
      // What is decided again before this one is drawn goes on from it.
      rangeRef.current = next;
      setHeld((prev) =>
        prev.start === start && prev.end === end && prev.length === list.length ? prev : next,
      );
    },
    [holdRoom],
  );

  // ---- A short transcript: the rest is filled in between frames, upwards first.
  const listFirst = blocks[0]?.key;
  const listLength = blocks.length;
  useEffect(() => {
    if (!filling) return;
    let cancelled = false;
    void (async () => {
      // The first screen is painted before that.
      await nextFrame();
      let { start, end } = rangeRef.current;
      while (!cancelled && (start > 0 || end < listLength)) {
        await nextTask();
        if (cancelled) return;
        const list = blocksRef.current;
        // Another list is being drawn, or is drawn and has not ended this filling yet: these
        // indexes are not its own.
        if (list.length !== listLength || list[0]?.key !== listFirst) {
          await nextFrame();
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
        await nextFrame();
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
   * What the spacer above is taller by than its rows: the browser scrolls after the text by whole
   * device pixels, and the fraction that is left is made up here.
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
   * Whether the view has gone elsewhere since. Rows that come in or get another height change the
   * scroll position (the browser holds the text) or where the text stands (it doesn't), never both.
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

  const pin = useCallback(
    (keys: ReadonlySet<string>) => {
      holdRoom();
      pinnedRef.current = keys;
      setPinned(keys);
    },
    [holdRoom],
  );
  /** Pins the rows at the selection's ends and the focused one, and lets go of what was pinned. */
  const pinEnds = useCallback(() => {
    const content = scrollRef.current?.firstElementChild;
    if (!content) return;
    const list = blocksRef.current;
    const { start, end } = rangeRef.current;
    const was = pinnedRef.current;
    const picked = pickedRows(content, list);
    const keys = new Set<string>();
    for (const i of picked === null ? [] : [picked.start, picked.end - 1]) {
      const { key } = list[i]!;
      if ((i >= start && i < end) || was.has(key)) keys.add(key);
    }
    const focused = focusedRow(content);
    if (focused !== undefined) keys.add(focused);
    if (keys.size !== was.size || [...keys].some((key) => !was.has(key))) pin(keys);
  }, [scrollRef, pin]);

  const computeRange = useCallback(() => {
    const scroller = scrollRef.current;
    const list = blocksRef.current;
    if (!scroller || showAllRef.current || list.length <= VIRTUALIZE_MIN_BLOCKS) return;
    // Before any of it can be let go of.
    pinEnds();
    if (hasPendingAnchorRestore() && initialAnchorKey !== null) {
      const next = rangeForAnchor(list, initialAnchorKey);
      setRange(next.start, next.end);
      return;
    }
    const viewport = scroller.clientHeight || FIRST_SCREEN_MIN_VIEWPORT_PX;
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
    // One that follows its end is counted from there, wherever the view still is.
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
    // One of the window's own: a selected row may stand far above it.
    const first = rows.find((row) => row.key === list[held.start]?.key) ?? rows[0];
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
    pinEnds,
  ]);

  // Before the frame is drawn in which rows above the text came in or went.
  useLayoutEffect(keepOnPixel, [range.start, pinned, keepOnPixel]);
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
    // Whoever reads the selection takes its text as it stands when this returns.
    const onRead = (event: Event) => {
      const list = blocksRef.current;
      const content = scroller.firstElementChild;
      const picked = content && pickedRows(content, list);
      if (!content || !picked || event.defaultPrevented) return;
      const { start, end } = rangeRef.current;
      const pins = pinnedRef.current;
      const keys = list.slice(picked.start, picked.end).map((row) => row.key);
      const missing = keys.filter((key, i) => {
        const at = picked.start + i;
        return (at < start || at >= end) && !pins.has(key);
      });
      if (missing.length === 0) return;
      const mount = (more: readonly string[]) => {
        flushSync(() => pin(new Set([...pins, ...more])));
        for (const part of content.querySelectorAll('[data-slot="markdown"]'))
          part.dispatchEvent(new Event(REPLY_READ));
      };
      if (event.type !== "copy" || missing.length <= COPY_AT_ONCE_ROWS || !canCopyLater()) {
        mount(missing);
        setTimeout(pinEnds);
        return;
      }
      event.preventDefault();
      const id = toast.loading(S.common.copying);
      const text = wordsInSteps(content, keys, missing, async (more) => {
        await nextFrame();
        mount(more);
      }).finally(pinEnds);
      void writeClipboardLater(text).then((ok) =>
        ok ? toast.success(S.common.copied, { id }) : toast.error(S.common.copyFailed, { id }),
      );
    };
    for (const type of READS) window.addEventListener(type, onRead, true);
    document.addEventListener("selectionchange", pinEnds);
    scroller.addEventListener("focusin", pinEnds);
    scroller.addEventListener("scroll", schedule, { passive: true });
    scroller.addEventListener("penguin:outline-jump", onJump);
    const ro = new ResizeObserver(schedule);
    ro.observe(scroller);
    return () => {
      for (const type of READS) window.removeEventListener(type, onRead, true);
      document.removeEventListener("selectionchange", pinEnds);
      scroller.removeEventListener("focusin", pinEnds);
      scroller.removeEventListener("scroll", schedule);
      scroller.removeEventListener("penguin:outline-jump", onJump);
      ro.disconnect();
      if (raf !== 0) cancelAnimationFrame(raf);
    };
  }, [scrollRef, windowed, showAll, computeRange, heightOf, spaceOver, setRange, pin, pinEnds]);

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
        const h = entry.borderBoxSize[0]!.blockSize;
        if (key === undefined || h <= 0 || heightsRef.current.get(key) === h) continue;
        heightsRef.current.set(key, h);
        changed = true;
      }
      if (!changed) return;
      // The layout is clean here, so this costs nothing; and no scroll event tells of it.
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
  const isMounted = (i: number) =>
    (i >= start && i < end) || (windowed && pinned.has(blocks[i]!.key));
  // The spacer over the rows around the screen, which the text is held on its pixels by.
  let over = start;
  while (over > 0 && isMounted(over - 1)) over -= 1;
  // The first row mounted: nothing is estimated above the text any more.
  if (over === 0) evenRef.current = 0;
  const room = (from: number, to: number) => {
    let sum = 0;
    for (let i = from; i < to; i++) sum += spaceOver(blocks[i]!) + heightOf(blocks[i]!);
    return sum;
  };
  const gap = (from: number, to: number) => {
    if (to === blocks.length)
      return (
        <Spacer
          at="bottom"
          height={room(from, to) - spaceOver(blocks[from]!)}
          space={spaceOver(blocks[from]!)}
        />
      );
    const isTop = to === over;
    const above = from === 0 ? undefined : spaceOver(blocks[from]!);
    return (
      <Spacer
        key={from === 0 ? "over" : `over-${blocks[to]!.key}`}
        at={isTop ? "top" : "between"}
        height={room(from, to) - (above ?? 0) + (isTop ? evenRef.current : 0)}
        space={spaceOver(blocks[to]!)}
        {...(above === undefined ? {} : { over: above })}
      />
    );
  };
  let first = 0;
  while (first < blocks.length && !isMounted(first)) first += 1;
  let foot = blocks.length;
  while (foot > first && !isMounted(foot - 1)) foot -= 1;
  // One list, so a row that is pinned or let go of as the window moves stays the same one.
  const list: ReactNode[] = [];
  for (let i = first; i < foot;) {
    const from = i;
    while (!isMounted(i)) i += 1;
    if (i > from) list.push(gap(from, i));
    list.push(draw(blocks[i]!));
    i += 1;
  }
  return (
    <>
      {first > 0 ? gap(0, first) : null}
      {list}
      {foot < blocks.length ? gap(foot, blocks.length) : null}
    </>
  );
}
