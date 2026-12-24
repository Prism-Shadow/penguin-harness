/** What the drawing of how it runs keeps strong, and where its lines go. */
import { describe, expect, it } from "vitest";
import { headAt, lineBetween, middleOf } from "../src/lib/map/lines";
import {
  RUN_LINES,
  RUN_ROUTES,
  focusOnRoute,
  focusOnSelected,
  focusOnStep,
} from "../src/lib/map/runs";
import type { BoxId, RunFocus } from "../src/lib/map/runs";

const routeOf = (id: string) => focusOnRoute(RUN_ROUTES.find((route) => route.id === id)!);
const linesOf = (focus: RunFocus) => RUN_LINES.filter(({ key }) => focus.lines.has(key));

describe("a route", () => {
  it("takes a Feishu message to a remote machine and back without your computer", () => {
    const { boxes } = routeOf("chat-remote");
    expect([...boxes].filter((box) => box === "ways" || box.endsWith("@here"))).toEqual([]);
    for (const box of ["app", "platform", "server@there", "tools@there"] as const)
      expect(boxes).toContain(box);
  });

  it("goes through your server to a remote machine, and leaves the work there", () => {
    const { boxes } = routeOf("remote");
    expect([...boxes].filter((box) => box.endsWith("@here"))).toEqual(["server@here"]);
    expect(boxes).toContain("tools@there");
  });

  it.each(RUN_ROUTES.map(({ id }) => id))("%s can be followed without a gap", (id) => {
    // The Session holds the boxes of its loop: reaching it is reaching them.
    const held = (box: BoxId) => box.replace("session@", "context@");
    const lines = linesOf(routeOf(id)).map(({ from, to }) => [held(from), held(to)] as const);
    const reached = new Set([lines[0]![0]]);
    for (let pass = 0; pass < lines.length; pass++)
      for (const [from, to] of lines)
        if (reached.has(from) || reached.has(to)) reached.add(from).add(to);
    expect(reached).toEqual(new Set(lines.flat()));
  });
});

describe("something chosen", () => {
  it("marks an arrow on both computers, for both run the same server", () => {
    expect(linesOf(focusOnStep("request")).map(({ from }) => from)).toEqual([
      "context@here",
      "context@there",
    ]);
  });

  it("shows a capability of another part of the page where it takes part", () => {
    expect(focusOnSelected("capabilities/machines/sessions")!.steps).toEqual(new Set(["forward"]));
  });

  it("leaves the drawing as it is for a place it does not know", () => {
    expect(focusOnSelected("libraries/toolchain")).toBeNull();
  });
});

describe("a line", () => {
  const left = { left: 0, top: 0, right: 100, bottom: 40 };
  const right = { left: 200, top: 10, right: 300, bottom: 70 };

  it("runs straight between facing sides, at the height asked for", () => {
    const [side, facing] = [{ side: "right" } as const, { side: "left" } as const];
    expect(lineBetween(left, side, right, facing)).toEqual([
      { x: 100, y: 20 },
      { x: 200, y: 20 },
    ]);
    expect(lineBetween(left, side, right, facing, "to")[0]).toEqual({ x: 100, y: 40 });
  });

  it("turns once between other sides, and carries its number on the longer stretch", () => {
    const points = lineBetween(left, { side: "right" }, right, { side: "top" });
    expect(points).toEqual([
      { x: 100, y: 20 },
      { x: 250, y: 20 },
      { x: 250, y: 10 },
    ]);
    expect(middleOf(points)).toEqual({ x: 175, y: 20 });
  });

  it("has its head outside the box it reaches", () => {
    expect(headAt({ x: 200, y: 20 }, "left")).toMatch(/^M200 20L194 /);
  });
});
