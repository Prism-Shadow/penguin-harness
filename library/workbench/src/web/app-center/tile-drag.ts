/**
 * Dragging tiles: the kit's `useDrag`, whose picture is the tile itself, with what a drop means here.
 *
 * One set of handlers, on the element around every tile, hears them all, the open folder's panel
 * included (a portal's events reach it through React), and reads what a tile is off the tile: an
 * item of the arrangement is a list item with `data-arranged`, named by `data-app` or `data-folder`,
 * inside a folder also by `data-in-folder`. A drag renders nothing: the others make room by a
 * transform (the kit's `DragRoom`), and the order is only changed by the drop.
 *
 * Where on a tile the pointer is decides the drop (`dropOnTile`): the leading quarter puts the
 * dragged item before the tile, the trailing quarter after it, and the middle half into it: onto
 * an app makes a folder of the two, onto a folder adds to it. A folder never goes into anything,
 * and neither does an app inside an open folder, so there the tile splits in two halves instead.
 * Beside a tile the others make room, a moment later than the pointer comes there: a pointer on its
 * way to the tile's middle must not find it gone. Into a tile, that tile wears a ring. The grid's
 * empty space puts the item at the end, and everything outside the open folder's panel takes an app
 * out of the folder.
 *
 * The keyboard and touch have the same moves through the tile's menu (Move to…, forward,
 * backward); this module is the pointer's way only.
 */
import { useRef } from "react";
import { DragRoom, useDrag, type DragOver } from "@prismshadow/penguin-kit";

import type { Side } from "./arrangement";

/** What a drop does. */
export type Drop =
  | { kind: "beside"; targetId: string; side: Side }
  | { kind: "into"; targetId: string }
  | { kind: "end" }
  | { kind: "outOfFolder" };

/** The share of a tile's width, from each edge, that drops beside it rather than into it. */
const EDGE_SHARE = 0.25;
/** How long, in ms, the pointer is beside a tile it could also go into before the others make room. */
const DWELL = 120;

/** The drop the pointer makes `across` a tile: 0 is its left edge, 1 its right. */
export function dropOnTile(across: number, canGoInto: boolean): { side: Side } | "into" {
  if (!canGoInto) return { side: across < 0.5 ? "before" : "after" };
  if (across < EDGE_SHARE) return { side: "before" };
  if (across > 1 - EDGE_SHARE) return { side: "after" };
  return "into";
}

/** The item being dragged: its id, whether it is a folder, and the folder it was dragged out of. */
export interface Dragged {
  id: string;
  folder: boolean;
  from: string | null;
}

/** On the grid's own area: a drop there that is on no tile puts the item at the end. */
export const DROP_AREA = "data-drop-area";

const ARRANGED = "li[data-arranged]";
const GRID = '[data-slot="destination-grid"]';
/** The open folder's panel. */
const PANEL = '[role="dialog"]';

function itemOf(tile: HTMLElement): Dragged {
  const { app, folder, inFolder } = tile.dataset;
  return { id: app ?? folder!, folder: app === undefined, from: inFolder ?? null };
}

/** The room the grid around `root` has made, given back at once: the grid itself takes the new order. */
const rooms = new WeakMap<Element, DragRoom>();
export function closeRooms(root: Element) {
  for (const grid of root.querySelectorAll(GRID)) {
    rooms.get(grid)?.close(false);
    rooms.delete(grid);
  }
}

/** One drag over the tiles: the drop it would make now, and what shows it. */
class TileDrag {
  drop: Drop | null = null;
  private room: DragRoom;
  private readonly grid: Element;
  private readonly panel: Element | null;
  private readonly area: Element | null;
  /** The tile a drop would go into. */
  target: HTMLElement | null = null;
  private dwell: ReturnType<typeof setTimeout> | undefined;
  /** Makes the room that still waits for the hand to rest, if one does. */
  private waiting: (() => void) | null = null;
  /** The place the room is on its way to, and the drop that means it once it is there. */
  private next: number;
  private roomFor: Drop | null = null;

  constructor({ element }: DragOver<Dragged>) {
    this.grid = element.closest(GRID)!;
    this.panel = element.closest(PANEL);
    this.area = element.closest(`[${DROP_AREA}]`);
    this.room = this.measure(element);
    this.next = this.room.home;
  }

  private measure(dragged: HTMLElement) {
    const tiles = this.grid.querySelectorAll<HTMLElement>(`:scope > ${ARRANGED}`);
    const room = new DragRoom(this.grid as HTMLElement, tiles, dragged);
    rooms.set(this.grid, room);
    return room;
  }

  private mark(tile: HTMLElement | null) {
    if (this.target === tile) return;
    delete this.target?.dataset.drop;
    this.target = tile;
    if (tile !== null) tile.dataset.drop = "into";
  }

  private makeRoom(index: number, wait = 0) {
    if (index === this.next) return;
    this.next = index;
    this.stopWaiting();
    const { drop } = this;
    const open = () => {
      this.stopWaiting();
      this.roomFor = index === this.room.home ? null : drop;
      this.room.open(index);
    };
    if (!wait) return open();
    this.waiting = open;
    this.dwell = setTimeout(open, wait);
  }
  private stopWaiting() {
    clearTimeout(this.dwell);
    this.waiting = null;
  }
  /** Leaves the room where it is. */
  private keepRoom() {
    this.stopWaiting();
    this.next = this.room.index;
  }

  move({ x, y, target, item }: DragOver<Dragged>) {
    // The app left the page while it was in the hand: letting go does nothing.
    if (!this.room.dragged.isConnected) {
      this.drop = null;
      return this.mark(null);
    }
    // The list was read anew meanwhile and took the room away: it is measured as it is now.
    if (rooms.get(this.grid) !== this.room) {
      this.room = this.measure(this.room.dragged);
      this.next = this.room.home;
      this.roomFor = null;
    }
    const { room } = this;
    if (this.panel !== null && target !== null && !this.panel.contains(target)) {
      this.drop = { kind: "outOfFolder" };
      this.makeRoom(room.home);
      return this.mark(null);
    }
    const spot = this.grid.contains(target) ? room.at(x, y) : null;
    if (spot === null) {
      this.mark(null);
      // Below the tiles is the end; anywhere else a drop changes nothing.
      const end = this.panel === null && target !== null && this.area?.contains(target) === true;
      this.drop = end ? { kind: "end" } : null;
      return this.makeRoom(end ? room.length - 1 : room.home, end ? 0 : DWELL);
    }
    // Over the room itself: the drop is the one that made it.
    if (spot.element === room.dragged) {
      this.mark(null);
      this.keepRoom();
      this.drop = this.roomFor;
      return;
    }
    const canGoInto = item.from === null && !item.folder;
    const zone = dropOnTile(spot.across, canGoInto);
    const { id } = itemOf(spot.element);
    if (zone === "into") {
      this.drop = { kind: "into", targetId: id };
      this.keepRoom();
      return this.mark(spot.element);
    }
    this.mark(null);
    this.drop = { kind: "beside", targetId: id, side: zone.side };
    const passes = spot.index > room.index ? 0 : 1;
    this.makeRoom(
      spot.index + (zone.side === "before" ? passes - 1 : passes),
      canGoInto ? DWELL : 0,
    );
  }

  /** Let go: the room for the drop is made now, so the picture is on its way to the right place. */
  release() {
    this.waiting?.();
    return this.target;
  }

  end() {
    this.stopWaiting();
    this.mark(null);
    // A drop that changed the order has taken the room with it (grid-glide.ts).
    if (rooms.get(this.grid) !== this.room) return;
    rooms.delete(this.grid);
    this.room.close();
  }
}

/**
 * The handlers for the element around the tiles: the same ones from one render to the next. `onDrop`
 * changes the arrangement and names the item the picture then goes into, or null where the item
 * itself is still a tile of the grid.
 */
export function useTileDrag(onDrop: (dragged: Dragged, drop: Drop) => string | null) {
  const drag = useRef<TileDrag | null>(null);
  return useDrag<Dragged>({
    sourceAt: (target) => {
      const element = target.closest<HTMLElement>(ARRANGED);
      // A folder's open panel is in its tile for React alone: its empty space drags nothing.
      return element === null
        ? null
        : { element, item: itemOf(element), picture: element.querySelector<HTMLElement>("button") };
    },
    onStart: (over) => {
      drag.current = new TileDrag(over);
    },
    onMove: (over) => drag.current?.move(over),
    goesInto: () => drag.current?.release(),
    onDrop: (over) => {
      const drop = drag.current?.drop ?? null;
      if (drop === null) return;
      const into = onDrop(over.item, drop);
      const tileOf = (id: string) => {
        const name = CSS.escape(id);
        return document.querySelector<HTMLElement>(
          `li[data-app="${name}"]:not([data-in-folder]), li[data-folder="${name}"]`,
        );
      };
      return () => {
        const folder = into === null ? null : tileOf(into);
        if (folder !== null) return { into: folder };
        return over.element.isConnected ? over.element : tileOf(over.item.id);
      };
    },
    onEnd: () => {
      drag.current?.end();
      drag.current = null;
    },
  }).props;
}
