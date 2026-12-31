/**
 * Leaves the far blocks of a long text out of layout while its width changes.
 *
 * Every width wraps every paragraph again, and a document or a conversation is many times longer
 * than what is in view. So while an edge is dragged, a block far from the view keeps the height it
 * had and is not looked into. The blocks in view and near it are never touched: a block that is
 * skipped keeps its children's margins inside itself, and would stand elsewhere. One is laid out
 * again before it can be seen, and all of them, a few at a time, once the width rests.
 *
 * What is left out is missing from a selection's text, wherever that goes: a copy, a drag out of the
 * window, a menu for the selected text. So a block that is selected is never left out.
 *
 * Known limit: it is missing from what a screen reader is given too, for the drag and about half a
 * second after it. The block with the focus is always there.
 */

/** Under this many blocks the whole text is laid out: there is little to leave out. */
const MANY = 12;
/** How long a width rests before the text far from the view is laid out for it. */
const REST_MS = 300;
/** The same with the edge let go: only the width it ends with may still come. */
const LET_GO_MS = 32;
/**
 * What may need all of the text, wherever it is: a jump measures the way it goes (a key, a press on
 * a button or the scrollbar), a selection is read whole, and so is a page that is printed.
 */
const NEEDS_ALL = [
  "keydown",
  "pointerdown",
  "contextmenu",
  "selectionchange",
  "copy",
  "cut",
  "beforeprint",
];
/** What a press drags to change a width. */
const EDGE = '[role="separator"]';

export interface FarText {
  /**
   * The box has another width, and is laid out at it. `place` puts it where it was, for a box that
   * keeps its place itself; it runs again after each change to what is laid out.
   */
  sized(place?: () => void): void;
  /** The box has scrolled: what has come near is laid out before it can be seen. */
  scrolled(): void;
  release(): void;
}

/**
 * Leaves the far text out while the width of the scroll box `box` changes. `find` gives its blocks
 * in reading order. `hold` runs what lays text out again with nothing in view moving; the browser
 * does that by itself where it anchors a scroll.
 */
export function leaveFarTextOut(
  box: HTMLElement,
  find: () => ArrayLike<Element>,
  hold: (take: () => void) => void = (take) => take(),
): FarText {
  /** Both in reading order: the view is after the last one above and before the first one below. */
  let above: HTMLElement[] = [];
  let below: HTMLElement[] = [];
  /** The first block after the ones above: it stands or moves with what is in view. */
  let after: Element | undefined;
  /** The block that makes up a part of a pixel in its own height (`takeAtRest`). */
  let padded: HTMLElement | undefined;
  /** Runs while the width is changing, and on until the far text is laid out again. */
  let settling: ReturnType<typeof setTimeout> | undefined;
  let skipping = false;
  let pressed = false;
  let letGoAt = Number.NEGATIVE_INFINITY;
  const unpad = () => {
    if (padded !== undefined) padded.style.paddingBlockEnd = "";
    padded = undefined;
  };

  const take = (blocks: HTMLElement[]) => {
    for (const block of blocks) {
      block.style.contentVisibility = "";
      block.style.containIntrinsicBlockSize = "";
    }
    return blocks.length > 0;
  };
  /**
   * Takes blocks back while the text rests. The ones above have another height now, and the browser
   * scrolls after it by whole pixels of the screen. The part of a pixel that is left would move all
   * that is in view, a tremble long after the hand has let go. So they change by whole pixels in
   * all: one that is still left out makes up the rest, and once none is, one that has come back.
   */
  const takeAtRest = (blocks: HTMLElement[]) => {
    const farthest = above[0] ?? blocks.find((block) => precedes(block, after));
    const top = () => (after?.isConnected ? after.getBoundingClientRect().top + box.scrollTop : 0);
    const before = top();
    take(blocks);
    if (farthest === undefined) return;
    const pixel = 1 / (window.devicePixelRatio || 1);
    const off = (((top() - before) % pixel) + pixel) % pixel;
    if (off < 0.01 || off > pixel - 0.01) return;
    const { style } = farthest;
    if (above.length > 0) {
      const height = parseFloat(style.containIntrinsicBlockSize);
      style.containIntrinsicBlockSize = `${height + pixel - off}px`;
      return;
    }
    const padding = parseFloat(getComputedStyle(farthest).paddingBlockEnd) || 0;
    style.paddingBlockEnd = `${padding + pixel - off}px`;
    padded = farthest;
  };
  /** Whether a block holds a part of what is selected. */
  const selected = () => {
    const selection = document.getSelection();
    const ranges = Array.from({ length: selection?.rangeCount ?? 0 }, (_, i) =>
      selection!.getRangeAt(i),
    ).filter((range) => !range.collapsed);
    return (block: HTMLElement) => ranges.some((range) => range.intersectsNode(block));
  };
  /** The view and half its height on both sides. */
  const near = () => {
    const { top, bottom, height } = box.getBoundingClientRect();
    return { top: top - height / 2, bottom: bottom + height / 2 };
  };

  /** Leaves out what is far from the view as it is laid out now. */
  const skip = () => {
    const blocks = find();
    if (blocks.length < MANY) return;
    const { top, bottom } = near();
    above = [];
    below = [];
    after = undefined;
    const heights = new Map<HTMLElement, number>();
    const back: HTMLElement[] = [];
    const held = selected();
    for (const block of Array.from(blocks)) {
      if (!(block instanceof HTMLElement)) continue;
      const rect = block.getBoundingClientRect();
      const side = rect.bottom < top ? above : rect.top > bottom ? below : null;
      if (side !== above) after ??= block;
      // Some may still be left out from before.
      const out = block.style.contentVisibility === "hidden";
      // The element with the focus would lose it.
      if (side === null || block.contains(document.activeElement) || held(block)) {
        if (out) back.push(block);
        continue;
      }
      side.push(block);
      if (!out) heights.set(block, rect.height);
    }
    take(back);
    for (const [block, height] of heights) {
      block.style.containIntrinsicBlockSize = `${height}px`;
      block.style.contentVisibility = "hidden";
    }
  };
  /**
   * Takes back what has come near the view since; true where that was something, as the text then
   * has another height and more of it may be near. One that is gone from the page is as near as any.
   */
  const reveal = () => {
    const { top, bottom } = near();
    let first = above.length;
    while (first > 0 && !isBeyond(above[first - 1]!, (rect) => rect.bottom < top)) first -= 1;
    let end = 0;
    while (end < below.length && !isBeyond(below[end]!, (rect) => rect.top > bottom)) end += 1;
    return take([...above.splice(first), ...below.splice(0, end)]);
  };
  /** Takes back the nearest ones, about two views of text; true while there are more. */
  const revealSome = () => {
    // In a hidden pane nothing has a height, and all of them come at once.
    const height = Math.max(1, box.clientHeight);
    const some: HTMLElement[] = [];
    for (const [blocks, next] of [
      [below, () => below.shift()],
      [above, () => above.pop()],
    ] as const)
      for (let px = 0; px < height && blocks.length > 0;) {
        const block = next()!;
        px += block.getBoundingClientRect().height;
        some.push(block);
      }
    takeAtRest(some);
    return above.length + below.length > 0;
  };
  const revealAll = () => takeAtRest([...above.splice(0), ...below.splice(0)]);

  const settle = () => {
    skipping = false;
    let more = false;
    hold(() => {
      more = revealSome();
    });
    // A few blocks for each frame, so none of them is late for what the person does next.
    settling = more ? setTimeout(settle, 16) : undefined;
  };
  const rest = () => {
    clearTimeout(settling);
    settling = setTimeout(settle, performance.now() - letGoAt < REST_MS ? LET_GO_MS : REST_MS);
  };
  /** All of it at once, and until the width has rested. */
  const layOutAll = (event: Event) => {
    // A caret that moves selects nothing.
    if (event.type === "selectionchange" && document.getSelection()?.isCollapsed) return;
    // A press on an edge goes nowhere in the text: it only drags on.
    if (event.type === "pointerdown" && (event.target as Element).closest?.(EDGE)) {
      pressed = true;
      return;
    }
    if (settling !== undefined) hold(revealAll);
  };
  /** The hand may go on to scroll at once, and further than the half view that is laid out. */
  const letGo = () => {
    if (!pressed) return;
    pressed = false;
    letGoAt = performance.now();
    if (settling !== undefined) rest();
  };
  for (const type of NEEDS_ALL) window.addEventListener(type, layOutAll, true);
  for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, letGo, true);

  return {
    sized(place = () => {}) {
      unpad();
      // A width that changes once is laid out once; this is for the second in a row on.
      if (settling !== undefined && !skipping) {
        place();
        skip();
        skipping = true;
      }
      do place();
      while (reveal());
      rest();
    },
    scrolled() {
      // What comes back has another height, and more of it may be in view then.
      if (settling !== undefined)
        hold(() => {
          while (reveal());
        });
    },
    release() {
      clearTimeout(settling);
      settling = undefined;
      take([...above.splice(0), ...below.splice(0)]);
      unpad();
      for (const type of NEEDS_ALL) window.removeEventListener(type, layOutAll, true);
      for (const type of ["pointerup", "pointercancel"])
        window.removeEventListener(type, letGo, true);
    },
  };
}

const isBeyond = (block: HTMLElement, far: (rect: DOMRect) => boolean) =>
  block.isConnected && far(block.getBoundingClientRect());

const precedes = (block: Element, other: Element | undefined) =>
  other !== undefined &&
  (block.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
