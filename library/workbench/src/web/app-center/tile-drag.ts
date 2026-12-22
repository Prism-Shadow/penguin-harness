/**
 * Dragging tiles, on the browser's own drag and drop (as the session list's rows drag): no
 * library, nothing follows the pointer but the browser's drag image, and no tile moves until the
 * drop. What a drop would do is marked where it would land — a line on the edge of the tile the
 * dragged one would go beside, or a ring on the tile it would go into — so the grid holds still
 * while the pointer travels, and there is no motion for reduced motion to calm.
 *
 * One set of handlers, on the element around every tile, hears them all, the open folder's panel
 * included (a portal's events reach it through React), and reads what a tile is off the tile: an
 * item of the arrangement is a `draggable` list item named by `data-app` or `data-folder`, inside
 * a folder also by `data-in-folder`. A drag changes nothing the page renders. Its marks are
 * attributes written straight onto the two tiles concerned (`data-drop`, `data-lifted`, which the
 * kit's DestinationItem draws), so a drag over a grid of any size costs the browser two tiles. Let
 * go, the grids hold their cards at rest until the pointer moves.
 *
 * Where on a tile the pointer is decides the drop (`dropOnTile`): the leading quarter puts the
 * dragged item before the tile, the trailing quarter after it, and the middle half into it — onto
 * an app makes a folder of the two, onto a folder adds to it. A folder never goes into anything,
 * and neither does an app inside an open folder, so there the tile splits in two halves instead.
 * The gap beside a tile, where the line is drawn, is still that drop. The grid's empty space takes a
 * drop at the end, marked after its last tile, and everything outside the open folder's panel takes
 * an app dragged out of the folder.
 *
 * The keyboard and touch have the same moves through the tile's menu (Move to…, forward,
 * backward); this module is the pointer's way only.
 */
import { useEffect, useMemo, useRef, type DragEvent as ReactDragEvent } from "react";
import type { Side } from "./arrangement";

/** What a drop does. */
export type Drop =
  | { kind: "beside"; targetId: string; side: Side }
  | { kind: "into"; targetId: string }
  | { kind: "end" }
  | { kind: "outOfFolder" };

/** The share of a tile's width, from each edge, that drops beside it rather than into it. */
const EDGE_SHARE = 0.25;

/** The drop the pointer at `x` makes over a tile spanning `left`…`left + width`. */
export function dropOnTile(
  rect: { left: number; width: number },
  x: number,
  canGoInto: boolean,
): { side: Side } | "into" {
  const at = rect.width > 0 ? (x - rect.left) / rect.width : 0.5;
  if (!canGoInto) return { side: at < 0.5 ? "before" : "after" };
  if (at < EDGE_SHARE) return { side: "before" };
  if (at > 1 - EDGE_SHARE) return { side: "after" };
  return "into";
}

/** The type a tile's drag carries, so a file or a link dragged in from elsewhere is not taken. */
const DRAG_TYPE = "application/x-penguin-app-center-tile";
const carriesTile = (event: { dataTransfer: DataTransfer | null }) =>
  event.dataTransfer?.types.includes(DRAG_TYPE) === true;

/** The item being dragged: its id, whether it is a folder, and the folder it was dragged out of. */
export interface Dragged {
  id: string;
  folder: boolean;
  from: string | null;
}

/** On the grid's own area: a drop there that is on no tile puts the item at the end. */
export const DROP_AREA = "data-drop-area";

/** How far from a tile, in px, the pointer still means it: the gap a landing line is drawn in. */
const GAP = 14;
const AROUND = [
  [-GAP, 0],
  [GAP, 0],
  [0, -GAP],
  [0, GAP],
] as const;

const ARRANGED = "li:is([data-app], [data-folder])[draggable]";
/** The open folder's panel. */
const PANEL = '[role="dialog"]';

const tileAt = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>(ARRANGED) : null;

function itemOf(tile: HTMLElement): Dragged {
  const { app, folder, inFolder } = tile.dataset;
  return { id: app ?? folder!, folder: app === undefined, from: inFolder ?? null };
}

/** What a drop would do, and the tile that shows it. */
interface Landing {
  drop: Drop;
  tile: HTMLElement | null;
  mark: Side | "into" | null;
}

/** The drag of one page: what is dragged, and the tiles that show it. */
class TileDrag {
  private dragged: Dragged | null = null;
  private lifted: HTMLElement | null = null;
  private landing: Landing | null = null;
  /** Stops hearing the window for a drop outside the folder an app is dragged out of. */
  private outside: (() => void) | null = null;

  constructor(private readonly onDrop: (dragged: Dragged, drop: Drop) => void) {}

  private show(landing: Landing | null) {
    const last = this.landing;
    this.landing = landing;
    if (last?.tile === landing?.tile && last?.mark === landing?.mark) return;
    delete last?.tile?.dataset.drop;
    if (landing?.tile && landing.mark) landing.tile.dataset.drop = landing.mark;
  }

  /** What letting go here would do; null for nothing. */
  private landingAt(target: EventTarget, x: number, y: number): Landing | null {
    const { dragged } = this;
    if (dragged === null || !(target instanceof Element)) return null;
    const tile = tileAt(target);
    if (tile !== null) {
      const { id, from } = itemOf(tile);
      if (id === dragged.id) return null;
      const zone = dropOnTile(tile.getBoundingClientRect(), x, from === null && !dragged.folder);
      return zone === "into"
        ? { drop: { kind: "into", targetId: id }, tile, mark: "into" }
        : { drop: { kind: "beside", targetId: id, side: zone.side }, tile, mark: zone.side };
    }
    // In a gap, over the very line that marks a drop, it is beside the tile there.
    let home = false;
    for (const [dx, dy] of AROUND) {
      const near = tileAt(document.elementFromPoint(x + dx, y + dy));
      if (near === null || near.closest(PANEL) !== target.closest(PANEL)) continue;
      const { id } = itemOf(near);
      if (id === dragged.id) {
        home = true;
        continue;
      }
      const { left, width } = near.getBoundingClientRect();
      const side = x < left + width / 2 ? "before" : "after";
      return { drop: { kind: "beside", targetId: id, side }, tile: near, mark: side };
    }
    // Nothing else is near the place it was lifted from: letting go there leaves it.
    if (home) return null;
    const area = target.closest(`[${DROP_AREA}]`);
    if (area === null) return null;
    // The end is after the last tile, which says so, unless that is the one being dragged.
    const last = [...area.querySelectorAll<HTMLElement>(ARRANGED)].at(-1) ?? null;
    return { drop: { kind: "end" }, tile: last === this.lifted ? null : last, mark: "after" };
  }

  end = () => {
    this.show(null);
    this.outside?.();
    this.outside = null;
    this.dragged = null;
    const tile = this.lifted;
    this.lifted = null;
    if (!tile) return;
    delete tile.dataset.lifted;
    // Until the pointer next does something, the browser holds pressed whatever stands where the
    // drag began: the tile itself, or the one that took its place, in the folder or under it.
    const grids = document.querySelectorAll<HTMLElement>('[data-slot="destination-grid"]');
    for (const grid of grids) grid.dataset.lifted = "off";
    const rest = () => {
      for (const grid of grids) delete grid.dataset.lifted;
      window.removeEventListener("pointermove", rest, true);
      window.removeEventListener("pointerdown", rest, true);
    };
    window.addEventListener("pointermove", rest, true);
    window.addEventListener("pointerdown", rest, true);
  };

  private drop(drop: Drop) {
    const dragged = this.dragged;
    this.end();
    if (dragged) this.onDrop(dragged, drop);
  }

  /** An app of an open folder lands outside it wherever it is let go of outside the panel. */
  private hearOutside(panel: Element | null) {
    const hear = (event: DragEvent) => {
      // An app that left the list while it was dragged tells nobody its drag ended.
      if (!carriesTile(event)) return this.end();
      if (panel?.contains(event.target as Node)) return;
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer!.dropEffect = "move";
      this.show(null);
      if (event.type === "drop") this.drop({ kind: "outOfFolder" });
    };
    // In the capture phase, before a tile of the grid reads it as a drop into that tile.
    window.addEventListener("dragover", hear, true);
    window.addEventListener("drop", hear, true);
    this.outside = () => {
      window.removeEventListener("dragover", hear, true);
      window.removeEventListener("drop", hear, true);
    };
  }

  private over = (event: ReactDragEvent<HTMLElement>) => {
    if (!carriesTile(event)) return this.end();
    const landing = this.landingAt(event.target, event.clientX, event.clientY);
    this.show(landing);
    if (landing === null) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  };

  readonly props = {
    onDragStart: (event: ReactDragEvent<HTMLElement>) => {
      const tile = tileAt(event.target);
      if (!tile) return;
      this.end();
      this.dragged = itemOf(tile);
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData(DRAG_TYPE, this.dragged.id);
      this.lifted = tile;
      // A frame later: the picture that follows the pointer is taken of the card as it was.
      requestAnimationFrame(() => {
        if (this.lifted === tile) tile.dataset.lifted = "";
      });
      if (this.dragged.from !== null) this.hearOutside(tile.closest(PANEL));
    },
    onDragEnd: this.end,
    // The move that enters an element is told as an enter alone, so both are heard alike.
    onDragEnter: this.over,
    onDragOver: this.over,
    onDragLeave: (event: ReactDragEvent<HTMLElement>) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) this.show(null);
    },
    onDrop: (event: ReactDragEvent<HTMLElement>) => {
      if (!carriesTile(event)) return this.end();
      const landing = this.landingAt(event.target, event.clientX, event.clientY);
      if (landing === null) return this.end();
      event.preventDefault();
      this.drop(landing.drop);
    },
  };
}

/** The handlers for the element around the tiles: the same ones from one render to the next. */
export function useTileDrag(onDrop: (dragged: Dragged, drop: Drop) => void) {
  const latest = useRef(onDrop);
  latest.current = onDrop;
  const drag = useMemo(() => new TileDrag((dragged, drop) => latest.current(dragged, drop)), []);
  useEffect(() => drag.end, [drag]);
  return drag.props;
}
