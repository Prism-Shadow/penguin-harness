/**
 * The place a person is at in an open file, kept as what they read and not as an offset.
 *
 * Text wraps into more rows as its box gets narrower, so one offset is another sentence at every
 * width. In numbered lines the place is the line at the top edge (code-place.ts); in rendered text
 * it is the block there and how much of the block is above the edge.
 */
import { readCodePlace, restoreCodePlace, type CodePlace } from "./code-place";
import { leaveFarTextOut } from "./far-blocks";

export interface ReadingPlace extends CodePlace {
  /**
   * The rendered block at the top edge: its index among its siblings, level by level from the
   * text's root. Absent where the box holds no rendered text.
   */
  block?: number[];
  /** The share of that block above the edge, 0 to 1; 0 while its top is still below. */
  above?: number;
}

/** The root of rendered text in a scroll box. */
const TEXT = '.md-body, [data-slot="document-reader-content"]';

/** The first child of `el` that ends below `edge`, which is where the reader is. */
function childAt(el: Element, edge: number): { index: number; rect: DOMRect } | null {
  const children = el.children;
  for (let index = 0; index < children.length; index += 1) {
    const rect = children[index]!.getBoundingClientRect();
    if (rect.bottom > edge && rect.height > 0) return { index, rect };
  }
  return null;
}

/** Reads where `box` is. */
export function readReadingPlace(box: HTMLElement): ReadingPlace {
  const text = box.querySelector(TEXT);
  if (text === null) return readCodePlace(box);
  const place: ReadingPlace = { top: box.scrollTop, left: box.scrollLeft, line: -1, inset: 0 };
  const edge = box.getBoundingClientRect().top;
  const block: number[] = [];
  let at: Element = text;
  for (;;) {
    const next = childAt(at, edge);
    // Down to the smallest block: what stands in a row of text moves along the row as it wraps.
    if (next === null || getComputedStyle(at.children[next.index]!).display.startsWith("inline"))
      break;
    at = at.children[next.index]!;
    block.push(next.index);
    place.inset = next.rect.top - edge;
    place.above = Math.max(0, -place.inset) / next.rect.height;
    if (place.inset >= 0) break;
  }
  return block.length === 0 ? place : { ...place, block };
}

/** The offset of a place in rendered text, as it is laid out now. */
function offsetOf(box: HTMLElement, place: ReadingPlace): number {
  // The very top stays the very top, whatever stands above the first block.
  let at: Element | null = place.top <= 0 ? null : box.querySelector(TEXT);
  for (const index of place.block ?? []) at = at?.children[index] ?? null;
  if (at === null) return place.top;
  const rect = at.getBoundingClientRect();
  const above = place.above ?? 0;
  const past = above > 0 ? above * rect.height : -place.inset;
  return box.scrollTop + rect.top - box.getBoundingClientRect().top + past;
}

/** Puts `box` back at `place`; at its offset where it no longer holds what the place names. */
export function restoreReadingPlace(box: HTMLElement, place: ReadingPlace): void {
  if (place.block === undefined) {
    restoreCodePlace(box, place);
    return;
  }
  box.scrollTop = offsetOf(box, place);
  box.scrollLeft = place.left;
}

/** A scroll box whose place is kept through every width it takes. */
export interface KeptPlace {
  readonly box: HTMLElement;
  release(): void;
}

/** How long a scroll rests before its place is read: the blocks are measured then, not on the way. */
const REST_MS = 120;
/** How far from its place a box may stand and still be at it: less than a row. */
const SAME_PX = 8;

/**
 * Keeps `box` at what is being read while its width changes, frame by frame, before the paint. The
 * place is the one the person last scrolled to, so a box that goes narrow and wide again comes back
 * to exactly that. While the width goes on changing, only the text near the view is laid out for
 * it (far-blocks.ts). `at` is where the box starts; `onRest` hears each place that is read.
 */
export function keepReadingPlace(
  box: HTMLElement,
  { at, onRest }: { at?: ReadingPlace | null; onRest?: (place: ReadingPlace) => void } = {},
): KeptPlace {
  let place = at ?? null;
  /** The offset this put the box at: a scroll that ends there is not the person's. */
  let put = Number.NaN;
  /** The width it was last placed at; 0 until it is first laid out. */
  let width = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  /** Whether the browser itself keeps what is in view in its place as the text above it changes. */
  const anchors = globalThis.CSS?.supports("overflow-anchor", "auto") ?? false;
  const restore = (to: ReadingPlace) => {
    restoreReadingPlace(box, to);
    put = box.scrollTop;
  };
  /**
   * Lays text out of view out again by `take`, with what is in view staying where it stands. That
   * is not `place`: the person may have just begun to scroll, by a pixel or two. And nothing is
   * written where the browser does it, as a write would end a scroll that is still gliding.
   */
  const holding = (take: () => void) => {
    const here = anchors ? null : readReadingPlace(box);
    take();
    if (here !== null) restoreReadingPlace(box, here);
  };
  const far = leaveFarTextOut(
    box,
    () => {
      const text = box.querySelector(TEXT);
      return (text?.childElementCount === 1 ? text.firstElementChild : text)?.children ?? [];
    },
    holding,
  );
  // Where the text above changed its height the browser scrolls too, to hold what is in view: still
  // the same place, and reading it again at another width would round it. So is the end of the text,
  // where a wider box shows all that is left before the place gets to the top edge.
  const atPlace = () => {
    if (place?.block === undefined) return false;
    const end = box.scrollHeight - box.clientHeight;
    return Math.abs(Math.min(offsetOf(box, place), end) - box.scrollTop) < SAME_PX;
  };
  const read = () => {
    clearTimeout(resting);
    resting = undefined;
    if (!atPlace()) place = readReadingPlace(box);
    if (place !== null) onRest?.(place);
  };
  const onScroll = () => {
    far.scrolled();
    // At another width than it was placed at, the box has just been laid out anew: the observer
    // places it before this frame is painted.
    if (Math.abs(box.scrollTop - put) < 1 || (width > 0 && box.clientWidth !== width)) return;
    // Nor is it a scroll of the person's: taken for one, the next width would be read, not kept.
    if (resting === undefined && atPlace()) return;
    put = Number.NaN;
    clearTimeout(resting);
    resting = setTimeout(read, REST_MS);
  };
  if (place !== null) restore(place);
  const observer =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          const now = box.clientWidth;
          // A box in a hidden pane has no width, and keeps its offset by itself.
          if (now === 0 || now === width) return;
          width = now;
          // Still on its way: the browser's own anchor held it through this change.
          const held = place === null || resting !== undefined ? null : place;
          if (held === null) read();
          far.sized(held === null ? undefined : () => restore(held));
        });
  box.addEventListener("scroll", onScroll, { passive: true });
  observer?.observe(box);
  return {
    box,
    release: () => {
      // Left before the scroll had rested: where it stands now is the place. A box that is gone or
      // hidden has none to read.
      if (resting !== undefined && box.clientWidth > 0) read();
      clearTimeout(resting);
      far.release();
      observer?.disconnect();
      box.removeEventListener("scroll", onScroll);
    },
  };
}
