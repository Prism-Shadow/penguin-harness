/**
 * The palette's list: a listbox the field drives, and the one place that says which row is lit.
 *
 * Its rows change under a key pressed many times a second, so it is built to do little:
 *
 * - only the entries on screen are drawn, placed by the view's known heights (palette-view.ts);
 * - an entry keeps its element as the results change, so typing and a tab switch write new words
 *   into the rows that stand there;
 * - a new view arrives a few rows a frame, from the top, the old rows standing until their turn.
 *   The frame that worked out the view writes none of them;
 * - the highlight is `aria-selected`, moved from one row to another. No render follows it, and
 *   nothing is measured, so an arrow key costs the two rows it touches. It is that attribute alone
 *   because the kit has rules for what stands inside a `data-selected` element: changing that one
 *   restyles all of the row, an Agent's drawing included.
 */
import {
  memo,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import { flushSync } from "react-dom";
import { afterPaint } from "../../lib/palette/frames";
import { clipToMatch, litParts, type MatchRange } from "../../lib/palette/palette-match";
import {
  HEADING_REM,
  ROW_REM,
  heightOf,
  moveFrom,
  scrollFor,
  windowOf,
  type PaletteEntry,
  type PaletteMove,
  type PaletteView,
} from "../../lib/palette/palette-view";
import type { PaletteItem } from "../../lib/palette/palette-types";

/** What one frame writes, in rows whose mark stays; a row with a new drawing is two of them. */
const PER_FRAME = 4;
/** The list's height before it is measured, in rem: what its box is given on a tall window. */
const FULL_ROOM_REM = 26;

export interface PaletteListHandle {
  move: (move: PaletteMove) => void;
  /** The lit row. */
  lit: () => PaletteItem | null;
}

/** An entry as it stands on screen. */
interface Placed {
  entry: PaletteEntry;
  top: number;
  text: string;
  /** Where a row stands among its view's rows, from 1, and how many those are. */
  place: number;
  of: number;
}

interface Drawn {
  view: PaletteView;
  place: string;
  from: number;
  to: number;
  /** The entry the first element was made for: a jump writes over the elements that stand. */
  base: number;
  /** Entries before this one are the view's; the rest are still the last view's. -1: not begun. */
  fresh: number;
  /** What the last view left on screen, until its places are written over. */
  before: ReadonlyMap<number, Placed> | null;
}

/** What stands at each place: the view's entry, or the last view's while its turn has not come. */
function placedAt({ view, from, to, fresh, before }: Drawn): Map<number, Placed> {
  const out = new Map<number, Placed>();
  let floor = 0;
  for (let i = from; i < to; i++) {
    const entry = view.entries[i]!;
    if (i < fresh || before === null) {
      if (i >= fresh) break;
      const { rows, text, tops } = view;
      out.set(i, { entry, top: tops[i]!, text, place: rows.indexOf(i) + 1, of: rows.length });
      floor = view.tops[i]! + heightOf(entry);
      continue;
    }
    const old = before.get(i);
    // A row the new ones already reach over is not left under them.
    if (old !== undefined && old.top >= floor) out.set(i, old);
  }
  return out;
}

/** The same entries `by` places on and `up` higher: what was on screen, for a list at its top. */
function shifted(placed: ReadonlyMap<number, Placed>, by: number, up: number) {
  if (by === 0 && up === 0) return placed;
  return new Map([...placed].map(([i, p]) => [i + by, { ...p, top: p.top - up }]));
}

/** What entry `i` costs to write over what stands at its place; one that says the same is free. */
function costOf(view: PaletteView, i: number, old: Placed | undefined): number {
  const entry = view.entries[i]!;
  if (entry.kind !== "row" || old?.entry.kind !== "row") return entry.kind === "row" ? 2 : 1;
  const same = old.entry.item.id === entry.item.id;
  if (same && old.text === view.text && old.top === view.tops[i]) return 0;
  return same || old.entry.item.icon === entry.item.icon ? 1 : 2;
}

/** How far one more frame gets with the view. */
function further({ view, from, to, fresh, before }: Drawn): number {
  // The list's first frame is left to the panel's foot, which comes in then.
  if (fresh === -1) return from;
  let i = Math.max(fresh, from);
  for (let left = PER_FRAME; i < to; i++) {
    left -= costOf(view, i, before?.get(i));
    if (left < 0) break;
  }
  return i;
}

export function PaletteRows({
  ref,
  id,
  label,
  view,
  place,
  waits,
  wide,
  describe,
  onLit,
  onRun,
  empty,
  className,
}: {
  ref: Ref<PaletteListHandle>;
  /** The listbox's id, which the field controls. */
  id: string;
  label: string;
  view: PaletteView;
  /** Where the search looks. A row of another place is gone at once; it never waits its turn. */
  place: string;
  /** More of the view comes in the next frame: rows drawn now would only move. */
  waits: boolean;
  /** Whether a row has room for a long detail. */
  wide: boolean;
  /** The element that names a row's section, for a screen reader. */
  describe: (section: string) => string;
  /** The highlight moved: its row's element id and item, or null with nothing lit. */
  onLit: (lit: { id: string; item: PaletteItem } | null) => void;
  /** A row was pressed. */
  onRun: (item: PaletteItem, event: ReactMouseEvent) => void;
  empty: ReactNode;
  className: string;
}) {
  const box = useRef<HTMLDivElement | null>(null);
  /** The box in rem: its scroll position and its height, and how many pixels a rem is. */
  const room = useRef({ rem: 16, top: 0, height: FULL_ROOM_REM });
  /** The lit entry, and the element that shows it. */
  const at = useRef(-1);
  const shown = useRef<{ element: Element; item: PaletteItem } | null>(null);
  /** The reader moved the highlight since the view last started over. */
  const moved = useRef(false);

  const [drawn, setDrawn] = useState<Drawn>(() => ({
    view,
    place,
    ...windowOf(view, 0, FULL_ROOM_REM),
    base: 0,
    fresh: -1,
    before: null,
  }));
  let now = drawn;
  if (drawn.view !== view) {
    // Another tab or text starts at the top, with what was on screen there until its turn; an
    // answer that arrives later leaves the reader where they are.
    const top = drawn.view.key === view.key ? room.current.top : 0;
    const span = windowOf(view, top, room.current.height);
    const by = drawn.view.key === view.key ? 0 : span.from - drawn.from;
    const before =
      drawn.place === place ? shifted(placedAt(drawn), by, room.current.top - top) : null;
    const fresh = drawn.fresh === -1 ? -1 : span.from;
    now = { view, place, ...span, base: drawn.base + by, fresh, before };
    setDrawn(now);
  }
  const placed = placedAt(now);
  const placedRef = useRef(placed);

  /** Puts the highlight's marks on the row that is lit, when it is drawn. */
  const light = useCallback(() => {
    const element = box.current?.querySelector(`[data-at="${at.current}"][role=option]`) ?? null;
    const entry = placedRef.current.get(at.current)?.entry;
    const item = entry?.kind === "row" ? entry.item : null;
    const last = shown.current;
    if (last !== null && last.element !== element)
      last.element.setAttribute("aria-selected", "false");
    if (element === null || item === null) {
      if (last !== null) onLit(null);
      shown.current = null;
      return;
    }
    if (last?.element !== element) element.setAttribute("aria-selected", "true");
    if (last?.element !== element || last.item !== item) onLit({ id: element.id, item });
    shown.current = { element, item };
  }, [onLit]);

  // Until the reader moves the highlight it stays on the first row, however the rows arrive; once
  // moved, it follows its row through the answers that arrive later.
  const settled = useRef<PaletteView | null>(null);
  useLayoutEffect(() => {
    placedRef.current = placed;
    const last = settled.current;
    if (last !== view) {
      settled.current = view;
      if (last?.key !== view.key) {
        moved.current = false;
        if (room.current.top !== 0 && box.current !== null) box.current.scrollTop = 0;
        room.current.top = 0;
      }
      const lit = shown.current?.item.id;
      const same = view.entries.findIndex((e) => e.kind === "row" && e.item.id === lit);
      // A row that is gone (a search forgotten) leaves the highlight to the one after it.
      const next = view.rows.find((i) => i >= at.current) ?? view.rows.at(-1);
      at.current = (!moved.current ? view.rows[0] : same !== -1 ? same : next) ?? -1;
    }
    light();
  });

  // The rest of the view, a few entries a frame.
  const unfinished = !waits && now.fresh < now.to;
  useLayoutEffect(() => {
    if (!unfinished) return;
    return afterPaint(() =>
      flushSync(() =>
        setDrawn((d) => {
          const fresh = further(d);
          return { ...d, fresh, before: fresh >= d.to ? null : d.before };
        }),
      ),
    );
  }, [now, unfinished]);

  // The box's size, once it is on screen and whenever it changes (a turned phone, a text size).
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const observer = new ResizeObserver((entries) => {
      const height = entries[0]?.contentRect.height ?? 0;
      if (height === 0) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      room.current = { ...room.current, rem, height: height / rem };
      setDrawn((d) => {
        const { from, to } = windowOf(d.view, room.current.top, room.current.height);
        return from === d.from && to === d.to ? d : { ...d, from, to };
      });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /**
   * Draws the entries that stand between the edges with the list scrolled to `top`, whole: what is
   * scrolled to never waits its turn. After a jump they stand in the elements of those that left.
   */
  const show = (top: number) => {
    room.current.top = top;
    setDrawn((d) => {
      const { from, to } = windowOf(d.view, top, room.current.height);
      if (from === d.from && to === d.to) return d;
      const apart = from >= d.to || to <= d.from;
      const base = apart ? d.base + from - d.from : d.base;
      return { ...d, from, to, base, fresh: to, before: null };
    });
  };

  useImperativeHandle(ref, () => ({
    move: (move) => {
      const page = Math.max(1, Math.floor(room.current.height / ROW_REM) - 1);
      const next = moveFrom(view, at.current, move, page);
      if (next === -1) return;
      moved.current = true;
      at.current = next;
      const top = scrollFor(view, next, room.current.top, room.current.height);
      const scrolls = top !== room.current.top;
      if (scrolls) flushSync(() => show(top));
      light();
      if (scrolls && box.current !== null) box.current.scrollTop = top * room.current.rem;
    },
    // Of the view, drawn or still waiting for its frame: a key means what is typed.
    lit: () => {
      const entry = view.entries[at.current];
      return entry?.kind === "row" ? entry.item : null;
    },
  }));

  /** The row under the pointer, when it is one. */
  const rowAt = (target: EventTarget): number => {
    const row = (target as Element).closest?.("[role=option]");
    return row ? Number(row.getAttribute("data-at")) : -1;
  };
  /** Where the pointer last was: rows sliding under a still one do not take the highlight. */
  const pointer = useRef({ x: -1, y: -1 });
  const onPointerMove = (event: ReactPointerEvent) => {
    const { clientX: x, clientY: y } = event;
    if (x === pointer.current.x && y === pointer.current.y) return;
    pointer.current = { x, y };
    const row = rowAt(event.target);
    if (row === -1 || row === at.current) return;
    moved.current = true;
    at.current = row;
    light();
  };
  const onClick = (event: ReactMouseEvent) => {
    const entry = placedRef.current.get(rowAt(event.target))?.entry;
    if (entry?.kind === "row") onRun(entry.item, event);
  };

  const listed = view.rows.length > 0;
  return (
    <div
      ref={box}
      id={id}
      // An empty listbox is an invalid one: with nothing to choose it is a plain box of text.
      {...(listed ? { role: "listbox", "aria-label": label } : {})}
      data-palette-list=""
      className={className}
      onPointerMove={onPointerMove}
      onClick={onClick}
      onScroll={(event) => show(event.currentTarget.scrollTop / room.current.rem)}
    >
      {listed ? (
        <div className="relative" style={{ height: `${view.height}rem` }}>
          {[...placed].map(([i, { entry, top, text, place: at, of }]) =>
            entry.kind === "row" ? (
              <PaletteRow
                key={i - now.base}
                at={i}
                id={`${id}-${encodeURIComponent(entry.item.id)}`}
                item={entry.item}
                text={text}
                top={top}
                wide={wide}
                place={at}
                of={of}
                section={describe(entry.section)}
              />
            ) : (
              <PaletteLine key={i - now.base} entry={entry} top={top} />
            ),
          )}
          {/* Always the last child: the entries before it come and go without any of them becoming
              or ceasing to be the last, which would restyle it whole. */}
          <span hidden />
        </div>
      ) : (
        empty
      )}
    </div>
  );
}

/** A heading over its rows, or a sentence under them. */
const PaletteLine = memo(function PaletteLine({
  entry,
  top,
}: {
  entry: Exclude<PaletteEntry, { kind: "row" }>;
  top: number;
}) {
  if (entry.kind === "note")
    return (
      <p
        role="presentation"
        className="absolute inset-x-5 flex items-center truncate text-xs text-muted-foreground"
        style={{ top: `${top}rem`, height: `${ROW_REM}rem` }}
      >
        {entry.text}
      </p>
    );
  return (
    <div
      role="presentation"
      data-palette-heading=""
      className="absolute inset-x-5 flex items-end gap-3 pb-1.5 text-xs font-medium text-muted-foreground"
      style={{ top: `${top}rem`, height: `${HEADING_REM}rem` }}
    >
      <span className="min-w-0 truncate">{entry.label}</span>
      {/* For the pointer: a listbox holds options alone, and the keys have the filter tabs and each
          recent search's own second action. Here without an action too, so the name before it never
          becomes the last child, which would restyle it. */}
      <button
        type="button"
        aria-hidden
        tabIndex={-1}
        hidden={entry.action === undefined}
        title={entry.action?.name}
        className="ms-auto shrink-0 font-normal whitespace-nowrap hover:text-foreground"
        onClick={entry.action?.run}
      >
        {entry.action?.label}
      </button>
    </div>
  );
});

/** Latin characters of a detail sure to be on screen, on a wide panel and on a phone's. */
const DETAIL_ROOM = { wide: 48, narrow: 18 };

/** One result: its mark, its title and where it is, each with its match lit, and its chord. */
const PaletteRow = memo(function PaletteRow({
  id,
  at,
  item,
  text,
  top,
  wide,
  place,
  of,
  section,
}: {
  id: string;
  at: number;
  item: PaletteItem;
  text: string;
  top: number;
  wide: boolean;
  place: number;
  of: number;
  section: string;
}) {
  const lit = litParts(item, text);
  const inDetail = lit.detail.length > 0;
  const detail = clipToMatch(
    item.detail ?? "",
    lit.detail,
    wide ? DETAIL_ROOM.wide : DETAIL_ROOM.narrow,
  );
  return (
    <div
      id={id}
      role="option"
      aria-selected="false"
      aria-describedby={item.detail === undefined ? section : `${section} ${id}-detail`}
      // Only the rows on screen are in the page: these say where each stands among them all.
      aria-posinset={place}
      aria-setsize={of}
      data-at={at}
      data-value={item.id}
      className="absolute inset-x-2 flex cursor-default items-center gap-3 rounded-lg px-2.5 text-sm select-none contain-strict aria-selected:bg-highlight"
      style={{ top: `${top}rem`, height: `${ROW_REM}rem` }}
    >
      <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">
        {item.icon}
      </span>
      {/* One line of a wrapping box: a detail with no room beside the name for a few letters falls
          to the next line, out of sight, rather than leave a scrap. */}
      <span className="flex h-5 min-w-0 flex-1 flex-wrap content-start items-center gap-x-3 gap-y-2 overflow-hidden">
        {/* The detail that found the row keeps its room beside a long name. */}
        <span
          className={inDetail ? "max-w-9/20 truncate leading-5" : "max-w-full truncate leading-5"}
        >
          <Lit text={item.title} ranges={lit.title} />
        </span>
        {/* Both stand there empty too: a row keeps its shape as it goes from one item to another. */}
        <span
          id={`${id}-detail`}
          className="min-w-0 grow basis-10 truncate text-xs text-muted-foreground"
        >
          <Lit text={detail.text} ranges={detail.ranges} />
        </span>
      </span>
      <kbd className="shrink-0 font-sans text-xs text-muted-foreground empty:hidden">
        {item.shortcut}
      </kbd>
    </div>
  );
});

/** Words with the matched spans set apart: weight, the full ink and a wash. */
function Lit({ text, ranges }: { text: string; ranges: readonly MatchRange[] }) {
  if (ranges.length === 0) return text;
  const parts: ReactNode[] = [];
  let at = 0;
  ranges.forEach(([start, end], i) => {
    if (start > at) parts.push(text.slice(at, start));
    parts.push(
      <mark key={i} className="rounded-xs bg-ring/15 font-medium text-foreground">
        {text.slice(start, end)}
      </mark>,
    );
    at = end;
  });
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}
