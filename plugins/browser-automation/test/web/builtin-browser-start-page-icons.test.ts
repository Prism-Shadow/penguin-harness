// @vitest-environment jsdom
/**
 * The start page's tiles when a site's icon cannot be had (plugins/browser-automation/src/web/
 * new-tab-page.tsx): this server answers 404 for a site it got no icon from, or the image fails
 * to load.
 *
 * - A tile whose icon does not load draws the glyph of what the site is for, on its plate, never
 *   a blank tile or a letter of its name; the other tiles keep their icons.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
// The browser reaches the app's own helpers through the plugin face; this hands them over.
import "@prismshadow/penguin-web/test/plugin-host";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { NewTabPage, START_PAGE_SITES } from "../../src/web/new-tab-page";
import { S as B } from "../../src/web/strings";

afterEach(() => unmountAll());

/** The tile of the site named `name`. */
function tile(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll("button")].find((b) => b.textContent === name);
  if (found === undefined) throw new Error(`no tile named ${name}`);
  return found;
}

describe("a start page site with no icon to be had", () => {
  it("draws the glyph of what the site is for, and leaves the other tiles their icons", async () => {
    await mount(h(NewTabPage, { onOpen: () => undefined }));
    const [failing, ...others] = START_PAGE_SITES;
    const name = (site: (typeof START_PAGE_SITES)[number]) =>
      B.builtinBrowser.startPage.sites[site.id];

    const icon = tile(name(failing!)).querySelector("img")!;
    expect(icon.getAttribute("src")).toBe(`/api/builtin-browser/site-icons/${failing!.id}`);
    await act(async () => {
      icon.dispatchEvent(new Event("error"));
    });

    const glyph = tile(name(failing!)).querySelector("[data-site-glyph]");
    expect(glyph).not.toBeNull();
    const drawing = document.createElement("div");
    drawing.innerHTML = renderToStaticMarkup(h(failing!.glyph));
    expect(glyph!.innerHTML).toBe(drawing.firstElementChild!.innerHTML);
    expect(tile(name(failing!)).querySelector("img")).toBeNull();
    for (const site of others) {
      expect(tile(name(site)).querySelector("img")).not.toBeNull();
    }
  });
});
