/**
 * The palette's list: a listbox the field drives, and the one place that says which row is lit.
 *
 * Its rows change under a key pressed many times a second, so it is built to do little:
 *
 * - only the entries on screen are drawn, placed by the view's known heights (palette-view.ts);
 * - a new view arrives a few rows a frame, in the elements that stand there (palette-drawn.ts);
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
import { Button } from "@prismshadow/penguin-kit";
import { afterPaint } from "../../lib/palette/frames";
import { clipToMatch, litParts, type MatchRange } from "../../lib/palette/palette-match";
import {
  ASIDE,
  firstDrawn,
  followed,
  further,
  isUnfinished,
  placedAt,
  resizedTo,
  scrolledTo,
} from "../../lib/palette/palette-drawn";
import {
  HEADING_REM,
  moveFrom,
  scrollFor,
  type PaletteEntry,
  type PaletteMove,
  type PaletteView,
} from "../../lib/palette/palette-view";
import type { PaletteItem } from "../../lib/palette/palette-types";
import { ChordKbd } from "../ui/chord-kbd";

/** The list's height before it is measured, in rem: what its box is given on a tall window. */
export const FULL_ROOM_REM = 26;

export interface PaletteListHandle {
  move: (move: PaletteMove) => void;
  /**
   * The row that is lit on the page, which is what Enter opens: never one that only the data has.
   * `answers` says whether it is of the list of what is asked now, or left from the last one.
   */
  lit: () => { item: PaletteItem; answers: boolean } | null;
  /** The row the newest list lights, on the page or still waiting for its frame. */
  next: () => PaletteItem | null;
  /**
   * The first row once it is lit on the page; undefined while it waits for its frame. Null with
   * none, and once the reader moved the highlight.
   */
  first: () => PaletteItem | null | undefined;
  /** The entries on the page of the view with this key, from its first down to the last drawn. */
  standing: (key: string) => readonly PaletteEntry[];
  /** The list's height in rem. */
  height: () => number;
}

/** The lit row as it was last written on the page. */
interface LitRow {
  item: PaletteItem;
  view: PaletteView;
  /** Its entry in that view. */
  at: number;
}

const NONE: readonly PaletteEntry[] = [];
const rowOf = (view: PaletteView, at: number): PaletteItem | null => {
  const entry = view.entries[at];
  return entry?.kind === "row" ? entry.item : null;
};

export function PaletteRows({
  ref,
  id,
  label,
  view,
  place,
  waits,
  superseded,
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
  /** Another view is due in this very frame, or the panel closes: no more of this one is written. */
  superseded: () => boolean;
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
  /** The row last lit on the page. It stays so when it is scrolled out of sight. */
  const litRow = useRef<LitRow | null>(null);
  /** The reader moved the highlight since the view last started over. */
  const moved = useRef(false);

  const [drawn, setDrawn] = useState(() => firstDrawn(view, place, FULL_ROOM_REM));
  let now = drawn;
  if (drawn.view !== view) {
    now = followed(drawn, view, place, room.current.top, room.current.height);
    setDrawn(now);
  }
  const placed = placedAt(now);
  const placedRef = useRef(placed);

  /** The view the highlight was last placed in. */
  const settled = useRef<PaletteView | null>(null);

  /** Puts the highlight's marks on the row that is lit, when it is drawn. */
  const light = useCallback(() => {
    const element = box.current?.querySelector(`[data-at="${at.current}"][role=option]`) ?? null;
    const there = placedRef.current.get(at.current);
    const item = there?.entry.kind === "row" ? there.entry.item : null;
    // The last list's row still stands where the lit one is about to be written: the marks wait
    // for that, so nothing is lit, or opened, that this list does not put there.
    const due = settled.current === null ? null : rowOf(settled.current, at.current);
    if (item !== null && due !== null && item.id !== due.id) {
      if (shown.current === null || shown.current.element.isConnected) return;
    }
    if (there !== undefined && item !== null)
      litRow.current = { item, view: there.view, at: at.current };
    else if (at.current === -1) litRow.current = null;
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

  const show = (top: number) => {
    room.current.top = top;
    setDrawn((d) => scrolledTo(d, top, room.current.height));
  };

  /** Scrolls a list too short for the rows before it to the one the highlight starts on. */
  const reveal = () => {
    if (moved.current || at.current === -1 || box.current === null) return;
    const top = scrollFor(view, at.current, room.current.top, room.current.height);
    if (top === room.current.top) return;
    show(top);
    box.current.scrollTop = top * room.current.rem;
  };
  const revealed = useRef(reveal);
  revealed.current = reveal;

  // The highlight starts where the view says; from then on it follows its row through the answers
  // that arrive later. The list is scrolled for it only as it goes to another place.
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
      const lit = litRow.current;
      const same =
        lit !== null && (moved.current || lit.view.key === view.key)
          ? view.entries.findIndex((e) => e.kind === "row" && e.item.id === lit.item.id)
          : -1;
      // A row that is gone (a search forgotten) leaves the highlight to the one after it.
      const next = view.rows.find((i) => i >= at.current) ?? view.rows.at(-1) ?? -1;
      const to = same !== -1 ? same : moved.current ? next : view.start;
      const stays = last?.key === view.key && to === at.current;
      at.current = to;
      if (!stays) reveal();
    }
    light();
  });

  // The rest of the view, a few entries a frame.
  const unfinished = !waits && isUnfinished(now);
  useLayoutEffect(() => {
    if (!unfinished) return;
    return afterPaint(() => {
      if (!superseded()) flushSync(() => setDrawn(further));
    });
  }, [now, unfinished, superseded]);

  // The box's size, once it is on screen and whenever it changes (a turned phone, a text size).
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const observer = new ResizeObserver((entries) => {
      const height = entries[0]?.contentRect.height ?? 0;
      if (height === 0) return;
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      room.current = { ...room.current, rem, height: height / rem };
      setDrawn((d) => resizedTo(d, room.current.top, room.current.height));
      revealed.current();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useImperativeHandle(ref, () => ({
    move: (move) => {
      const page = Math.max(1, Math.floor(room.current.height / view.row) - 1);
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
    lit: () => {
      const row = litRow.current;
      return row === null ? null : { item: row.item, answers: row.view.key === view.key };
    },
    next: () => rowOf(view, at.current),
    first: () => {
      const first = rowOf(view, at.current);
      if (first === null || moved.current) return null;
      const row = litRow.current;
      if (row !== null && row.view.key === view.key && row.item.id === first.id) return first;
      return waits || unfinished ? undefined : null;
    },
    height: () => room.current.height,
    standing: (key) => {
      let last = -1;
      let from = view;
      for (const [i, { view: of, top }] of placedRef.current)
        if (of.key === key && top !== ASIDE && i > last) [last, from] = [i, of];
      return last === -1 ? NONE : from.entries.slice(0, last + 1);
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
          {[...placed].map(([i, { entry, top, view: from, place: at, of }]) =>
            entry.kind === "row" ? (
              <PaletteRow
                key={i - now.base}
                at={i}
                id={`${id}-${encodeURIComponent(entry.item.id)}`}
                item={entry.item}
                text={from.text}
                top={top}
                height={from.row}
                wide={wide}
                place={at}
                of={of}
                section={describe(entry.section)}
              />
            ) : (
              <PaletteLine key={i - now.base} entry={entry} top={top} height={from.row} />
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
  height,
}: {
  entry: Exclude<PaletteEntry, { kind: "row" }>;
  top: number;
  /** A row's, which a sentence takes too. */
  height: number;
}) {
  if (entry.kind === "note")
    return (
      <p
        role="presentation"
        className="absolute inset-x-5 flex items-center truncate text-xs text-muted-foreground"
        style={{ top: `${top}rem`, height: `${height}rem` }}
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
          recent search's own second action. */}
      {entry.action !== undefined && (
        <Button
          variant="link"
          size="xs"
          aria-hidden
          tabIndex={-1}
          className="ms-auto h-full min-h-0 shrink-0 items-end p-0 text-xs font-normal text-muted-foreground no-underline hover:text-foreground hover:no-underline"
          onClick={entry.action.run}
        >
          {entry.action.label}
        </Button>
      )}
      {/* The last child with an action and without: the name before it is never restyled for
          becoming it. */}
      <span hidden />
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
  height,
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
  height: number;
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
      // ui-allow raw-control: the kit's command items move the highlight among mounted rows; these are the few on screen
      role="option"
      aria-selected="false"
      // Its name is all it says; the group's may be scrolled away.
      aria-describedby={section}
      // Only the rows on screen are in the page: these say where each stands among them all.
      aria-posinset={place}
      aria-setsize={of}
      data-at={at}
      data-value={item.id}
      className="group absolute inset-x-2 flex cursor-default items-center gap-3 rounded-lg ps-2.5 pe-3 text-sm select-none contain-strict aria-selected:bg-highlight"
      style={{ top: `${top}rem`, height: `${height}rem` }}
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
          // On the highlight the muted ink is too pale for small print in one of the themes.
          className="min-w-0 grow basis-10 truncate text-xs text-muted-foreground group-aria-selected:text-foreground/75"
        >
          <Lit text={detail.text} ranges={detail.ranges} />
        </span>
      </span>
      <span
        data-palette-state=""
        data-waits={item.state?.waits}
        className="shrink-0 text-xs text-muted-foreground empty:hidden data-waits:font-medium data-waits:text-foreground"
      >
        {wide ? item.state?.label : (item.state?.short ?? item.state?.label)}
      </span>
      {item.shortcut && <ChordKbd chord={item.shortcut} className="shrink-0" />}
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
