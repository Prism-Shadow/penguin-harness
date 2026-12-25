/**
 * Where everything in the drawing stands, in pixels: one plan for wide screens, the same for every
 * route, and for a phone a column that holds only what the route uses. Left to right: where a task
 * comes from, the computer with the Agent's circle, the model. No line crosses another.
 */
import type { Point } from "../../../lib/map/lines";
import { boxesOf } from "../../../lib/map/runs";
import type { RunBox, RunLine, RunRoute } from "../../../lib/map/runs";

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
}

export interface Plan {
  width: number;
  height: number;
  /** The middle of the Agent's circle. */
  agent: Point;
  computer: Rect;
  boxes: Partial<Record<RunBox, Rect>>;
  lines: Partial<Record<RunLine, Way>>;
}

/** Of the Agent's circle. */
export const RADIUS = 104;

const box = (x: number, y: number, width: number, height = 60): Rect => ({ x, y, width, height });

/** Where a level line, `off` below the middle, meets the circle on its left or right. */
const beside = ({ x, y }: Point, off: number, side: -1 | 1): Point => ({
  x: x + side * Math.sqrt(RADIUS ** 2 - off ** 2),
  y: y + off,
});
/** The same for an upright line, `off` to the right of the middle, above or below. */
const over = ({ x, y }: Point, off: number, side: -1 | 1): Point => ({
  x: x + off,
  y: y + side * Math.sqrt(RADIUS ** 2 - off ** 2),
});

export const WIDE: Plan = (() => {
  const agent = { x: 368, y: 160 };
  const computer = box(252, 0, 398, 280);
  const page = box(0, 93, 184);
  const chat = box(0, 200, 184);
  const clock = box(504, 196, 132);
  const model = box(718, 90, 128);
  /** In the gap between the computer and what stands beside it. */
  const left = (page.width + computer.x) / 2;
  const right = (computer.x + computer.width + model.x) / 2;
  const level = (from: Rect, off: number, side: -1 | 1): Point[] => [
    { x: side < 0 ? from.x + from.width : from.x, y: agent.y + off },
    beside(agent, off, side),
  ];
  return {
    width: 846,
    height: 280,
    agent,
    computer,
    boxes: { page, chat, clock, model },
    lines: {
      "page>agent": { points: level(page, -50, -1) },
      "agent>page": {
        points: level(page, -24, -1).reverse(),
        number: { x: left, y: agent.y - 24 },
      },
      "chat>agent": { points: level(chat, 58, -1) },
      "agent>chat": {
        points: level(chat, 82, -1).reverse(),
        number: { x: left, y: agent.y + 82 },
      },
      "clock>agent": { points: level(clock, 66, 1) },
      "model=agent": { points: level(model, -40, 1), number: { x: right, y: agent.y - 40 } },
    },
  };
})();

/** From above: the model, the computer, and below it whoever it works for. */
export function narrowPlan(route: RunRoute): Plan {
  const [width, agent] = [328, { x: 164, y: 250 }];
  const top = 96;
  const foot = agent.y + RADIUS;
  const uses = boxesOf(route);
  const upright = (from: Rect, off: number): Point[] => [
    { x: agent.x + off, y: from.y },
    over(agent, off, 1),
  ];
  const model = box(60, 0, 208, 52);
  // Right of the middle: the computer's name stands at the left.
  const above: Way = {
    points: [{ x: agent.x + 60, y: model.height }, over(agent, 60, -1)],
    number: { x: agent.x + 60, y: (model.height + top) / 2 },
  };
  const clock = box(12, foot + 36, 148, 56);
  const bottom = (uses.has("clock") ? clock.y + clock.height : foot) + 16;
  const below = (x: number, across: number) => box(x, bottom + 48, across, 56);
  const plan = (boxes: Plan["boxes"], lines: Plan["lines"]): Plan => ({
    width,
    height: bottom + 48 + 56,
    agent,
    computer: box(0, top, width, bottom - top),
    boxes: { model, ...boxes },
    lines: { "model=agent": above, ...lines },
  });
  const back = (from: Rect, off: number): Way => ({
    points: upright(from, off).reverse(),
    number: { x: agent.x + off, y: (bottom + from.y) / 2 },
  });
  if (uses.has("clock")) {
    const page = below(168, 148);
    return plan(
      { clock, page },
      { "clock>agent": { points: upright(clock, -34) }, "agent>page": back(page, 50) },
    );
  }
  const from = below(agent.x - 100, 200);
  return uses.has("page")
    ? plan(
        { page: from },
        { "page>agent": { points: upright(from, -16) }, "agent>page": back(from, 16) },
      )
    : plan(
        { chat: from },
        { "chat>agent": { points: upright(from, -16) }, "agent>chat": back(from, 16) },
      );
}
