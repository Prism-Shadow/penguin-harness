/**
 * What moves when a list's rows change: the rows, the "more" rows under them, and the folders and
 * headings below. Everything near the view is measured before the commit and after it, and slides
 * from its old place to its new one (FLIP) on spatial.default. It runs on the compositor: a send
 * keeps the main thread busy for a few frames, and a glide driven from there would stand still and
 * then jump. The kit's MotionList only fades the rows in and out.
 *
 * A folder glides in two parts, its row and its rows, and its own box stays: hold-place.ts measures
 * by that. The rows of a list that changed glide one by one instead.
 *
 * Under reduced motion nothing travels: in a new order each moved row fades in where it lands.
 */
import { Component, createRef, type ReactNode } from "react";
import { SidebarMenu, prefersReducedMotion, timingOf } from "@prismshadow/penguin-kit";
import { layer } from "@prismshadow/penguin-kit/themes";

import { makeWay, meets, type Pass } from "./make-way";

const PARTS =
  '[data-session-list-head], [data-session-group-head], [data-session-group] > [data-slot="collapsible-content"], [data-list-more] > li';

/** How far beyond the view something still glides (px): the reader may scroll there on its way. */
const NEAR = 300;

/** What each element is running, its glide first: the next one starts from where it is. */
const running = new WeakMap<Element, Animation[]>();

/** Where everything showed before the commit under way, once a list says that it changes. */
let before: {
  view: Element;
  tops: Map<HTMLElement, number>;
  /** The lists that change, and whether only in their order. */
  lists: Map<HTMLElement, boolean>;
} | null = null;

/** Whether the commit under way changes a list on screen. */
export const listsMove = (): boolean => before !== null;

const topOf = (el: Element) => el.getBoundingClientRect().top;
const rowsOf = (list: Element) => [...list.children] as HTMLElement[];

/** Before the commit: the rows of `list` are about to change. */
function willMove(list: HTMLElement, onlyOrder: boolean): void {
  const view = list.closest('[data-slot="sidebar-content"]');
  if (!view) return;
  if (before === null) {
    const parts = [...view.querySelectorAll<HTMLElement>(PARTS)];
    before = { view, tops: new Map(parts.map((el) => [el, topOf(el)])), lists: new Map() };
  }
  before.lists.set(list, onlyOrder);
  for (const row of rowsOf(list)) before.tops.set(row, topOf(row));
}

/** Something on its way: where it showed, and where it is now. */
interface Move {
  el: HTMLElement;
  from: number;
  to: number;
}

/** After the commit: the first list to come here moves everything for all of them. */
function moveAll(): void {
  if (before === null) return;
  const { view, tops, lists } = before;
  before = null;
  for (const el of tops.keys()) {
    running.get(el)?.forEach((animation) => animation.cancel());
    running.delete(el);
    el.style.removeProperty("z-index");
  }
  const root = document.documentElement;
  const reduce = prefersReducedMotion(root);
  const timing = timingOf(root, reduce ? "effects-fast" : "spatial-default");
  if (!timing.duration) return;

  // Every read comes before the first write.
  const { top, bottom } = view.getBoundingClientRect();
  const measure = (els: HTMLElement[]): Move[] =>
    els.flatMap((el) => {
      // One that leaves fades where it stood.
      if (!el.isConnected || el.inert) return [];
      const box = el.getBoundingClientRect();
      const from = tops.get(el) ?? box.top;
      // By the whole way, not by its ends: it may come in from above and go out below.
      const seen =
        Math.max(from, box.top) + box.height >= top - NEAR &&
        Math.min(from, box.top) <= bottom + NEAR;
      return seen ? [{ el, from, to: box.top }] : [];
    });
  const glides: { moves: Move[]; over: Set<Move>; words: () => void; fades: boolean }[] = [];
  for (const [list, onlyOrder] of lists) {
    const rows = measure(rowsOf(list));
    const passed = reduce
      ? { over: new Set<Move>(), words: () => {} }
      : passing(rows, tops, timing);
    glides.push({ moves: rows, ...passed, fades: onlyOrder });
  }
  // What a changed list stands in stays, and what stands in something that glides goes with it.
  const own = new Set<Element | null>([null, ...[...lists.keys()].map((l) => l.closest(PARTS))]);
  const parts = [...tops.keys()].filter(
    (el) =>
      !own.has(el) && !lists.has(el.parentElement!) && own.has(el.parentElement!.closest(PARTS)),
  );
  glides.push({ moves: measure(parts), over: new Set(), words: () => {}, fades: false });

  for (const { moves, over, words, fades } of glides) {
    for (const move of moves) {
      const { el, from, to } = move;
      if (Math.abs(from - to) < 0.5 || (reduce && !fades)) continue;
      const glide = el.animate(
        reduce ? { opacity: [0, 1] } : { transform: [`translateY(${from - to}px)`, "none"] },
        timing,
      );
      running.set(el, [glide]);
      if (over.has(move)) raise(el, glide);
    }
    words();
  }
}

/**
 * Which rows are drawn over others on their way, and what takes away the words of those they pass
 * (make-way.ts). Of two rows that change places the one that goes farther is on top, of two that go
 * as far the one that rises. Where two raised rows meet, the later one is on top.
 */
function passing(
  rows: Move[],
  shown: ReadonlyMap<Element, number>,
  timing: KeyframeAnimationOptions,
) {
  const height = rows[0]?.el.offsetHeight ?? 0;
  const pass = (a: Move, b: Move): Pass => ({ from: a.from - b.from, to: a.to - b.to });
  /** They change places, and not only from a place that one leaves for a row that comes in there. */
  const cross = ({ from, to }: Pass) => from * to < 0 && Math.abs(from) > 2;
  const farther = (a: Move, b: Move) => {
    const by = Math.abs(a.from - a.to) - Math.abs(b.from - b.to);
    return Math.abs(by) < 0.5 ? a.to < a.from : by > 0;
  };
  const over = new Set(
    rows.filter((a) =>
      rows.some((b) => {
        if (a === b || !farther(a, b)) return false;
        const way = pass(a, b);
        // In mid-glide two rows can lie on each other already, and only part from here.
        return cross(way) || (shown.has(a.el) && shown.has(b.el) && meets(way, height));
      }),
    ),
  );
  const starts = rows.flatMap((row, at) => {
    const passes = rows
      .filter((other, i) => over.has(other) && (!over.has(row) || i > at))
      .map((other) => pass(row, other))
      .filter((way) => meets(way, height));
    return passes.length > 0 ? [[row.el, makeWay(row.el, passes, height, timing)] as const] : [];
  });
  const words = () => {
    for (const [el, start] of starts) running.set(el, [...(running.get(el) ?? []), ...start()]);
  };
  return { over, words };
}

/** Draws a row over the others until `glide` ends, and under the sidebar's stuck heads. */
function raise(el: HTMLElement, glide: Animation): void {
  el.style.zIndex = layer("raised");
  const lower = () => {
    if (running.get(el)?.includes(glide)) el.style.removeProperty("z-index");
  };
  glide.finished.then(lower, lower);
}

/**
 * A session list whose changes glide. Nothing does for a change of a `still` list (out of view), nor
 * for one that is not to `push` what stands under it (many rows at once), nor as a list fills.
 */
export class GlidingRows extends Component<{
  order: readonly string[];
  still: boolean;
  push: boolean;
  children: ReactNode;
}> {
  private list = createRef<HTMLUListElement>();

  override getSnapshotBeforeUpdate({ order: was }: { order: readonly string[] }): null {
    const { order, still, push } = this.props;
    if (still || was.join("\n") === order.join("\n")) return null;
    const onlyOrder = [...was].sort().join("\n") === [...order].sort().join("\n");
    if (onlyOrder || (push && was.length > 0 && order.length > 0))
      willMove(this.list.current!, onlyOrder);
    return null;
  }

  override componentDidUpdate(): void {
    moveAll();
  }

  override render() {
    return (
      <SidebarMenu ref={this.list} compact className="relative isolate">
        {this.props.children}
      </SidebarMenu>
    );
  }
}
