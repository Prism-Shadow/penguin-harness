// @vitest-environment jsdom
/**
 * A cover on a live page (src/components/showcase/cover.tsx): every subject wears the same calm
 * cover, its icon on a tile in the middle of one field. jsdom loads no image, so the suite plays
 * the browser's `error` event on a picture icon itself.
 *
 * - A line icon (a monochrome SVG) is drawn on the tile in the ink around it; nothing else is
 *   drawn on the field: no picture, no mark, no hue.
 * - A picture icon fills the tile.
 * - Without an icon, or once a picture icon fails to load, the plugin glyph stands on the tile.
 * - Two subjects' covers differ only in their icons.
 * - A subject that opts into a screenshot cover wears the screenshot filling the frame, in place
 *   of the tile; once it fails to load, the icon tile stands instead.
 */
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Cover } from "../src/components/showcase/cover";
import type { CoverProps } from "../src/components/showcase/cover";
import { fire, mount, unmountAll } from "./helpers/dom";

const LINE_ICON = { url: "https://example.test/plugins/goal/icon.svg", tint: true };
const PICTURE_ICON = { url: "https://example.test/plugins/slides/icon.png", tint: false };
const SHOT = "https://example.test/plugins/slides/shot-1-640.webp";

afterEach(unmountAll);

async function cover(props: CoverProps = {}) {
  const { container } = await mount(createElement(Cover, props));
  return container.querySelector<HTMLElement>('[data-part="cover"]')!;
}

const tile = (root: Element) => root.querySelector('[data-part="tile"]')!;
const images = (root: Element) => [...root.querySelectorAll("img")].map((img) => img.src);
/** The plugin glyph: the fallback drawing, an inline SVG. */
const glyph = (root: Element) => tile(root).querySelector("svg");

describe("a cover", () => {
  it("draws a line icon on the tile and nothing else on the field", async () => {
    const root = await cover({ icon: LINE_ICON });
    // A monochrome icon is a mask in the ink, at a glyph's size, not a picture filling the tile.
    expect(tile(root).querySelector(".showcase-art-icon")).not.toBeNull();
    expect(tile(root).querySelector(".showcase-art-picture")).toBeNull();
    expect(images(tile(root))).toEqual([LINE_ICON.url]);
    expect(glyph(root)).toBeNull();
    // The field holds the tile and nothing else.
    expect(root.querySelectorAll('[data-part="art"] > *')).toHaveLength(1);
    expect(images(root)).toEqual([LINE_ICON.url]);
  });

  it("fills the tile with a picture icon", async () => {
    const root = await cover({ icon: PICTURE_ICON });
    expect(images(tile(root))).toEqual([PICTURE_ICON.url]);
    expect(tile(root).querySelector(".showcase-art-picture")).not.toBeNull();
  });

  it("puts the plugin glyph on the tile without an icon", async () => {
    const root = await cover();
    expect(images(root)).toEqual([]);
    expect(glyph(root)).not.toBeNull();
  });

  it("puts the plugin glyph on the tile once a picture icon fails to load", async () => {
    const root = await cover({ icon: PICTURE_ICON });
    await fire(root.querySelector("img")!, new Event("error"));
    expect(images(root)).toEqual([]);
    expect(glyph(root)).not.toBeNull();
  });

  it("is the same for every subject but for its icon", async () => {
    const a = await cover({ icon: LINE_ICON });
    const b = await cover({
      icon: { url: "https://example.test/plugins/plan/icon.svg", tint: true },
    });
    const strip = (el: Element) =>
      el.outerHTML.replace(/https:\/\/example\.test\/plugins\/\w+/g, "");
    expect(strip(a)).toBe(strip(b));
  });

  it("wears a screenshot it opts into in place of the tile", async () => {
    const root = await cover({ icon: LINE_ICON, shot: { src: SHOT } });
    expect(root.dataset.kind).toBe("shot");
    expect(images(root)).toEqual([SHOT]);
    expect(root.querySelector('[data-part="shot"]')!.getAttribute("loading")).toBe("lazy");
    expect(root.querySelector('[data-part="tile"]')).toBeNull();
  });

  it("loads a page hero's screenshot at once", async () => {
    const root = await cover({ shot: { src: SHOT, eager: true } });
    expect(root.querySelector('[data-part="shot"]')!.getAttribute("loading")).toBe("eager");
  });

  it("falls back to the icon tile once the screenshot fails to load", async () => {
    const { container } = await mount(
      createElement(Cover, { icon: LINE_ICON, shot: { src: SHOT } }),
    );
    await fire(container.querySelector('[data-part="shot"]')!, new Event("error"));
    const now = container.querySelector<HTMLElement>('[data-part="cover"]')!;
    expect(now.dataset.kind).toBeUndefined();
    expect(images(now)).toEqual([LINE_ICON.url]);
    expect(tile(now)).not.toBeNull();
  });
});
