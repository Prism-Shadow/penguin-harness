/**
 * Leaves the far blocks of a long text out of layout while its width changes.
 *
 * Every width wraps every paragraph again, and a document is many times longer than what is in
 * view. So while an edge is dragged, a block far from the view keeps the height it had and is not
 * looked into. The blocks in view and near it are never touched: a block that is skipped keeps its
 * children's margins inside itself, and would stand elsewhere. One is laid out again before it can
 * be seen, and all of them, a few at a time, once the width rests.
 *
 * What is left out is missing from a selection's text, wherever that goes: a copy, a drag out of the
 * window, a menu for the selected text. So a block that is selected is never left out.
 *
 * Known limit: it is missing from what a screen reader is given too, for the drag and about half a
 * second after it. The block with the focus is always there.
 */

/** Under this many blocks the whole text is laid out: there is little to leave out. */
const MANY = 12;

export interface FarBlocks {
  /** Leaves out what is far from the view as it is laid out now. */
  skip(): void;
  /**
   * Takes back what has come near the view since; true where that was something, as the text then
   * has another height and more of it may be near.
   */
  reveal(): boolean;
  /** Takes back the nearest ones, about two views of text; true while there are more. */
  revealSome(): boolean;
  revealAll(): void;
  /** Takes back what the selection has come to hold since; true where that was something. */
  revealSelected(): boolean;
}

/** The far blocks of the rendered text that `find` gives, as seen in the scroll box `box`. */
export function farBlocks(box: HTMLElement, find: () => Element | null): FarBlocks {
  /** Both in reading order: the view is after the last one above and before the first one below. */
  let above: HTMLElement[] = [];
  let below: HTMLElement[] = [];
  const take = (blocks: HTMLElement[]) => {
    for (const block of blocks) {
      block.style.contentVisibility = "";
      block.style.containIntrinsicBlockSize = "";
    }
    return blocks.length > 0;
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
  return {
    skip() {
      const text = find();
      const blocks = (text?.childElementCount === 1 ? text.firstElementChild : text)?.children;
      if (blocks === undefined || blocks.length < MANY) return;
      const { top, bottom } = near();
      above = [];
      below = [];
      const heights = new Map<HTMLElement, number>();
      const back: HTMLElement[] = [];
      const held = selected();
      for (const block of blocks) {
        if (!(block instanceof HTMLElement)) continue;
        const rect = block.getBoundingClientRect();
        const side = rect.bottom < top ? above : rect.top > bottom ? below : null;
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
    },
    reveal() {
      const { top, bottom } = near();
      let first = above.length;
      while (first > 0 && above[first - 1]!.getBoundingClientRect().bottom >= top) first -= 1;
      let end = 0;
      while (end < below.length && below[end]!.getBoundingClientRect().top <= bottom) end += 1;
      return take([...above.splice(first), ...below.splice(0, end)]);
    },
    revealSome() {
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
      take(some);
      return above.length + below.length > 0;
    },
    revealAll() {
      take([...above.splice(0), ...below.splice(0)]);
    },
    revealSelected() {
      const held = selected();
      const back = [...above, ...below].filter(held);
      above = above.filter((block) => !back.includes(block));
      below = below.filter((block) => !back.includes(block));
      return take(back);
    },
  };
}
