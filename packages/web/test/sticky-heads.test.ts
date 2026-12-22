// @vitest-environment jsdom
/**
 * The session list's pinned heads over the window material (session-list/sticky-heads.tsx). The
 * page is laid out by hand: every box's rectangle is given, as jsdom lays nothing out.
 *
 * - Given the material is on, what a pinned head covers is cut off at the head's lower edge, since
 *   the head has no fill to hide it: the rows of its own group, and under the list's heading the
 *   folder row the group pushes out.
 * - Given the list is back at its top, or the material goes, nothing is cut.
 * - Given an opaque theme, nothing is ever cut: the head's own fill hides the rows.
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StickyHeads } from "../../../library/session/src/web/session-list/sticky-heads";
import { mount, run, unmountAll } from "./helpers/dom";

const root = () => document.documentElement;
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
        createElement(StickyHeads),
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
    Object.defineProperty(part("scroller"), "scrollTop", { value: y, configurable: true });
    part("scroller").dispatchEvent(new Event("scroll"));
    await new Promise((done) => setTimeout(done, 40));
  });
}
const cut = (name: string) => /^inset\(([\d.]+)px/.exec(part(name).style.clipPath)?.[1] ?? null;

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
  root().removeAttribute("data-vibrancy");
  vi.restoreAllMocks();
});

describe("a pinned head over the window material", () => {
  it("cuts the rows under it off at its lower edge", async () => {
    root().setAttribute("data-vibrancy", "");
    await list();
    await scrollTo(50);
    // The rows start at 10, the folder's row is pinned at 32 to 60.
    expect(cut("rows")).toBe("50");
    // The folders start at -18, the heading ends at 32.
    expect(cut("groups")).toBe("50");
    await scrollTo(290);
    // The folder's row is pushed out by its group's end, and takes the last rows with it.
    expect(cut("rows")).toBe("280");
    expect(cut("groups")).toBe("290");
  });

  it("cuts nothing at the top of the list, or once the material goes", async () => {
    root().setAttribute("data-vibrancy", "");
    await list();
    await scrollTo(50);
    await scrollTo(0);
    expect([cut("rows"), cut("groups")]).toEqual([null, null]);
    await scrollTo(50);
    expect(cut("rows")).toBe("50");
    await run(async () => {
      root().removeAttribute("data-vibrancy");
      await new Promise((done) => setTimeout(done, 40));
    });
    expect([cut("rows"), cut("groups")]).toEqual([null, null]);
  });

  it("cuts nothing in an opaque theme, and still draws the rule under the lowest head", async () => {
    await list();
    await scrollTo(50);
    expect([cut("rows"), cut("groups")]).toEqual([null, null]);
    expect(part("folder").hasAttribute("data-stuck-edge")).toBe(true);
    expect(part("heading").hasAttribute("data-stuck-edge")).toBe(false);
  });
});
