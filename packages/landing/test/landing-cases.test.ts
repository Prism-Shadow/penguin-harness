/**
 * The home page's cases: one is chosen, the rest wait behind their tabs.
 *
 * - Given a case's steps, when its clock walks them, then every beat of the work goes from waiting
 *   to working to done in the order it is told in, and the finished picture is where it stays.
 * - Given the tab that holds the focus, when an arrow key, Home or End is pressed, then the next,
 *   previous, first or last case is chosen, the ends joined; any other key is left to the page.
 * - Given either language, when the section is rendered, then there is one tab and one panel per
 *   case, each tab names its panel, the first case is the chosen one, and every beat a picture
 *   plays has its words.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SiteLocaleProvider } from "@prismshadow/penguin-ui/site";
import { describe, expect, it, vi } from "vitest";
import { finishedStep, stepMs } from "../src/components/product-window/playback";
import { CASES } from "../src/sections/cases/cases";
import { Cases } from "../src/sections/cases/index";
import { beatState, tabForKey } from "../src/sections/cases/play";

const STEPS = [
  { beat: 0, ms: 100 },
  { beat: 1, ms: 200 },
  { beat: 1, ms: 300 },
];

describe("a case's clock", () => {
  it("walks each beat from waiting to done, then stays on the finished picture", () => {
    const seen: string[] = [];
    let step = 0;
    for (;;) {
      seen.push([0, 1].map((beat) => beatState(STEPS, step, beat)).join(" "));
      if (stepMs(STEPS, step) === null) break;
      step += 1;
    }
    expect(step).toBe(finishedStep(STEPS));
    expect(seen).toEqual([
      "waiting waiting",
      "working waiting",
      "done working",
      "done working",
      "done done",
    ]);
  });
});

describe("the tabs' keys", () => {
  it("moves to the neighbour, joins the ends, and leaves other keys alone", () => {
    expect(tabForKey("ArrowRight", 1, 5)).toBe(2);
    expect(tabForKey("ArrowRight", 4, 5)).toBe(0);
    expect(tabForKey("ArrowLeft", 0, 5)).toBe(4);
    expect(tabForKey("Home", 3, 5)).toBe(0);
    expect(tabForKey("End", 1, 5)).toBe(4);
    expect(tabForKey("ArrowDown", 1, 5)).toBeNull();
    expect(tabForKey("Tab", 1, 5)).toBeNull();
  });
});

describe.each(["zh", "en"] as const)("the section in %s", (locale) => {
  vi.stubGlobal("localStorage", { getItem: () => locale });
  const html = renderToStaticMarkup(
    createElement(SiteLocaleProvider, { onLocale: () => {}, children: createElement(Cases) }),
  );
  vi.unstubAllGlobals();
  const tags = (role: string) => html.match(new RegExp(`<[a-z]+[^>]*role="${role}"[^>]*>`, "g"))!;
  const attribute = (tag: string, name: string) => new RegExp(` ${name}="([^"]*)"`).exec(tag)?.[1];

  it("has a tab for every panel, the first one chosen", () => {
    const tabs = tags("tab");
    const panels = tags("tabpanel");
    expect(tabs).toHaveLength(CASES.length);
    expect(tabs.map((tab) => attribute(tab, "aria-controls"))).toEqual(
      panels.map((panel) => attribute(panel, "id")),
    );
    expect(tabs.map((tab) => attribute(tab, "aria-selected"))).toEqual(
      CASES.map((_, i) => String(i === 0)),
    );
    expect(tabs.map((tab) => attribute(tab, "tabindex"))).toEqual(
      CASES.map((_, i) => (i === 0 ? "0" : "-1")),
    );
  });

  it("has words for every beat a picture plays, and plays every beat it tells", () => {
    const told = html
      .split('class="cases-beats"')
      .slice(1)
      .map((list) => list.slice(0, list.indexOf("</ol>")).split("<li").length - 1);
    expect(told).toEqual(CASES.map(({ steps }) => new Set(steps.map(({ beat }) => beat)).size));
  });
});
