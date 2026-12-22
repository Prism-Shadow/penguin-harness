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
import { textWidth } from "./words";

/**
 * In CSS pixels, at the scale a place opens at: its heading (name and sentence) and its margins.
 * A capability's heading carries its app's icon.
 */
const FRAME = {
  region: { head: 100, pad: 24 },
  capability: { head: 112, pad: 20 },
  other: { head: 78, pad: 14 },
};
/** The heading's column in a place this many times wider than high. */
const FLAT = 4.4;
const BESIDE = 208;
const FLAT_PAD = { region: 14, inner: 10 };
/** The shape of a card (width by height) that only has text, and of one that holds more places. */
const CARD = 2.6;
const DEEP_CARD = 1.5;
const GAP = 10;
/** The least room a child gets; wider where its name asks for more (`roomForNames`). */
const MIN_CHILD: Size = { w: 120, h: 40 };
const MIN_LAYER: Size = { w: 90, h: 30 };
const LAYER_GAP = 6;
/** A place opens once it takes up this much of the canvas: until then it lists what it holds. */
const OPENS_AT = 0.62;
/** Up to this much, where that gives its cards a clearly better shape (`BETTER`, see `off`). */
const OPENS_BY = 0.92;
const BETTER = 0.25;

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
  /** Which way a stack of layers lies: each rests on the ones after it. undefined: no layers. */
  layers?: "across" | "down";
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
  return [...nodes].sort((a, b) => rank(a) - rank(b));
}

/**
 * The width in which every one of these names fits its box when it is first seen, in either
 * language: on one line in a stack of layers, on two elsewhere, and never broken inside a word.
 */
function roomForNames(children: readonly NodeSummary[], lines: 1 | 2): number {
  const widths = children.flatMap(({ title, source, kind }) =>
    [title.zh, title.en].map((name) => {
      if (lines === 1) return textWidth(name, 12) + 20;
      const longest = Math.max(...name.split(/[\s-]+/).map((word) => textWidth(word, 13)));
      return (
        Math.max(longest, textWidth(name, 13) * 0.62) + (source || kind === "repository" ? 46 : 24)
      );
    }),
  );
  return Math.max(...widths);
}

interface Filled {
  boxes: Map<string, Rect>;
  /** How far its cards are from the shape they should have. */
  off: number;
  layers?: "across" | "down";
}

/** The layers of a dependency graph, from the one that rests on all others down to the base. */
function layersOf(children: NodeSummary[]): NodeSummary[][] {
  const byLayer = new Map<number, NodeSummary[]>();
  for (const child of children)
    byLayer.set(child.layer ?? 0, [...(byLayer.get(child.layer ?? 0) ?? []), child]);
  return [...byLayer.entries()].sort(([a], [b]) => b - a).map(([, layer]) => layer);
}

/**
 * Layers side by side, or one under the other where the place is taller than wide: each a line of
 * equal boxes. null when their names lack room.
 */
function stack(area: Rect, layers: NodeSummary[][], gap: number, least: Size): Filled | null {
  const longest = Math.max(...layers.map((layer) => layer.length));
  const cell = (columns: number, rows: number) => {
    const w = (area.w - gap * (columns - 1)) / columns;
    const h = (area.h - gap * (rows - 1)) / rows;
    return {
      w: Math.min(w, least.w * 2),
      h: Math.min(h, least.h * 1.6),
      fits: Math.min(w / least.w, h / least.h),
    };
  };
  const side = cell(layers.length, longest);
  const down = cell(longest, layers.length);
  const across = side.fits >= down.fits;
  const { w, h, fits } = across ? side : down;
  if (fits < 1) return null;
  const boxes = new Map<string, Rect>();
  layers.forEach((layer, a) =>
    layer.forEach((child, b) =>
      boxes.set(child.id, {
        x: area.x + (across ? a : b) * (w + gap),
        y: area.y + (across ? b : a) * (h + gap),
        w,
        h,
      }),
    ),
  );
  return { boxes, off: 0, layers: across ? "across" : "down" };
}

/**
 * The children's boxes inside a place that opens at `scale`, under a heading of `head` world
 * units, or right of it (`beside`); null when they lack room there.
 */
function fill(
  rect: Rect,
  children: NodeSummary[],
  scale: number,
  head: number,
  pad: number,
  beside: boolean,
  aspect: number,
): Filled | null {
  const area: Rect = beside
    ? { x: rect.x + head, y: rect.y + pad, w: rect.w - head - pad, h: rect.h - 2 * pad }
    : { x: rect.x + pad, y: rect.y + head, w: rect.w - 2 * pad, h: rect.h - head - pad };
  if (area.w <= 0 || area.h <= 0) return null;
  if (children.length > 1 && children.every((child) => child.layer !== undefined))
    return stack(area, layersOf(children), LAYER_GAP / scale, {
      w: Math.max(MIN_LAYER.w, roomForNames(children, 1)) / scale,
      h: MIN_LAYER.h / scale,
    });
  const gap = GAP / scale;
  const least = {
    w: Math.max(MIN_CHILD.w, roomForNames(children, 2)) / scale,
    h: MIN_CHILD.h / scale,
  };
  const cell = gridCells(children.length, area, gap, least, aspect);
  if (cell === null) return null;
  const boxes = new Map(
    children.map((child, index) => [
      child.id,
      {
        x: area.x + (index % cell.columns) * (cell.w + gap),
        y: area.y + Math.floor(index / cell.columns) * (cell.h + gap),
        w: cell.w,
        h: cell.h,
      },
    ]),
  );
  return { boxes, off: cell.off };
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
    // Text reads best on a wide card; a place that holds others needs height for them.
    const aspect = children.some((child) => byParent.has(child.id)) ? DEEP_CARD : CARD;
    const beside = rect.w / rect.h > FLAT;
    const head = beside ? BESIDE : frame.head;
    const pad = beside ? (depth === 0 ? FLAT_PAD.region : FLAT_PAD.inner) : frame.pad;
    const fillAt = (scale: number) =>
      fill(rect, children, scale, head / scale, pad / scale, beside, aspect);
    let scale = Math.max(seenAt * 1.15, OPENS_AT * fitScale(rect, view));
    let filled = fillAt(scale);
    while (filled === null) {
      scale *= 1.03;
      filled = fillAt(scale);
    }
    for (
      let later = scale * 1.03;
      filled.off > BETTER && later <= OPENS_BY * fitScale(rect, view);
    ) {
      const other = fillAt(later);
      if (other && other.off < filled.off - BETTER) [filled, scale] = [other, later];
      later *= 1.03;
    }
    place.opensAt = scale;
    place.head = head / scale;
    place.beside = beside;
    place.pad = pad / scale;
    place.layers = filled.layers;
    for (const child of children) add(child, filled.boxes.get(child.id)!, depth + 1, scale);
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
  return place.opensAt === Infinity ? fit : Math.max(fit, place.opensAt * 1.01);
}

/** A place and everything that holds it, the region first. */
export function pathTo(layout: MapLayout, id: string): string[] {
  const chain: string[] = [];
  for (let at: string | null = id; at !== null; at = layout.places.get(at)?.parent ?? null)
    chain.unshift(at);
  return chain;
}
