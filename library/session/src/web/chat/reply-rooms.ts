/**
 * The arithmetic of a reply drawn in part (reply-parts.tsx): what room each block has, and how the
 * room of a gap is divided when some of its blocks are drawn.
 */

/** Blocks `from` up to, not including, `to`, with a spacer `px` tall in their place. */
export interface Gap {
  from: number;
  to: number;
  px: number;
}

/** What stands in a gap's place. */
export const SPACER = "[data-reply-spacer]";

/**
 * About how tall a block is (px), by what it is written as and `width` characters to a line. Only
 * their proportions count once some rooms are known: the others are measured by those.
 */
export function guessRoom(text: string, width = 95): number {
  const lines = text.trimEnd().split("\n");
  if (/^\s*(```|~~~)/.test(text)) return 84 + 22 * Math.max(1, lines.length - 2);
  if (/^#{1,6} /.test(text)) return 61;
  const written = text
    .replace(/\]\([^()\s]*\)|[*`]/g, "")
    .split("\n")
    .filter((line) => line.trim() !== "");
  const rows = (line: string) => Math.max(1, Math.ceil(line.length / width));
  const each = (of: string[], px: number) =>
    of.reduce((all, line) => all + px + 26 * (rows(line) - 1), 18);
  // The line under a table's head is not a row.
  if (/^\s*\|/.test(text)) return each(written.slice(1), 39);
  if (/^\s*([-*+]|\d+[.)]) /.test(text)) return each(written, 36);
  return 17 + 26 * rows(written.join(" "));
}

export type Rooms = readonly (number | undefined)[];

/**
 * Where each drawn block starts, down from the reply's top; `roots` says how many elements each has.
 * Null when the elements can't be told apart. A block without a box has no place: the newest one
 * can join while its page is left and already hidden, and would be said to stand at the top of the
 * window, whatever the reader has scrolled to.
 */
export function topsOf(
  reply: Element,
  roots: readonly number[],
  gaps: readonly Gap[],
): (number | undefined)[] | null {
  const tops: (number | undefined)[] = Array.from({ length: roots.length });
  const { top } = reply.getBoundingClientRect();
  let at = 0;
  for (let i = 0; i < roots.length;) {
    const gap = gaps.find((g) => g.from === i);
    const el = reply.children[at];
    if (el === undefined || el.matches(SPACER) !== (gap !== undefined)) return null;
    const box = el.getBoundingClientRect();
    if (box.height > 0) tops[i] = box.top - top;
    at += gap === undefined ? roots[i]! : 1;
    i = gap === undefined ? i + 1 : gap.to;
  }
  // A caret may stand after the last one.
  return reply.children.length - at > 1 ? null : tops;
}

/**
 * The room of each block, from the top of each to the next one's. A top that is out of order or
 * outside the reply (`height` px tall) belongs to something without a place of its own: neither
 * room beside it is taken, and `refused` counts them.
 */
export function roomsFrom(
  tops: Rooms,
  height: number,
): { rooms: (number | undefined)[]; refused: number } {
  let refused = 0;
  const placed = tops.map((top) => {
    if (top === undefined) return undefined;
    if (Number.isFinite(top) && top >= -1 && top <= height + 1) return top;
    refused += 1;
    return undefined;
  });
  const rooms: (number | undefined)[] = [];
  for (let i = 0; i + 1 < placed.length; i += 1) {
    const [top, next] = [placed[i], placed[i + 1]];
    if (top === undefined || next === undefined) rooms.push(undefined);
    else if (next >= top) rooms.push(next - top);
    else {
      refused += 1;
      rooms.push(undefined);
    }
  }
  return { rooms, refused };
}

/**
 * The rooms of the blocks in a gap, which has its true height: what the known ones leave of it is
 * the others', by how tall each is guessed to be. Together they are as tall as the gap.
 */
export function roomsInGap(gap: Gap, known: Rooms, guess: (block: number) => number): number[] {
  const blocks = Array.from({ length: gap.to - gap.from }, (_, i) => gap.from + i);
  const sum = (px: number[]) => px.reduce((all, one) => all + one, 0);
  const isKnown = (i: number) => known[i] !== undefined;
  const open = blocks.filter((i) => !isKnown(i));
  const left = gap.px - sum(blocks.filter(isKnown).map((i) => known[i]!));
  const guessed = sum(open.map(guess));
  if (guessed > 0 && left > 0) return blocks.map((i) => known[i] ?? (left * guess(i)) / guessed);
  // Nothing to give them, or none to give it to: each has its share of the whole.
  const all = blocks.map((i) => known[i] ?? guess(i));
  const scale = sum(all) > 0 ? gap.px / sum(all) : 0;
  return all.map((px) => px * scale);
}

/**
 * The gap once blocks `from` to `to` in it are drawn: what is left over and under them. Its room is
 * divided as the blocks' rooms are among one another, so no part is ever taller than the whole.
 */
export function splitGap(
  gap: Gap,
  from: number,
  to: number,
  roomOf: (block: number) => number,
): { over: Gap | null; under: Gap | null } {
  const sum = (a: number, b: number) => {
    let px = 0;
    for (let i = a; i < b; i += 1) px += Math.max(0, roomOf(i));
    return px;
  };
  const [above, drawn, below] = [sum(gap.from, from), sum(from, to), sum(to, gap.to)];
  const whole = above + drawn + below;
  const share = (px: number) => (whole > 0 ? (gap.px * px) / whole : 0);
  return {
    over: from > gap.from ? { from: gap.from, to: from, px: share(above) } : null,
    under: to < gap.to ? { from: to, to: gap.to, px: share(below) } : null,
  };
}
