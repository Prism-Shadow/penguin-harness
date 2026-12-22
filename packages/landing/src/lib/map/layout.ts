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
import { fitScale } from "./geometry";
import type { Rect, Size } from "./geometry";
import { PLANS } from "./plan";
import type { Plan, PlanName } from "./plan";

/** In CSS pixels, at the scale a place opens at. A capability's heading carries its icon. */
const HEAD = 60;
const TILE_HEAD = 112;
const PAD = 16;
const GAP = 10;
/** The least room a child gets: its name on up to two lines. */
const MIN_CHILD: Size = { w: 130, h: 42 };
/** In a stack of layers, one line and no more: the shape of the stack matters more. */
const MIN_LAYER: Size = { w: 116, h: 27 };
const LAYER_GAP = 5;
/** From afar only the capabilities show what is in them: other regions open one zoom in. */
const REGION_OPENS = 1.45;
/** Children of weight 2 wait until their parent takes up this much of the view. */
const NEAR = 0.6;

export interface Place {
  id: string;
  rect: Rect;
  depth: number;
  parent: string | null;
  children: string[];
  /** The scale at which this place is first seen: its text is laid out for it. */
  seenAt: number;
  /** The scale from which its children show, those of weight 2 from `fullAt`. Infinity: a leaf. */
  opensAt: number;
  fullAt: number;
  /** The height of its heading strip once open, in world units. */
  head: number;
  weight: 1 | 2;
  planned: boolean;
}

export interface MapLayout {
  size: Size;
  places: ReadonlyMap<string, Place>;
  /** Every place in reading order: each before its children, siblings left to right, down. */
  order: readonly string[];
}

/** Columns that give `count` equal cells the most room for a name, and the cells' size. */
export function gridCells(count: number, area: Size, gap: number, least: Size): Size & { columns: number } {
  let best = { columns: 1, w: 0, h: 0, score: -1 };
  for (let columns = 1; columns <= count; columns++) {
    const rows = Math.ceil(count / columns);
    const w = (area.w - gap * (columns - 1)) / columns;
    const h = (area.h - gap * (rows - 1)) / rows;
    if (w <= 0 || h <= 0) continue;
    // Past twice the least room, more height or width is worth little: prefer the even shape.
    const score = Math.min(w / least.w, h / least.h);
    if (score > best.score * 1.02) best = { columns, w, h, score };
  }
  // A cell is a card, never a tower or a ribbon: what is left over stays empty.
  const w = Math.min(best.w, best.h * 6);
  return { columns: best.columns, w, h: Math.min(best.h, w * 0.7) };
}

function ordered(nodes: NodeSummary[]): NodeSummary[] {
  const rank = (node: NodeSummary) => (node.status === "planned" ? 10 : 0) + node.weight;
  return [...nodes].sort((a, b) => rank(a) - rank(b));
}

/** Rows by height in the dependency graph, the ones that rest on the others on top. */
function layerRows(children: NodeSummary[], columns: number): NodeSummary[][] {
  const byLayer = new Map<number, NodeSummary[]>();
  for (const child of children) {
    const layer = child.layer ?? 0;
    byLayer.set(layer, [...(byLayer.get(layer) ?? []), child]);
  }
  return [...byLayer.entries()]
    .sort(([a], [b]) => b - a)
    .flatMap(([, row]) => {
      const rows: NodeSummary[][] = [];
      for (let at = 0; at < row.length; at += columns) rows.push(row.slice(at, at + columns));
      return rows;
    });
}

/**
 * The children's boxes inside a place that opens at `scale`, under a heading of `head` world
 * units; null when they lack room there.
 */
function fill(
  rect: Rect,
  children: NodeSummary[],
  scale: number,
  head: number,
  pad: number,
): Map<string, Rect> | null {
  const layered = children.length > 1 && children.every((child) => child.layer !== undefined);
  const gap = (layered ? LAYER_GAP : GAP) / scale;
  const least = layered
    ? { w: MIN_LAYER.w / scale, h: MIN_LAYER.h / scale }
    : { w: MIN_CHILD.w / scale, h: MIN_CHILD.h / scale };
  const area: Rect = {
    x: rect.x + pad,
    y: rect.y + head,
    w: rect.w - 2 * pad,
    h: rect.h - head - Math.min(pad, PAD / scale),
  };
  if (area.w < least.w || area.h < least.h) return null;
  const boxes = new Map<string, Rect>();
  const put = (id: string, column: number, row: number, cell: Size) =>
    boxes.set(id, {
      x: area.x + column * (cell.w + gap),
      y: area.y + row * (cell.h + gap),
      w: cell.w,
      h: cell.h,
    });
  if (layered) {
    const columns = Math.max(1, Math.floor((area.w + gap) / (least.w + gap)));
    const rows = layerRows(children, columns);
    const widest = Math.max(...rows.map((row) => row.length));
    const cell = {
      w: Math.min((area.w - gap * (widest - 1)) / widest, least.w * 2),
      h: (area.h - gap * (rows.length - 1)) / rows.length,
    };
    if (cell.h < least.h) return null;
    cell.h = Math.min(cell.h, cell.w * 0.7);
    rows.forEach((row, y) => row.forEach((child, x) => put(child.id, x, y, cell)));
    return boxes;
  }
  const cell = gridCells(children.length, area, gap, least);
  if (cell.w < least.w * 0.999 || cell.h < least.h * 0.999) return null;
  children.forEach((child, index) =>
    put(child.id, index % cell.columns, Math.floor(index / cell.columns), cell),
  );
  return boxes;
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
export function layOut(nodes: readonly NodeSummary[], planName: PlanName, view: Size): MapLayout {
  const plan = PLANS[planName];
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
      fullAt: Infinity,
      head: 0,
      weight: node.weight === 1 ? 1 : 2,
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
      place.opensAt = place.fullAt = 0;
      place.head = node.id === "capabilities" ? plan.capabilities.head : plan.capabilities.groupHead;
      for (const child of children) add(child, byHand.get(child.id)!, depth + 1, 1);
      return;
    }

    const headAt = (scale: number) =>
      depth === 0 ? plan.regionHead : (node.kind === "capability" ? TILE_HEAD : HEAD) / scale;
    const padAt = (scale: number) => (depth === 0 ? plan.regionPad : PAD / scale);
    let scale = seenAt * (depth === 0 ? REGION_OPENS : 1.2);
    let boxes = fill(rect, children, scale, headAt(scale), padAt(scale));
    while (boxes === null) {
      scale *= 1.04;
      boxes = fill(rect, children, scale, headAt(scale), padAt(scale));
    }
    place.opensAt = scale;
    place.head = headAt(scale);
    place.fullAt = Math.max(scale, Math.min(NEAR * fitScale(rect, view), scale * 4));
    for (const child of children) add(child, boxes.get(child.id)!, depth + 1, scale);
  };

  for (const region of byParent.get(null) ?? []) {
    const rect = plan.regions[region.id as keyof Plan["regions"]];
    if (rect) add(region, rect, 0, 1);
  }
  return { size: plan.size, places, order };
}

/** The scale at which the reader is inside a place: it fills `area`, and its children show. */
export function insideScale(place: Place, area: Size): number {
  const fit = fitScale(place.rect, area);
  return place.fullAt === Infinity ? fit : Math.max(fit, place.fullAt * 1.01);
}

/** A place and everything that holds it, the region first. */
export function pathTo(layout: MapLayout, id: string): string[] {
  const chain: string[] = [];
  for (let at: string | null = id; at !== null; at = layout.places.get(at)?.parent ?? null)
    chain.unshift(at);
  return chain;
}
