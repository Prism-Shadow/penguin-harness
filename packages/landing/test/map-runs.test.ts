/** The three routes of "how it runs": what each uses, and that its drawing leaves no gap. */
import { describe, expect, it } from "vitest";
import { RADIUS, WIDE, narrowPlan } from "../src/components/map/runs/plan";
import type { Plan, Rect } from "../src/components/map/runs/plan";
import { readAddress } from "../src/lib/map/address";
import { headAt, pathThrough } from "../src/lib/map/lines";
import type { Point } from "../src/lib/map/lines";
import {
  LOOP,
  RUN_ITEMS,
  RUN_ROUTES,
  boxesOf,
  linesOf,
  routeOf,
  runKey,
} from "../src/lib/map/runs";
import type { RunBox } from "../src/lib/map/runs";

const route = (id: string) => RUN_ROUTES.find((one) => one.id === id)!;

describe("a route", () => {
  it("takes a Feishu message in and its answer back, and never the page", () => {
    expect(linesOf(route("chat"))).toEqual(new Set(["chat>agent", "agent>chat", "model=agent"]));
    expect(boxesOf(route("chat"))).toEqual(new Set(["chat", "model"]));
  });

  it("starts at the schedule and ends on the page", () => {
    expect(boxesOf(route("clock"))).toEqual(new Set(["clock", "page", "model"]));
  });

  it.each(RUN_ROUTES)("$id goes round the loop once, in order, in four or five steps", (one) => {
    const stations = one.steps.map(({ id }) => id).filter((id) => LOOP.some((name) => name === id));
    expect(stations).toEqual([...LOOP]);
    expect(one.steps.length).toBeGreaterThanOrEqual(4);
    expect(one.steps.length).toBeLessThanOrEqual(5);
  });

  it("is found again by the address of one of its steps", () => {
    expect(routeOf(runKey("chat", "act"))).toBe(route("chat"));
    expect(routeOf("capabilities/chat")).toBeUndefined();
    expect(RUN_ITEMS[runKey("clock", "plan")]!.places).toContain("capabilities/trigger");
  });

  it.each([
    ["remote/send", "page/send"],
    ["remote/forward", "page/send"],
    ["remote/act", "page/act"],
    ["chat-remote/fetch", "chat/write"],
    ["chat-remote/answer", "chat/answer"],
    ["chat/fetch", "chat/write"],
    ["clock/clock", "clock/plan"],
  ])("once told as %s is found as %s", (then, now) => {
    const { at } = readAddress("/map/", `?at=runs:${then}`);
    expect(at).toBe(`runs:${now}`);
    expect(RUN_ITEMS).toHaveProperty([at!]);
  });
});

/** How far a point is from the edge of a box or circle. */
const fromRect = ({ x, y }: Point, rect: Rect) => {
  const outside = Math.hypot(
    Math.max(rect.x - x, 0, x - rect.x - rect.width),
    Math.max(rect.y - y, 0, y - rect.y - rect.height),
  );
  const inside = Math.min(
    x - rect.x,
    rect.x + rect.width - x,
    y - rect.y,
    rect.y + rect.height - y,
  );
  return outside || Math.max(inside, 0);
};
const fromEnd = (plan: Plan, end: string, point: Point) => {
  const { x, y } = plan.agent;
  return end === "agent"
    ? Math.abs(Math.hypot(point.x - x, point.y - y) - RADIUS)
    : fromRect(point, plan.boxes[end as RunBox]!);
};

const plans: [string, Plan][] = [
  ["the wide drawing", WIDE],
  ...RUN_ROUTES.map((one): [string, Plan] => [`${one.id} on a phone`, narrowPlan(one)]),
];
describe.each(plans)("%s", (_name, plan) => {
  it("has every line end at what it joins", () => {
    for (const [key, way] of Object.entries(plan.lines)) {
      const [from, to] = key.startsWith("model=") ? key.split("=") : key.split(">");
      expect(fromEnd(plan, from!, way.points[0]!)).toBeLessThan(0.01);
      expect(fromEnd(plan, to!, way.points.at(-1)!)).toBeLessThan(0.01);
    }
  });

  it("holds everything inside its edges, and no box on another", () => {
    const boxes = Object.values(plan.boxes);
    for (const { x, y, width, height } of [...boxes, plan.computer]) {
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
      expect(x + width).toBeLessThanOrEqual(plan.width);
      expect(y + height).toBeLessThanOrEqual(plan.height);
    }
    boxes.forEach((a, index) =>
      boxes.slice(index + 1).forEach((b) => {
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart).toBe(true);
      }),
    );
  });
});

it.each(RUN_ROUTES)("the drawings have a place for every number of $id", (one) => {
  for (const plan of [WIDE, narrowPlan(one)]) {
    for (const { spot } of one.steps) {
      if ("box" in spot) expect(plan.boxes).toHaveProperty(spot.box);
      if ("line" in spot) expect(plan.lines[spot.line]?.number).toBeDefined();
    }
    for (const line of linesOf(one)) expect(plan.lines).toHaveProperty([line]);
  }
});

describe("a line", () => {
  it("ends behind its head, and turns round its corners", () => {
    const [start, corner, end] = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 50 },
    ];
    const path = pathThrough([start, corner, end], { end: true });
    expect(path).toMatch(/^M0 0L88 0Q100 0 100 12L100 43$/);
    expect(headAt(end, corner)).toMatch(/^M100 50L/);
  });
});
