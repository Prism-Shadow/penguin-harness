/**
 * The map's lanes: where a line between two places may run without crossing a word. There are two
 * kinds. The borders between the rows of regions, which are ruled anyway; and in each row the
 * ways through it: between two regions, and beside every group of the capabilities, in the gap
 * that holds nothing. A line leaves a capability on the side of its group's gap, never between
 * it and its neighbour.
 */
import type { Rect } from "./geometry";
import type { MapLayout, Place } from "./layout";

export interface Line {
  d: string;
  /** Where it arrives, in world units. */
  end: { x: number; y: number };
}

interface Post {
  rect: Rect;
  /** The row of regions it lies in, from the top. */
  row: number;
  /** A capability: the lane beside it. */
  lane?: number;
}

/** How far a line over the border of two neighbours reaches into each, in px. */
const INTO = 7;
const STUB = 4;
/** What a line that turns keeps from a region's corners, in px. */
const CORNER = 28;
/** The way along the edge of the sheet, in px from it. */
const EDGE = 8;

/** A line between two places: regions, or capabilities. null for any other, or for one place. */
export function lineBetween(from: string, to: string, layout: MapLayout, z: number): Line | null {
  if (from === to) return null;
  const px = (value: number) => value / z;
  const rows = rowsOf(layout);
  const a = postOf(from, layout, rows);
  const b = postOf(to, layout, rows);
  if (a === null || b === null) return null;
  const path = new Path(px(8));
  const { w, h } = layout.size;

  const lanesIn = (row: number): number[] => {
    const { places } = layout;
    if (rows[row]!.id !== "capabilities") {
      const inner = h > w ? [] : rows[row]!.regions.slice(1).map(({ rect }) => rect.x);
      return [px(EDGE), ...inner, w - px(EDGE)];
    }
    const { children, rect } = places.get("capabilities")!;
    const groups = children
      .map((id) => places.get(id)!.rect)
      .filter((g, _, [first]) => g.y === first!.y);
    const lanes = [(rect.x + groups[0]!.x) / 2];
    groups.forEach((group, index) => {
      const right = groups[index + 1]?.x ?? rect.x + rect.w;
      lanes.push((group.x + group.w + right) / 2);
    });
    return lanes;
  };
  const nearest = (lanes: readonly number[], x: number) =>
    lanes.reduce((best, lane) => (Math.abs(lane - x) < Math.abs(best - x) ? lane : best));
  /** Where a line at `x` enters or leaves a region: straight on, unless that is at its corner. */
  const door = ({ rect }: Post, x: number) => {
    if (x >= rect.x + px(5) && x <= rect.x + rect.w - px(5)) return x;
    const inset = Math.min(px(CORNER), rect.w / 2);
    return Math.min(Math.max(x, rect.x + inset), rect.x + rect.w - inset);
  };
  const middle = ({ rect }: Post) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
  const side = ({ rect, lane }: Post) => (lane! < rect.x ? rect.x : rect.x + rect.w);
  const arrive = (x: number): Line => {
    const at = middle(b);
    path.to(x, at.y).to(side(b), at.y);
    return { d: path.toString(), end: { x: side(b), y: at.y } };
  };

  if (a.row === b.row && a.lane === undefined) {
    // Two regions of one row: over the border they share, or along the row's own border.
    const right = b.rect.x > a.rect.x;
    const border = right ? b.rect.x : a.rect.x;
    const next = right ? a.rect.x + a.rect.w : b.rect.x + b.rect.w;
    if (Math.abs(border - next) < px(1)) {
      const sign = right ? 1 : -1;
      const y = middle(a).y;
      const end = { x: border + sign * px(INTO), y };
      return { d: `M${border - sign * px(INTO)} ${y}H${end.x}`, end };
    }
    const up = a.row > 0;
    const y = up ? a.rect.y : a.rect.y + a.rect.h;
    const x0 = door(a, nearestEdge(a.rect, middle(b).x, px(CORNER)));
    const x1 = door(b, nearestEdge(b.rect, x0, px(CORNER)));
    path.to(x0, y).to(x1, y);
    return { d: path.toString(), end: { x: x1, y } };
  }

  const aim = b.lane;
  let x = Number.NaN;
  if (a.lane !== undefined) {
    x = a.lane;
    path.to(side(a), middle(a).y).to(x, middle(a).y, true);
    if (a.row === b.row) {
      if (Math.abs(aim! - x) > px(1)) {
        const y = corridor(a.rect, b.rect, layout);
        path.to(x, y).to(aim!, y);
      }
      return arrive(aim!);
    }
  }
  const sign = b.row > a.row ? 1 : -1;
  const borderOf = (row: number) => {
    const { rect } = rows[row]!.regions[0]!;
    return sign > 0 ? rect.y + rect.h : rect.y;
  };
  for (let row = a.row; row !== b.row; row += sign) {
    const y = borderOf(row);
    const next = row + sign;
    const goal =
      next === b.row
        ? (aim ?? door(b, Number.isNaN(x) ? nearestEdge(b.rect, middle(a).x, px(CORNER)) : x))
        : nearest(lanesIn(next), Number.isNaN(x) ? (aim ?? middle(b).x) : x);
    if (Number.isNaN(x)) {
      x = door(a, goal);
      path.to(x, y);
    } else if (Math.abs(goal - x) > px(1)) path.to(x, y);
    if (Math.abs(goal - x) > px(1)) path.to(goal, y);
    x = goal;
  }
  if (b.lane !== undefined) return arrive(x);
  const y = borderOf(b.row - sign);
  // One right over the other, and nothing to turn for.
  if (a.lane === undefined && Math.abs(b.row - a.row) === 1 && Math.abs(x - door(a, x)) < px(1))
    return { d: `M${x} ${y - sign * px(STUB)}V${y + sign * px(STUB)}`, end: { x, y } };
  path.to(x, y);
  return { d: path.toString(), end: { x, y } };
}

/** The point of a box's width nearest to `x`, clear of its corners. */
function nearestEdge(rect: Rect, x: number, corner: number): number {
  const inset = Math.min(corner, rect.w / 2);
  return Math.min(Math.max(x, rect.x + inset), rect.x + rect.w - inset);
}

/** The gap between two rows of capabilities that a line from `a` to `b` runs along. */
function corridor(a: Rect, b: Rect, layout: MapLayout): number {
  const { places } = layout;
  const bottoms = places
    .get("capabilities")!
    .children.flatMap((group) => places.get(group)!.children)
    .map((id) => places.get(id)!.rect);
  const low = Math.min(a.y, b.y);
  const top = bottoms.find((rect) => rect.y === low)!;
  const below = bottoms.map((rect) => rect.y).filter((y) => y > low + top.h);
  return below.length > 0 ? (low + top.h + Math.min(...below)) / 2 : low + top.h;
}

function rowsOf(layout: MapLayout): { id: string; regions: Place[] }[] {
  const rows = new Map<number, Place[]>();
  for (const place of layout.places.values())
    if (place.depth === 0) rows.set(place.rect.y, [...(rows.get(place.rect.y) ?? []), place]);
  return [...rows.entries()]
    .sort(([a], [b]) => a - b)
    .map(([, regions]) => regions.sort((a, b) => a.rect.x - b.rect.x))
    .map((regions) => ({ id: regions[0]!.id, regions }));
}

function postOf(id: string, layout: MapLayout, rows: { regions: Place[] }[]): Post | null {
  const place = layout.places.get(id);
  if (!place || id === "capabilities") return null;
  if (place.depth === 0)
    return { rect: place.rect, row: rows.findIndex(({ regions }) => regions.includes(place)) };
  const group = place.depth === 2 ? layout.places.get(place.parent!)! : undefined;
  if (group?.parent !== "capabilities") return null;
  const { rect: outer, children } = layout.places.get("capabilities")!;
  const left = place.rect.x + place.rect.w / 2 < group.rect.x + group.rect.w / 2;
  const others = children.map((other) => layout.places.get(other)!.rect);
  const lane = left
    ? (group.rect.x +
        Math.max(outer.x, ...others.map((g) => g.x + g.w).filter((x) => x <= group.rect.x))) /
      2
    : (group.rect.x +
        group.rect.w +
        Math.min(
          outer.x + outer.w,
          ...others.map((g) => g.x).filter((x) => x >= group.rect.x + group.rect.w),
        )) /
      2;
  const row = rows.findIndex(({ regions }) => regions.some((one) => one.id === "capabilities"));
  return { rect: place.rect, row, lane };
}

/** A path of straight runs whose corners are rounded by up to `radius`. */
class Path {
  private points: [x: number, y: number, sharp: boolean][] = [];
  constructor(private radius: number) {}
  /** `sharp`: the ways up and down part here, and two round corners would leave a notch. */
  to(x: number, y: number, sharp = false): this {
    this.points.push([x, y, sharp]);
    return this;
  }
  toString(): string {
    const n = (value: number) => Math.round(value * 100) / 100;
    return this.points
      .map(([x, y, sharp], index, all) => {
        const before = all[index - 1];
        const after = all[index + 1];
        if (!before) return `M${n(x)} ${n(y)}`;
        if (!after || sharp) return `L${n(x)} ${n(y)}`;
        const near = ([px, py]: readonly [number, number, boolean]): [number, number] => {
          const length = Math.hypot(px - x, py - y);
          const k = length === 0 ? 0 : Math.min(this.radius, length / 2) / length;
          return [x + (px - x) * k, y + (py - y) * k];
        };
        const [ax, ay] = near(before);
        const [bx, by] = near(after);
        return `L${n(ax)} ${n(ay)}Q${n(x)} ${n(y)} ${n(bx)} ${n(by)}`;
      })
      .join("");
  }
}
