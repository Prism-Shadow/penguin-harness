/**
 * Where every place lies, in world units. The world level is drawn by hand (plan.ts); each level
 * under it is laid out here by rule, inside the place that holds it. A place's box never leaves
 * its parent's and never touches a sibling's, and every label stays inside its own box, so names
 * cannot overlap at any scale.
 *
 * A place opens (its heading stays, its children appear under it) from the scale at which its
 * children have room for their names. That scale is part of the layout: headings and gaps are
 * sized for it, because text keeps its size on screen while the boxes grow.
 */
import type { NodeSummary } from "../../../../docs/map/src/types";
import { cardsOf, wordsOf } from "./cards";
import type { Cards } from "./cards";
import { fitScale } from "./geometry";
import type { Rect, Size } from "./geometry";
import { PLANS, besidePanel } from "./plan";
import type { Plan, PlanName } from "./plan";
import { cardNeed, lineCount, nameWidth } from "./words";

/**
 * In CSS pixels, at the scale a place opens at: its heading (name and sentence) and its margins.
 * A capability's heading carries its app's icon.
 */
const FRAME = {
  region: { head: 96, pad: 22 },
  capability: { head: 102, pad: 18 },
  other: { head: 78, pad: 14 },
};
/** On a phone an open region is wider than the screen, but its sentence is not: it may wrap. */
const PHONE_LINE = { width: 320, size: 16, height: 24 };
/** The heading's column in a place this many times wider than high. */
const FLAT = 4.4;
const BESIDE = 208;
const FLAT_PAD = { region: 11, inner: 10 };
const GAP = 10;
/** A card is never wider than this, and rather has at least this much width for a path. */
const WIDEST = 440;
const CODE_CARD = 200;
/** The least room a child gets; wider where its name asks for more (`roomForNames`). */
const MIN_CHILD: Size = { w: 120, h: 40 };
/** The shape of a cell that has room for a name alone. */
const NAME_CELL = 2.6;
/**
 * A place opens between these parts of the scale at which it fills the canvas: as early as its
 * cards have room for all they say. Until then it lists what it holds.
 */
const OPENS = { from: 0.8, to: 0.985 };
/** The height of a card that holds others, as a part of its width. */
const HOLDER = { low: 0.42, high: 0.66 };
/** The bands of a stack of layers: the column of their names, or its height over them. */
const BAND = { side: 140, top: 48, gap: 18, card: 168 };

export interface Place {
  id: string;
  rect: Rect;
  depth: number;
  parent: string | null;
  children: string[];
  /** The scale at which this place is first seen: its text is laid out for it. */
  seenAt: number;
  /** The scale from which its children show. Infinity: a leaf. */
  opensAt: number;
  /**
   * The room its heading takes once open, and its margin, in world units. The heading is a strip
   * over what is in the place, or a column left of it where the place is flat.
   */
  head: number;
  beside: boolean;
  pad: number;
  planned: boolean;
  /** The libraries, in the bands they make. */
  bands?: readonly Band[];
}

export type BandName = "assembly" | "domains" | "foundation";

/** A third of the layers of a dependency graph: what rests on the rest, the middle, the base. */
export interface Band {
  name: BandName;
  rect: Rect;
}

export interface MapLayout {
  size: Size;
  places: ReadonlyMap<string, Place>;
  /** Every place in reading order: each before its children, siblings left to right, down. */
  order: readonly string[];
}

/**
 * Equal cells for `count` places in `area`: of the shapes that give each name its least room, the
 * one nearest to `aspect`, with few holes in its last row; null when none does.
 */
export function gridCells(
  count: number,
  area: Size,
  gap: number,
  least: Size,
  aspect: number,
): (Size & { columns: number; off: number }) | null {
  let best: (Size & { columns: number; off: number }) | null = null;
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const w = (area.w - gap * (columns - 1)) / columns;
    const h = (area.h - gap * (rows - 1)) / rows;
    if (w < least.w * 0.999 || h < least.h * 0.999) continue;
    const holes = (columns * rows - count) / columns;
    const off = Math.abs(Math.log(w / h / aspect)) + holes;
    if (best === null || off < best.off) best = { columns, w, h, off };
  }
  if (best === null) return null;
  // A cell is a card, never a tower or a ribbon: what is left over stays empty.
  const w = Math.min(best.w, best.h * 6);
  return { columns: best.columns, off: best.off, w, h: Math.min(best.h, w * 0.8) };
}

function ordered(nodes: NodeSummary[]): NodeSummary[] {
  const rank = (node: NodeSummary) => (node.status === "planned" ? 10 : 0) + node.weight;
  return [...nodes].sort((a, b) => rank(a) - rank(b) || (b.layer ?? 0) - (a.layer ?? 0));
}

/** The least width in which a name takes two lines at most, broken between words. */
function widthOnTwoLines(name: string): number {
  const words = name.split(/(?<=[\s-])/);
  if (words.length === 1) return nameWidth(name, 15) * (/\w/.test(name) ? 1 : 0.6);
  return Math.min(
    ...words.slice(1).map((_, at) =>
      Math.max(
        nameWidth(
          words
            .slice(0, at + 1)
            .join("")
            .trimEnd(),
          15,
        ),
        nameWidth(words.slice(at + 1).join(""), 15),
      ),
    ),
  );
}

/**
 * The width in which every one of these names fits its box on two lines when it is first seen, in
 * either language, and never broken inside a word.
 */
function roomForNames(children: readonly NodeSummary[]): number {
  const widths = children.flatMap(({ title, source, kind }) =>
    [title.zh, title.en].map(
      (name) => widthOnTwoLines(name) + (source || kind === "repository" ? 50 : 28),
    ),
  );
  return Math.max(...widths);
}

interface Filled {
  boxes: Map<string, Rect>;
  /** How well this arrangement serves its cards; higher is better. */
  worth: number;
  bands?: Band[];
}

/** What a card needs in either language: the map does not move when the reader changes it. */
function needOf(id: string, cards: Cards, width: number): number[] {
  const card = cards.get(id)!;
  const [zh, en] = [cardNeed(wordsOf(card, "zh"), width), cardNeed(wordsOf(card, "en"), width)];
  const steps = Math.max(zh.length, en.length);
  return Array.from({ length: steps }, (_, step) => Math.max(upTo(zh, step), upTo(en, step)));
}

/** The height of a card for its first `step` things; for all of them when it has fewer. */
const upTo = (needs: readonly number[], step: number) => needs[Math.min(step, needs.length - 1)]!;

const sum = (values: readonly number[]) => values.reduce((total, value) => total + value, 0);

/**
 * Cards in rows, each row as high as what its cards say; null when not even their sentences have
 * room. All in px, in an area of `room`.
 */
function rowsOfCards(
  children: readonly NodeSummary[],
  cards: Cards,
  room: Size,
): (Filled & { full: boolean }) | null {
  const least = Math.max(150, roomForNames(children));
  const coded = children.some(({ id }) => cards.get(id)!.code.length > 0);
  let best: (Filled & { full: boolean }) | null = null;
  for (let columns = 1; columns <= children.length; columns++) {
    const w = Math.min((room.w - GAP * (columns - 1)) / columns, WIDEST);
    if (w < least || (coded && best !== null && w < CODE_CARD)) break;
    const needs = children.map(({ id }) => {
      const need = needOf(id, cards, w);
      if (cards.get(id)!.holds.length === 0) return need;
      // A place to go into keeps the shape of a screen, whose width it fills when it opens.
      const [least = 0, ...more] = need;
      return [least, Math.max(least, w * HOLDER.low, Math.min(w * HOLDER.high, ...more.slice(-1)))];
    });
    const rows = Array.from({ length: Math.ceil(needs.length / columns) }, (_, row) =>
      needs.slice(row * columns, (row + 1) * columns),
    );
    const highest = (row: number, step: number) =>
      Math.max(...rows[row]!.map((need) => upTo(need, step)));
    const free = room.h - GAP * (rows.length - 1);
    // Row by row every card says one thing more, for as long as there is room.
    const steps = rows.map(() => 0);
    const total = () => sum(steps.map((step, row) => highest(row, step)));
    if (total() > free) continue;
    // A row grows for what at least half of its cards have to say: one long card among short ones
    // counts the rest of it.
    const last = rows.map(
      (row) => row.map((need) => need.length - 1).sort((a, b) => b - a)[(row.length - 1) >> 1]!,
    );
    for (let step = 1; step <= Math.max(...last); step++)
      for (let row = 0; row < rows.length; row++) {
        if (steps[row] !== step - 1 || step > last[row]!) continue;
        steps[row] = step;
        if (total() > free) steps[row] = step - 1;
      }
    const said = sum(steps);
    const all = sum(last);
    const share = all === 0 ? 1 : said / all;
    const whole = total();
    const stretch = Math.min(1.06, free / whole);
    const heights = steps.map((step, row) => highest(row, step) * stretch);
    const holes = (columns * rows.length - children.length) / columns;
    const text = sum(needs.map((need, index) => upTo(need, steps[Math.floor(index / columns)]!)));
    const blank = 1 - text / (whole * columns);
    const unused = Math.max(0, 1 - whole / free);
    const worth = share * 1.5 - 0.4 * holes - 0.3 * blank - 0.4 * unused;
    if (best !== null && worth <= best.worth) continue;
    const boxes = new Map<string, Rect>();
    let y = 0;
    heights.forEach((h, row) => {
      children
        .slice(row * columns, (row + 1) * columns)
        .forEach(({ id }, column) => boxes.set(id, { x: column * (w + GAP), y, w, h }));
      y += h + GAP;
    });
    best = { boxes, worth, full: share === 1 };
  }
  return best;
}

/** Equal cells with room for the names alone, for more places than the area has cards for. */
function cellsForNames(children: readonly NodeSummary[], room: Size): Filled | null {
  const least = { w: Math.max(MIN_CHILD.w, roomForNames(children)), h: MIN_CHILD.h };
  const cell = gridCells(children.length, room, GAP, least, NAME_CELL);
  if (cell === null) return null;
  const boxes = children.map(({ id }, index): [string, Rect] => [
    id,
    {
      x: (index % cell.columns) * (cell.w + GAP),
      y: Math.floor(index / cell.columns) * (cell.h + GAP),
      w: cell.w,
      h: cell.h,
    },
  ]);
  return { boxes: new Map(boxes), worth: -cell.off };
}

/**
 * The libraries in three bands, a third of the layers each, from what rests on all others down to
 * what they all rest on; inside a band, by layer. null when their sentences lack room.
 */
function bandsOfCards(
  children: readonly NodeSummary[],
  cards: Cards,
  room: Size,
  tall: boolean,
): Filled | null {
  const height = Math.max(...children.map(({ layer }) => layer ?? 0)) + 1;
  const third = ({ layer }: NodeSummary) => Math.min(2, Math.floor(((layer ?? 0) * 3) / height));
  const bands = (["assembly", "domains", "foundation"] as const)
    .map((name, index) => ({ name, inside: children.filter((node) => third(node) === 2 - index) }))
    .filter(({ inside }) => inside.length > 0);
  const side = tall ? 0 : BAND.side;
  const top = tall ? BAND.top : 0;
  for (let columns = 1; columns <= children.length; columns++) {
    const w = Math.min((room.w - side - GAP * (columns - 1)) / columns, WIDEST);
    if (w < BAND.card) return null;
    const rows = bands.map(({ inside }) =>
      Array.from({ length: Math.ceil(inside.length / columns) }, (_, row) => {
        const line = inside.slice(row * columns, (row + 1) * columns);
        return { line, h: Math.max(...line.flatMap(({ id }) => needOf(id, cards, w))) };
      }),
    );
    const lines = rows.flat();
    const gaps = GAP * (lines.length - bands.length) + BAND.gap * (bands.length - 1);
    const free = room.h - gaps - top * bands.length;
    const whole = sum(lines.map(({ h }) => h));
    if (whole > free) continue;
    const stretch = Math.min(1.06, free / whole);
    const boxes = new Map<string, Rect>();
    const placed: Band[] = [];
    let y = 0;
    bands.forEach(({ name }, index) => {
      const start = y;
      y += top;
      for (const { line, h } of rows[index]!) {
        line.forEach(({ id }, column) =>
          boxes.set(id, { x: side + column * (w + GAP), y, w, h: h * stretch }),
        );
        y += h * stretch + GAP;
      }
      y -= GAP;
      placed.push({ name, rect: { x: 0, y: start, w: room.w, h: y - start } });
      y += BAND.gap;
    });
    return { boxes, worth: 1, bands: placed };
  }
  return null;
}

/** `filled`, from px in its area to world units on the map. */
function toWorld({ boxes, worth, bands }: Filled, area: Rect, scale: number): Filled {
  const moved = ({ x, y, w, h }: Rect): Rect => ({
    x: area.x + x / scale,
    y: area.y + y / scale,
    w: w / scale,
    h: h / scale,
  });
  return {
    worth,
    boxes: new Map([...boxes].map(([id, rect]) => [id, moved(rect)])),
    bands: bands?.map(({ name, rect }) => ({ name, rect: moved(rect) })),
  };
}

function capabilityRects(plan: Plan, groups: NodeSummary[]) {
  const outer = plan.regions.capabilities;
  const { head, pad, groupColumns, groupGap } = plan.capabilities;
  const rows = Math.max(1, Math.ceil(groups.length / groupColumns));
  const w = (outer.w - 2 * pad - groupGap * (groupColumns - 1)) / groupColumns;
  const h = (outer.h - head - pad - groupGap * (rows - 1)) / rows;
  return new Map(
    groups.map((group, index) => [
      group.id,
      {
        x: outer.x + pad + (index % groupColumns) * (w + groupGap),
        y: outer.y + head + Math.floor(index / groupColumns) * (h + groupGap),
        w,
        h,
      },
    ]),
  );
}

function tileRects(plan: Plan, group: Rect, tiles: NodeSummary[]) {
  const { groupHead, tileColumns, tileGap } = plan.capabilities;
  const rows = Math.max(1, Math.ceil(tiles.length / tileColumns));
  const w = (group.w - tileGap * (tileColumns - 1)) / tileColumns;
  const h = (group.h - groupHead - tileGap * (rows - 1)) / rows;
  return new Map(
    tiles.map((tile, index) => [
      tile.id,
      {
        x: group.x + (index % tileColumns) * (w + tileGap),
        y: group.y + groupHead + Math.floor(index / tileColumns) * (h + tileGap),
        w,
        h,
      },
    ]),
  );
}

/**
 * Lays the map out for a canvas of `view` (in CSS pixels). `nodes` may be the world level alone
 * or every place: what both hold lies in the same spot.
 */
export function layOut(
  nodes: readonly NodeSummary[],
  planName: PlanName,
  view: Size,
  cards: Cards = cardsOf(nodes, []),
): MapLayout {
  const plan = PLANS[planName];
  const tall = plan.size.h > plan.size.w;
  const byParent = new Map<string | null, NodeSummary[]>();
  for (const node of nodes) {
    if (node.weight === 3) continue;
    byParent.set(node.parent, [...(byParent.get(node.parent) ?? []), node]);
  }
  const places = new Map<string, Place>();
  const order: string[] = [];

  const add = (node: NodeSummary, rect: Rect, depth: number, seenAt: number) => {
    const children = ordered(byParent.get(node.id) ?? []);
    const place: Place = {
      id: node.id,
      rect,
      depth,
      parent: node.parent,
      children: children.map((child) => child.id),
      seenAt,
      opensAt: Infinity,
      head: 0,
      beside: false,
      pad: 0,
      planned: node.status === "planned",
    };
    places.set(node.id, place);
    order.push(node.id);
    if (children.length === 0) return;

    const byHand =
      node.id === "capabilities"
        ? capabilityRects(plan, children)
        : node.parent === "capabilities"
          ? tileRects(plan, rect, children)
          : null;
    if (byHand) {
      place.opensAt = 0;
      place.head =
        node.id === "capabilities" ? plan.capabilities.head : plan.capabilities.groupHead;
      for (const child of children) add(child, byHand.get(child.id)!, depth + 1, 1);
      return;
    }

    const frame =
      depth === 0 ? FRAME.region : node.kind === "capability" ? FRAME.capability : FRAME.other;
    const beside = rect.w / rect.h > FLAT;
    const { width, size, height } = PHONE_LINE;
    const wraps = [node.line.zh, node.line.en].some((line) => lineCount(line, width, size) > 1);
    const head = beside ? BESIDE : frame.head + (tall && depth === 0 && wraps ? height : 0);
    const pad = beside ? (depth === 0 ? FLAT_PAD.region : FLAT_PAD.inner) : frame.pad;
    const areaAt = (scale: number): Rect =>
      beside
        ? {
            x: rect.x + head / scale,
            y: rect.y + pad / scale,
            w: rect.w - (head + pad) / scale,
            h: rect.h - (2 * pad) / scale,
          }
        : {
            x: rect.x + pad / scale,
            y: rect.y + head / scale,
            w: rect.w - (2 * pad) / scale,
            h: rect.h - (head + pad) / scale,
          };
    const roomAt = (scale: number): Size => {
      const { w, h } = areaAt(scale);
      return { w: w * scale, h: h * scale };
    };
    // Inside a region or a group the reader has the whole canvas; elsewhere the panel is open.
    const canvas = node.kind === "region" || node.kind === "group" ? view : besidePanel(view);
    const fit = tall ? canvas.w / rect.w : fitScale(rect, roomFor(canvas));
    const from = Math.max(seenAt * 1.15, OPENS.from * fit);
    const to = Math.max(from, OPENS.to * fit);
    const layered = children.length > 1 && children.every(({ kind }) => kind === "library");
    let scale = from;
    let filled: Filled | null = null;
    if (!layered)
      // Up to and with the last of them, where the place fills the canvas.
      for (let z = from; z <= to; z = z < to ? Math.min(to, z * 1.03) : Infinity) {
        const cardsAt = rowsOfCards(children, cards, roomAt(z));
        if (cardsAt === null || (filled !== null && cardsAt.worth <= filled.worth + 0.1)) continue;
        [filled, scale] = [cardsAt, z];
        if (cardsAt.full && cardsAt.worth > 1.2) break;
      }
    // More than a canvas full, or a phone: the place opens nearer, wider than the screen.
    for (let z = from; filled === null; z *= 1.03) {
      const room = roomAt(z);
      if (room.w <= 0 || room.h <= 0) continue;
      filled = layered ? bandsOfCards(children, cards, room, tall) : cellsForNames(children, room);
      scale = z;
    }
    filled = toWorld(filled, areaAt(scale), scale);
    place.opensAt = scale;
    place.head = head / scale;
    place.beside = beside;
    place.pad = pad / scale;
    place.bands = filled.bands;
    for (const child of children) add(child, filled.boxes.get(child.id)!, depth + 1, scale);
  };

  for (const region of byParent.get(null) ?? []) {
    const rect = plan.regions[region.id as keyof Plan["regions"]];
    if (rect) add(region, rect, 0, 1);
  }
  return { size: plan.size, places, order };
}

/** Kept free around a place that is framed, and along the foot for the buttons. */
export const MARGIN = 20;
export const FOOT = 52;

const roomFor = (canvas: Size): Size => ({
  w: canvas.w - 2 * MARGIN,
  h: canvas.h - MARGIN - FOOT,
});

/** The scale at which the reader is inside a place: it fills `area`, and its children show. */
export function insideScale(place: Place, area: Size): number {
  const fit = fitScale(place.rect, area);
  return place.opensAt === Infinity ? fit : Math.max(fit, place.opensAt * 1.01);
}

/** A place and everything that holds it, the region first. */
export function pathTo(layout: MapLayout, id: string): string[] {
  const chain: string[] = [];
  for (let at: string | null = id; at !== null; at = layout.places.get(at)?.parent ?? null)
    chain.unshift(at);
  return chain;
}
