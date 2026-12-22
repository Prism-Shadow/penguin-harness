/**
 * The palette's list: a listbox the field drives, and the one place that says which row is lit.
 *
 * Its rows change under a key pressed many times a second, so it is built to do little:
 *
 * - only the entries on screen are drawn, placed by the view's known heights (palette-view.ts);
 * - an entry keeps its element as the results change, so typing and a tab switch write new words
 *   into the rows that stand there;
 * - a new view arrives a few rows a frame, from the top, the old rows standing until their turn;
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
import { onNextFrame } from "../../lib/palette/frames";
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

/** Entries written in one frame. */
const PER_FRAME = 5;
/** The list's height before it is measured, in rem: what its box is given on a tall window. */
const FULL_ROOM_REM = 26;

export interface PaletteListHandle {
  move: (move: PaletteMove) => void;
  /** The lit row, as it is drawn. */
  lit: () => PaletteItem | null;
}

/** An entry as it stands on screen. */
interface Placed {
  entry: PaletteEntry;
  top: number;
  text: string;
}

interface Drawn {
  view: PaletteView;
  from: number;
  to: number;
  /** Entries before this one are the view's; the rest are still the last view's. */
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
      out.set(i, { entry, top: view.tops[i]!, text: view.text });
      floor = view.tops[i]! + heightOf(entry);
      continue;
    }
    const old = before.get(i);
    // A row the new ones already reach over is not left under them.
    if (old !== undefined && old.top >= floor) out.set(i, old);
  }
  return out;
}

export function PaletteRows({
  ref,
  id,
  label,
  view,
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
    ...windowOf(view, 0, FULL_ROOM_REM),
    fresh: PER_FRAME,
    before: null,
  }));
  let now = drawn;
  if (drawn.view !== view) {
    // Another tab or text starts at the top; an answer that arrives later leaves the reader there.
    const top = drawn.view.key === view.key ? room.current.top : 0;
    const span = windowOf(view, top, room.current.height);
    now = { view, ...span, fresh: span.from + PER_FRAME, before: placedAt(drawn) };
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
      const same = moved.current
        ? view.entries.findIndex((e) => e.kind === "row" && e.item.id === lit)
        : -1;
      at.current = same !== -1 ? same : (view.rows[0] ?? -1);
    }
    light();
  });

  // The rest of the view, a few entries a frame.
  const unfinished = now.fresh < now.to;
  useLayoutEffect(() => {
    if (!unfinished) return;
    return onNextFrame(() =>
      flushSync(() =>
        setDrawn((d) => {
          const fresh = Math.max(d.fresh, d.from) + PER_FRAME;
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
      show(room.current.top);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  /** Draws the entries that stand between the edges with the list scrolled to `top`. */
  const show = (top: number) => {
    room.current.top = top;
    setDrawn((d) => {
      const { from, to } = windowOf(d.view, top, room.current.height);
      if (from === d.from && to === d.to) return d;
      // Entries scrolled to are drawn whole at once: what is on screen never waits its turn.
      const fresh = d.before === null ? to : Math.max(d.fresh, from + PER_FRAME);
      return { ...d, from, to, fresh };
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
    lit: () => shown.current?.item ?? null,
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
          {[...placed].map(([i, { entry, top, text }]) =>
            entry.kind === "row" ? (
              <PaletteRow
                key={i}
                at={i}
                id={`${id}-${encodeURIComponent(entry.item.id)}`}
                item={entry.item}
                text={text}
                top={top}
                wide={wide}
                place={now.view.rows.indexOf(i) + 1}
                of={now.view.rows.length}
                section={describe(entry.section)}
              />
            ) : (
              <PaletteLine key={i} entry={entry} top={top} />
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
      <span className="min-w-0 shrink truncate">
        <Lit text={item.title} ranges={lit.title} />
      </span>
      {/* Both stand there empty too: a row keeps its shape as it goes from one item to another. */}
      <span
        id={`${id}-detail`}
        // The detail that found the row keeps its room beside a long title.
        className={
          inDetail
            ? "min-w-1/2 flex-1 truncate text-xs text-muted-foreground"
            : "min-w-0 flex-1 truncate text-xs text-muted-foreground"
        }
      >
        <Lit text={detail.text} ranges={detail.ranges} />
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
