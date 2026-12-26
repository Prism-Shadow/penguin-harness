// @vitest-environment jsdom
/**
 * The session list's pinned heads (session-list/sticky-heads.tsx). The page is laid out by hand:
 * every box's rectangle is given, as jsdom lays nothing out. What a head over the window material
 * hides is CSS, seen in e2e/sticky-heads.spec.mjs.
 *
 * - Given a scrolled list, only the lowest pinned head draws the rule over the rows.
 * - Given the list is back at its top, no head does.
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StickyHeads } from "../../../library/session/src/web/session-list/sticky-heads";
import { mount, run, unmountAll } from "./helpers/dom";

/** The scroller, its heading (32px, pinned at 0), and one folder (row 28px, pinned at 32). */
const LAYOUT = { heading: 32, row: 28, rows: 280 };

let scrollTop = 0;
const part = (name: string) => document.querySelector<HTMLElement>(`[data-part="${name}"]`)!;
/** Where each box is, with the list scrolled by `scrollTop`: what sticky positioning would give. */
function rect(name: string): { top: number; height: number } {
  const { heading, row, rows } = LAYOUT;
  const list = -scrollTop;
  const group = list + heading;
  const end = group + row + rows;
  switch (name) {
    case "scroller":
      return { top: 0, height: 200 };
    case "section":
      return { top: list, height: heading + row + rows };
    case "heading":
      return { top: Math.max(list, 0), height: heading };
    case "groups":
    case "group":
      return { top: group, height: row + rows };
    case "folder":
      return { top: Math.min(Math.max(group, heading), end - row), height: row };
    default:
      return { top: group + row, height: rows };
  }
}

const box = (name: string, props: object, ...children: unknown[]) =>
  createElement("div", { key: name, "data-part": name, ...props }, ...(children as []));

async function list() {
  await mount(
    box(
      "scroller",
      { "data-slot": "sidebar-content" },
      createElement(
        "div",
        { key: "list" },
        createElement(StickyHeads, { heldRef: { current: null } }),
        box(
          "section",
          {},
          box("heading", { "data-session-list-head": "", style: { top: "0px" } }),
          box(
            "groups",
            {},
            box(
              "group",
              {},
              box("folder", { "data-session-group-head": "", style: { top: "32px" } }),
              box("rows", {}),
            ),
          ),
        ),
      ),
    ),
  );
}

/** Scrolls the list and lets the next frame run. */
async function scrollTo(y: number) {
  scrollTop = y;
  await run(async () => {
    Object.defineProperties(part("scroller"), {
      scrollTop: { value: y, configurable: true },
      // Longer than the view, or it could not stand there.
      scrollHeight: { value: 1000, configurable: true },
    });
    part("scroller").dispatchEvent(new Event("scroll"));
    await new Promise((done) => setTimeout(done, 40));
  });
}
const isEdge = (name: string) => part(name).hasAttribute("data-stuck-edge");

beforeEach(() => {
  scrollTop = 0;
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const name = this.getAttribute("data-part");
    const { top, height } = name === null ? { top: -scrollTop, height: 0 } : rect(name);
    return { top, height, bottom: top + height, left: 0, right: 200, width: 200 } as DOMRect;
  });
});
afterEach(async () => {
  await unmountAll();
  vi.restoreAllMocks();
});

describe("the rule under the pinned heads", () => {
  it("is drawn by the lowest one, while the list is scrolled", async () => {
    await list();
    await scrollTo(50);
    expect([isEdge("heading"), isEdge("folder")]).toEqual([false, true]);
    await scrollTo(290);
    // The folder's row is pushed out by its group's end: the heading is the lowest pinned head.
    expect([isEdge("heading"), isEdge("folder")]).toEqual([true, false]);
    await scrollTo(0);
    expect([isEdge("heading"), isEdge("folder")]).toEqual([false, false]);
  });
});
