/**
 * A page that has a drawing wears it wherever it is named (packages/kit/DESIGN.md, Iconography).
 *
 * - A search result in Settings that opens Agents, Models or Machines wears that place's drawing, in
 *   the palette and in the Settings sidebar; one that stays in Settings keeps its page's icon.
 * - Two things never wear one drawing. A page of the sidebar and a panel of the dock would by having
 *   one id: Agents alone does, by the owner's word of 2026-12-24. The drawing was made for the dock's
 *   Agents panel, which shows the subagents, and the sidebar's Agents wears it too. If a second one
 *   is drawn, only one of the two changes, and the pair goes from the list below.
 */
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ResultMark } from "../../../library/setting/src/web/settings-result-mark";
import type { SearchRow } from "../../../library/setting/src/web/settings-search";
import { pageApp } from "../src/web-app/sidebar/nav-icon";
import { scanSources } from "./helpers/roots";
import { SYSTEM_APP_PAGES } from "./helpers/system-app-pages";

const SHARED = ["agents"];

/** The kinds of the panels every module contributes to the dock. */
const panels = scanSources([".ts"]).files.flatMap(({ text }) =>
  [...text.matchAll(/"DockModule\.panels": \[([\s\S]*?)\n    \],/g)].flatMap(([, list]) =>
    [...list!.matchAll(/\bkind: "([^"]+)"/g)].map(([, kind]) => kind!),
  ),
);

describe("a page's drawing", () => {
  it("is shared with a panel of the dock by Agents alone", () => {
    expect(panels).toEqual(expect.arrayContaining(["agents", "terminal", "trace", "workspace"]));
    const pages = SYSTEM_APP_PAGES.map((page) => pageApp(page.key)).filter(
      (app) => app !== undefined,
    );
    expect(pages).toContain("app-center");
    expect(pages.filter((app) => panels.includes(app))).toEqual(SHARED);
  });

  for (const line of [false, true])
    it(`is on the search result that opens it (${line ? "Settings" : "palette"})`, () => {
      const row = (outside?: string): SearchRow => ({
        id: "x",
        category: "general",
        label: () => "x",
        ...(outside === undefined ? {} : { outside }),
      });
      const mark = (outside?: string) =>
        renderToStaticMarkup(h(ResultMark, { row: row(outside), line }));
      expect(mark("/agents")).toMatch(/agents\.svg/);
      expect(mark("/models")).toMatch(/models\.svg/);
      expect(mark("/machines")).toMatch(/machines\.svg/);
      expect(mark("?projectSettings=general")).not.toContain("<img");
      expect(mark()).not.toContain("<img");
    });
});
