/** @vitest-environment jsdom */
/**
 * Plugin, Skill and hook package icons as the rows and cards draw them: an image the server
 * serves by URL, never markup in the page.
 *
 * - Given a skill's PNG icon, when its tile is drawn, then the tile shows that image as an `<img>`
 *   and no glyph.
 * - Given a monochrome SVG icon (`tint`), when it is drawn, then it is a mask of that image
 *   filled with the text colour, and no image is shown as itself.
 * - Given an icon whose image does not load, then the kind's glyph is drawn in its place; given
 *   no icon, the glyph is drawn from the start.
 * - Given one of our plugins, when its tile is drawn, then it is our artwork on the app tile and
 *   its own image is never asked for; given a third party's plugin, a monochrome SVG is masked
 *   on the default app tile, and a PNG or an icon that does not load gives the default app icon.
 * - Given an icon whose SVG carries an `onload` script, when its tile is drawn, then the SVG is
 *   only ever a URL the page asks for: no element in the document carries the handler, and no SVG
 *   element is created from it, so there is nothing for the browser to run.
 */
import { act, createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_APP_ART, ICONS, pluginArtOf } from "@prismshadow/penguin-ui";
import type { IconRef } from "@prismshadow/penguin-server/api";
import { SkillIcon, SkillTile } from "@prismshadow/penguin-library-agent/web/skills";
import { BOOK_ICON } from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

afterEach(unmountAll);

const PNG: IconRef = { url: "/api/plugins/photo/icon?rev=1a2b3c4d5e6f", tint: false };
const LINE: IconRef = { url: "/api/plugins/goal/icon?rev=0f1e2d3c4b5a", tint: true };

/** The mask image an element is drawn through ("" when none). */
const maskOf = (el: HTMLElement): string => String(el.style.maskImage ?? "");

/** The elements of the tile that show something: an image drawn as itself, a mask, a glyph. */
function drawn(container: HTMLElement) {
  const images = [...container.querySelectorAll("img")].filter((img) => !img.hidden);
  const masks = [...container.querySelectorAll<HTMLElement>("span")].filter((el) =>
    maskOf(el).includes("url("),
  );
  const glyph = container.querySelector(`path[d="${BOOK_ICON}"]`);
  return { images, masks, glyph };
}

async function failToLoad(container: HTMLElement): Promise<void> {
  await act(async () => {
    for (const img of container.querySelectorAll("img")) img.dispatchEvent(new Event("error"));
  });
}

describe("an icon", () => {
  it("draws a PNG as an image at its URL, and no glyph", async () => {
    const { container } = await mount(h(SkillTile, { icon: PNG, name: "photo" }));
    const { images, masks, glyph } = drawn(container);
    expect(images.map((img) => img.getAttribute("src"))).toEqual([PNG.url]);
    expect(masks).toEqual([]);
    expect(glyph).toBeNull();
  });

  it("draws a monochrome SVG as a mask in the text colour, not as an image of its own", async () => {
    const { container } = await mount(h(SkillTile, { icon: LINE, name: "goal" }));
    const { images, masks, glyph } = drawn(container);
    expect(images).toEqual([]);
    expect(masks).toHaveLength(1);
    expect(maskOf(masks[0]!)).toContain(LINE.url);
    expect(masks[0]!.style.backgroundColor.toLowerCase()).toBe("currentcolor");
    expect(glyph).toBeNull();
  });

  it.each([
    ["a PNG", PNG],
    ["a monochrome SVG", LINE],
  ])("falls back to the kind's glyph when %s does not load", async (_label, icon) => {
    const { container } = await mount(h(SkillTile, { icon, name: "broken" }));
    await failToLoad(container);
    const { images, masks, glyph } = drawn(container);
    expect(images).toEqual([]);
    expect(masks).toEqual([]);
    expect(glyph).not.toBeNull();
  });

  it("draws the kind's glyph when there is no icon", async () => {
    const { container } = await mount(h(SkillIcon, {}));
    expect(drawn(container).glyph).not.toBeNull();
    expect(container.querySelector("img")).toBeNull();
  });

  it("draws our plugin's artwork on the app tile, never its own image", async () => {
    const { container } = await mount(
      h(SkillTile, { icon: PNG, name: "@penguinharness/goal", fallback: ICONS.puzzle }),
    );
    const tile = container.querySelector("[data-app-tile]")!;
    const paths = [...tile.querySelectorAll("[data-app-art] path")].map((el) =>
      el.getAttribute("d"),
    );
    expect(paths).toEqual(pluginArtOf("goal")!.layers.map((layer) => layer.d));
    expect(container.querySelector("img")).toBeNull();
  });

  it("draws a third party's monochrome plugin icon as a mask on the default app tile", async () => {
    const { container } = await mount(
      h(SkillTile, { icon: LINE, name: "@acme/notes", fallback: ICONS.puzzle }),
    );
    const tile = container.querySelector("[data-app-tile]")!;
    const masks = [...tile.querySelectorAll<HTMLElement>("span")].filter((el) =>
      maskOf(el).includes(LINE.url),
    );
    expect(masks).toHaveLength(1);
    expect([...container.querySelectorAll("img")].filter((img) => !img.hidden)).toEqual([]);
  });

  it.each([
    ["a coloured picture", PNG, false],
    ["a monochrome SVG that does not load", LINE, true],
  ])("gives a third party's plugin with %s the default app icon", async (_label, icon, fail) => {
    const { container } = await mount(
      h(SkillTile, { icon, name: "@acme/photo", fallback: ICONS.puzzle }),
    );
    if (fail) await failToLoad(container);
    const firstBody = DEFAULT_APP_ART.layers.find((layer) => layer.role === "body")!.d;
    expect(
      container.querySelector(`[data-app-tile] [data-app-art] path[d="${firstBody}"]`),
    ).not.toBeNull();
    expect([...container.querySelectorAll("img")].filter((img) => !img.hidden)).toEqual([]);
  });

  it("never lets a script an SVG icon carries into the page", async () => {
    const payload = '<svg xmlns="http://www.w3.org/2000/svg" onload="fetch(\'/api/me\')"/>';
    const url = `data:image/svg+xml,${encodeURIComponent(payload)}`;
    const { container } = await mount(
      h("div", null, [
        h(SkillTile, { key: "as-image", icon: { url, tint: false }, name: "evil" }),
        h(SkillTile, { key: "as-mask", icon: { url, tint: true }, name: "evil" }),
      ]),
    );
    expect(document.querySelectorAll("[onload]")).toHaveLength(0);
    // No SVG element at all: neither the payload nor a glyph, since both icons are drawn.
    expect(container.querySelectorAll("svg")).toHaveLength(0);
    expect([...container.querySelectorAll("img")].map((img) => img.getAttribute("src"))).toEqual([
      url,
      url,
    ]);
  });
});
