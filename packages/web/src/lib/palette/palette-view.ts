/**
 * The palette's list as data: headings and rows one after another, each of a known height, so the
 * panel can place them, draw only those on screen and scroll to one without measuring anything.
 * Heights are in rem: they follow the reader's text size.
 */
import type { PaletteItem } from "./palette-types";

/** What the list draws, in order. Only rows can be lit. */
export type PaletteEntry =
  | {
      kind: "heading";
      id: string;
      label: string;
      /** What a press at the heading's end does (every find of its source, forgetting searches). */
      action?: { label: string; run: () => void };
    }
  | { kind: "row"; item: PaletteItem; section: string }
  /** A sentence under the rows. */
  | { kind: "note"; text: string };

export interface PaletteView {
  /** The tab, the text and the place it answers: a view of another starts over at the top. */
  key: string;
  text: string;
  entries: readonly PaletteEntry[];
  /** Each entry's top edge. */
  tops: readonly number[];
  height: number;
  /** A row's height. */
  row: number;
  /** The entries that are rows. */
  rows: readonly number[];
  /** The row the highlight starts on; -1 in an empty list. */
  start: number;
}

export const ROW_REM = 2.25;
export const HEADING_REM = 2;
export const LIST_PAD_REM = 0.25;
/** Rows drawn beyond each edge of the list, so a scroll lands on drawn ones. */
const BEYOND = 2;

/** The rows of height `row` that a list `height` high shows under a heading. */
export const rowsIn = (height: number, row: number): number =>
  Math.floor((height - 2 * LIST_PAD_REM - HEADING_REM) / row);

/** What a finger needs, in CSS pixels. */
const FINGER_PX = 44;

/** A row's height with `rem` pixels to a rem: under a finger 44 pixels, whatever the text size. */
export const rowHeight = (finger: boolean, rem: number): number =>
  finger ? Math.max(ROW_REM, FINGER_PX / rem) : ROW_REM;

export const heightOf = (view: PaletteView, entry: PaletteEntry): number =>
  entry.kind === "heading" ? HEADING_REM : view.row;

/** `startId` names the item the highlight starts on: the first row's, when it is not listed. */
export function layOut(
  key: string,
  text: string,
  entries: readonly PaletteEntry[],
  startId?: string,
  row = ROW_REM,
): PaletteView {
  const tops: number[] = [];
  const rows: number[] = [];
  let at = LIST_PAD_REM;
  entries.forEach((entry, i) => {
    tops.push(at);
    at += entry.kind === "heading" ? HEADING_REM : row;
    if (entry.kind === "row") rows.push(i);
  });
  const named = entries.findIndex((e) => e.kind === "row" && e.item.id === startId);
  return {
    key,
    text,
    entries,
    tops,
    height: entries.length === 0 ? 0 : at + LIST_PAD_REM,
    row,
    rows,
    start: named === -1 ? (rows[0] ?? -1) : named,
  };
}

/** The entries to draw, [from, to), with the list scrolled to `top` and `room` high. */
export function windowOf(
  view: PaletteView,
  top: number,
  room: number,
): { from: number; to: number } {
  const { entries, tops } = view;
  let from = 0;
  while (from < entries.length && tops[from]! + heightOf(view, entries[from]!) <= top) from++;
  let to = from;
  while (to < entries.length && tops[to]! < top + room) to++;
  return { from: Math.max(0, from - BEYOND), to: Math.min(entries.length, to + BEYOND) };
}

export type PaletteMove =
  | "next"
  | "previous"
  | "first"
  | "last"
  | "pageDown"
  | "pageUp"
  | "nextSection"
  | "previousSection";

/** The row a move takes the highlight to from entry `at` (-1: nothing lit); -1 with no rows. */
export function moveFrom(view: PaletteView, at: number, move: PaletteMove, page: number): number {
  const { rows, entries } = view;
  const last = rows.length - 1;
  if (last < 0) return -1;
  const here = rows.indexOf(at);
  if (here === -1) return move === "last" || move === "previous" ? rows[last]! : rows[0]!;
  /** The rows a section starts with. */
  const starts = () => rows.filter((i) => i === rows[0] || entries[i - 1]?.kind === "heading");
  switch (move) {
    case "next":
      return rows[here === last ? 0 : here + 1]!;
    case "previous":
      return rows[here === 0 ? last : here - 1]!;
    case "first":
      return rows[0]!;
    case "last":
      return rows[last]!;
    case "pageDown":
      return rows[Math.min(last, here + page)]!;
    case "pageUp":
      return rows[Math.max(0, here - page)]!;
    case "nextSection":
      return starts().find((i) => i > at) ?? rows[last]!;
    case "previousSection": {
      const section = starts().findLast((i) => i <= at)!;
      return starts().findLast((i) => i < section) ?? rows[0]!;
    }
  }
}

/**
 * The scroll position that shows entry `at` whole, moving as little as possible from `top`; a
 * section's first row brings its heading, and the list's first row the very top.
 */
export function scrollFor(view: PaletteView, at: number, top: number, room: number): number {
  const { entries, tops, rows } = view;
  if (at === rows[0]) return 0;
  const headed = entries[at - 1]?.kind === "heading" ? at - 1 : at;
  const start = tops[headed]! - LIST_PAD_REM;
  const end = tops[at]! + heightOf(view, entries[at]!) + LIST_PAD_REM;
  if (start < top) return start;
  return end > top + room ? end - room : top;
}
