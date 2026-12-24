/**
 * The line a reader is on, over a change of the page's width. The browser keeps the paragraph at a
 * scroller's top where it is; in a long one the words being read would still move by as many lines
 * as wrap away above them. So the first line in sight is remembered by its first word, and put back
 * where it was.
 */

interface Line {
  node: Text;
  at: number;
  /** Where the line stood, from the scroller's top. */
  y: number;
}

/** What a scroller was last left on, and where: told again when nobody has scrolled since. Else a
 * line that ends elsewhere at each width would be another one every time, and the text would walk. */
const left = new WeakMap<HTMLElement, { line: Line; scrollTop: number }>();

/** How far down a scroller a line is looked for, and in what steps, in px. */
const LOOK = 240;
const STEP = 12;

function topOf({ node, at }: Line, scroller: HTMLElement): number {
  const range = document.createRange();
  range.setStart(node, at);
  range.setEnd(node, at + 1);
  return range.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

function firstLine(scroller: HTMLElement): Line | null {
  const box = scroller.getBoundingClientRect();
  const x = box.left + box.width / 2;
  for (let y = STEP; y < Math.min(LOOK, box.height); y += STEP) {
    const caret = document.caretPositionFromPoint?.(x, box.top + y);
    const node = caret?.offsetNode;
    if (!(node instanceof Text) || node.length === 0 || !scroller.contains(node)) continue;
    const line = { node, at: Math.min(caret!.offset, node.length - 1), y: 0 };
    line.y = topOf(line, scroller);
    // A point beside the text finds the nearest word, which may be on a line out of sight.
    if (line.y >= 0 && Math.abs(line.y - y) < 3 * STEP) return line;
  }
  return null;
}

/** The line each of `scrollers` is on. The answer puts them back, once the page has its new width. */
export function holdLines(scrollers: readonly HTMLElement[]): () => void {
  const lines = scrollers.map((scroller) => {
    const was = left.get(scroller);
    if (was?.line.node.isConnected && Math.abs(was.scrollTop - scroller.scrollTop) < 1)
      return was.line;
    return firstLine(scroller);
  });
  return () => {
    scrollers.forEach((scroller, i) => {
      const line = lines[i];
      if (line == null || !line.node.isConnected || line.at >= line.node.length) return;
      const off = topOf(line, scroller) - line.y;
      if (Math.abs(off) >= 1) scroller.scrollTop += off;
      left.set(scroller, { line, scrollTop: scroller.scrollTop });
    });
  };
}
