/**
 * Where everything in the drawing stands, in pixels: one plan for wide screens, the same for every
 * route, and for a phone a column that holds only what the route uses. Two circles, the page
 * between them, the model above and the chat app below, so that no line crosses another.
 */
import type { Point } from "../../../lib/map/lines";
import { boxesOf, linesOf } from "../../../lib/map/runs";
import type { Computer, RunBox, RunLine, RunRoute } from "../../../lib/map/runs";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Way {
  points: readonly Point[];
  /** Where its number stands. */
  number?: Point;
  /** Where the words about the connection stand. */
  words?: Point;
}

export interface Plan {
  width: number;
  height: number;
  /** The Agents' circles, by the computer they are on. */
  agents: Partial<Record<Computer, Point>>;
  radius: number;
  computers: Partial<Record<Computer, Rect>>;
  boxes: Partial<Record<RunBox, Rect>>;
  lines: Partial<Record<RunLine, Way>>;
}

const box = (x: number, y: number, width: number, height = 60): Rect => ({ x, y, width, height });

/** Where a level line at `y` meets the circle around `centre`, on its left or right. */
const edge = (centre: Point, radius: number, y: number, side: -1 | 1): Point => ({
  x: centre.x + side * Math.sqrt(radius ** 2 - (y - centre.y) ** 2),
  y,
});
/** The same for an upright line at `x`, above or below. */
const pole = (centre: Point, radius: number, x: number, side: -1 | 1): Point => ({
  x,
  y: centre.y + side * Math.sqrt(radius ** 2 - (x - centre.x) ** 2),
});

const WIDE_RADIUS = 114;
export const WIDE: Plan = (() => {
  const [here, there] = [
    { x: 138, y: 280 },
    { x: 684, y: 280 },
  ];
  const round = (centre: Point, y: number, side: -1 | 1) => edge(centre, WIDE_RADIUS, y, side);
  const model = box(314, 0, 200);
  const chat = box(314, 458, 200);
  const page = box(308, 226, 136);
  const clock = box(308, 316, 136);
  /** Beside the computer's name, which stands in the outer corner. */
  const above = (centre: Point, side: -1 | 1): Way => ({
    points: [
      { x: side < 0 ? model.x : model.x + model.width, y: 30 },
      { x: centre.x - side * 24, y: 30 },
      pole(centre, WIDE_RADIUS, centre.x - side * 24, -1),
    ],
    number: { x: (side < 0 ? model.x : model.x + model.width) + side * 72, y: 30 },
  });
  /** To and from the chat app: two lines side by side, round one corner. */
  const below = (centre: Point, side: -1 | 1) => {
    const start = side < 0 ? chat.x : chat.x + chat.width;
    const corner = (y: number, x: number): Point[] => [
      { x: start, y },
      { x, y },
      pole(centre, WIDE_RADIUS, x, 1),
    ];
    return {
      to: { points: corner(498, centre.x + side * 14), number: { x: start + side * 88, y: 498 } },
      from: {
        points: corner(474, centre.x - side * 14).reverse(),
        number: { x: start + side * 44, y: 474 },
      },
    };
  };
  const [hereChat, thereChat] = [below(here, -1), below(there, 1)];
  const [out, back] = [244, 270];
  const right = page.x + page.width;
  return {
    width: 832,
    height: 518,
    radius: WIDE_RADIUS,
    agents: { here, there },
    computers: { here: box(0, 92, 460, 322), there: box(540, 92, 292, 322) },
    boxes: { model, chat, page, clock },
    lines: {
      "model=here": above(here, -1),
      "model=there": above(there, 1),
      "page>here": { points: [{ x: page.x, y: out }, round(here, out, 1)] },
      "here>page": {
        points: [round(here, back, 1), { x: page.x, y: back }],
        number: { x: 280, y: back },
      },
      "page>there": {
        points: [{ x: right, y: out }, round(there, out, -1)],
        number: { x: 482, y: out },
        words: { x: 500, y: 214 },
      },
      "there>page": {
        points: [round(there, back, -1), { x: right, y: back }],
        number: { x: 518, y: back },
      },
      "clock>here": {
        points: [{ x: clock.x, y: 346 }, round(here, 346, 1)],
        number: { x: 272, y: 346 },
      },
      "chat>here": hereChat.to,
      "here>chat": hereChat.from,
      "chat>there": thereChat.to,
      "there>chat": thereChat.from,
    },
  };
})();

const NARROW_WIDTH = 328;
const NARROW_RADIUS = 104;
/** From above: the model, the computer that works, and below it whoever it works for. */
export function narrowPlan(route: RunRoute): Plan {
  const middle = NARROW_WIDTH / 2;
  const agent = { x: middle, y: 256 };
  const foot = agent.y + NARROW_RADIUS;
  const { on } = route;
  const uses = boxesOf(route);
  const plan: Plan = {
    width: NARROW_WIDTH,
    height: 0,
    radius: NARROW_RADIUS,
    agents: { [on]: agent },
    computers: {},
    boxes: { model: box(middle - 104, 0, 208, 56) },
    lines: {
      [`model=${on}`]: {
        points: [
          { x: middle, y: 56 },
          { x: middle, y: agent.y - NARROW_RADIUS },
        ],
        // Above the computer, not on its edge.
        number: { x: middle, y: 80 },
      },
    },
  };
  /** A box under the circle, and how its two lines run. */
  const under = (name: RunBox, rect: Rect, to: number, from: number) => {
    plan.boxes[name] = rect;
    const upright = (x: number) => [{ x, y: rect.y }, pole(agent, NARROW_RADIUS, x, 1)];
    const middleOf = (x: number) => ({ x, y: (rect.y + upright(x)[1]!.y) / 2 });
    const [there, back] = [`${name}>${on}` as RunLine, `${on}>${name}` as RunLine];
    const all = linesOf(route);
    if (all.has(there)) plan.lines[there] = { points: upright(to), number: middleOf(to) };
    if (all.has(back))
      plan.lines[back] = { points: upright(from).reverse(), number: middleOf(from) };
  };
  const inside = on === "here" && uses.has("page");
  // On a remote machine, your own computer comes below it, with its name above the page.
  const passed = on === "there" && uses.has("page");
  const top = foot + (inside ? 44 : passed ? 108 : 72);
  if (uses.has("clock")) {
    under("clock", box(12, top, 148, 56), middle - 34, 0);
    under("page", box(168, top, 148, 56), 0, middle + 34);
  } else {
    under(
      uses.has("page") ? "page" : "chat",
      box(middle - 100, top, 200, 56),
      middle - 16,
      middle + 16,
    );
  }
  const bottom = top + 56;
  plan.computers[on] = box(0, 104, NARROW_WIDTH, (inside ? bottom : foot) + 16 - 104);
  if (passed) {
    plan.computers.here = box(0, top - 52, NARROW_WIDTH, 124);
    // Between the two computers.
    for (const line of ["page>there", "there>page"] as const)
      plan.lines[line]!.number!.y = foot + 36;
    plan.lines["page>there"]!.words = { x: middle + 80, y: foot + 36 };
  }
  plan.height = uses.has("page") ? bottom + 16 : bottom;
  return plan;
}
