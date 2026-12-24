// @vitest-environment jsdom
/**
 * The folders under a list that changed glide to their new places (session-list/gliding-groups.ts),
 * those the reader sees on their way: starting, ending or passing through the view.
 */
import { afterEach, beforeEach, expect, it } from "vitest";

import { glideGroups, groupsWillMove } from "../session-list/gliding-groups";

const glided: string[] = [];
const animate = Element.prototype.animate;

/** A list whose view goes from 0 to 600, with one block per entry; `move` puts them elsewhere. */
function list(blocks: Record<string, { top: number; height: number }>) {
  document.body.innerHTML = `<div data-slot="sidebar-content"><ul data-session-group><div data-slot="collapsible-content" id="changed"><ul id="rows"></ul></div></ul></div>`;
  const view = document.querySelector<HTMLElement>('[data-slot="sidebar-content"]')!;
  const rect = (top: number, height: number) => ({ top, height, bottom: top + height }) as DOMRect;
  view.getBoundingClientRect = () => rect(0, 600);
  for (const id of Object.keys(blocks)) {
    const block = document.createElement("div");
    block.id = id;
    block.dataset.sessionGroupHead = "";
    block.getBoundingClientRect = () => rect(blocks[id]!.top, blocks[id]!.height);
    view.append(block);
  }
  return {
    rows: document.getElementById("rows")!,
    move: (by: number) => Object.values(blocks).forEach((block) => (block.top += by)),
  };
}

beforeEach(() => {
  glided.length = 0;
  Element.prototype.animate = function (this: Element, frames: unknown) {
    glided.push(`${this.id} ${(frames as { transform: string[] }).transform[0]}`);
    return { cancel: () => {} } as Animation;
  } as typeof animate;
});
afterEach(() => {
  Element.prototype.animate = animate;
  document.body.innerHTML = "";
});

it("glides what comes into the view, leaves it or passes it, and nothing far from it", () => {
  const { rows, move } = list({
    farAbove: { top: -3000, height: 200 },
    comesIn: { top: -950, height: 200 },
    tall: { top: -1900, height: 3000 },
    inView: { top: 100, height: 32 },
    leaves: { top: 560, height: 200 },
    farBelow: { top: 2000, height: 200 },
  });
  groupsWillMove(rows);
  move(900);
  glideGroups({ duration: 100 });
  expect(glided.map((line) => line.split(" ")[0])).toEqual(["comesIn", "tall", "inView", "leaves"]);
  expect(glided[0]).toBe("comesIn translateY(-900px)");
});

it("glides what goes from above the view to below it", () => {
  const { rows, move } = list({ passes: { top: -1400, height: 200 } });
  groupsWillMove(rows);
  move(2600);
  glideGroups({ duration: 100 });
  expect(glided).toEqual(["passes translateY(-2600px)"]);
});

it("glides up what comes in from below as rows above leave", () => {
  const { rows, move } = list({ below: { top: 1000, height: 32 }, far: { top: 1400, height: 32 } });
  groupsWillMove(rows);
  move(-450);
  glideGroups({ duration: 100 });
  expect(glided).toEqual(["below translateY(450px)"]);
});
