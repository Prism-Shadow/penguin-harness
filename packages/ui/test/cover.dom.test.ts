// @vitest-environment jsdom
/**
 * A cover on a live page (src/components/showcase/cover.tsx): a subject's screenshot when it opts
 * into one, else its app icon large in the middle of a field tinted with the icon's own hue.
 * jsdom loads no image, so the suite plays the browser's `error` event itself.
 *
 * - A plugin we draw wears its full-colour icon on its own tile, the field tinted with its hue,
 *   whatever image it brings.
 * - A drawing stands on the untinted field without a tile, before any other icon.
 * - A subject's own picture icon fills the tile, on the untinted field.
 * - A subject's full-colour icon fills the tile before its mark, on the untinted field; once it
 *   fails to load, the mark stands. Our artwork wins over it.
 * - A subject's own monochrome SVG is its mark in white on the saturated tile its address picks,
 *   the field tinted with that tile's hue.
 * - Without an icon, or once a picture icon fails to load, the default app icon stands.
 * - Two plugins we draw differ in their icons and their tints, nothing else.
 * - A subject that opts into a screenshot cover wears the screenshot filling the frame, in place
 *   of the icon; once it fails to load, the icon stands instead.
 */
import { createElement } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Cover } from "../src/components/showcase/cover";
import type { CoverProps } from "../src/components/showcase/cover";
import { pluginArtOf } from "../src/components/icons/app-tile-icon/app-art-registry";
import { markTileHue, markTileOf } from "../src/components/icons/app-tile-icon/mark-tile";
import { appArtHue } from "../src/components/icons/app-tile-icon/app-art";
import { DEFAULT_APP_ART } from "../src/components/icons/app-tile-icon/default-app-icon";
import { fire, mount, unmountAll } from "./helpers/dom";

const LINE_ICON = { url: "https://example.test/plugins/goal/icon.svg", tint: true };
const PICTURE_ICON = { url: "https://example.test/plugins/slides/icon.png", tint: false };
const SHOT = "https://example.test/plugins/slides/shot-1-640.webp";
const COLOR_ICON = { url: "https://example.test/plugins/peaks/color-icon.svg" };

afterEach(unmountAll);

async function cover(props: CoverProps = {}) {
  const { container } = await mount(createElement(Cover, props));
  return container.querySelector<HTMLElement>('[data-part="cover"]')!;
}

const tile = (root: Element) => root.querySelector<HTMLElement>('[data-part="tile"]')!;
const images = (root: Element) =>
  [...root.querySelectorAll("img")].filter((img) => !img.hidden).map((img) => img.src);
/** The paths of the artwork the tile draws. */
const drawn = (root: Element) =>
  [...tile(root).querySelectorAll("[data-app-art] path")].map((p) => p.getAttribute("d"));
const hueOf = (root: HTMLElement) => root.style.getPropertyValue("--showcase-cover-hue");

describe("a cover", () => {
  it("wears a plugin's full-colour icon on its own tile, the field tinted with its hue", async () => {
    const goal = pluginArtOf("goal")!;
    const root = await cover({ art: goal, icon: LINE_ICON });
    expect(root.dataset.kind).toBe("icon");
    expect(tile(root).dataset.kind).toBe("app");
    expect(tile(root).dataset.appHue).toBe(goal.tile);
    expect(drawn(root)).toEqual(goal.layers.map((layer) => layer.d));
    expect(hueOf(root)).toBe(appArtHue(goal));
    // Its own line icon is not drawn: the artwork is the plugin's icon.
    expect(images(root)).toEqual([]);
    // The field holds the tile and nothing else.
    expect(root.querySelectorAll('[data-part="art"] > *')).toHaveLength(1);
  });

  it("puts a drawing on the untinted field without a tile", async () => {
    const root = await cover({
      drawing: COLOR_ICON.url,
      art: pluginArtOf("goal"),
      icon: LINE_ICON,
    });
    expect(root.dataset.kind).toBe("drawing");
    expect(images(root)).toEqual([COLOR_ICON.url]);
    expect(root.querySelector(".showcase-art-tile")).toBeNull();
    expect(hueOf(root)).toBe("");
  });

  it("fills the tile with a subject's own picture icon, on the untinted field", async () => {
    const root = await cover({ icon: PICTURE_ICON });
    expect(root.dataset.kind).toBe("picture");
    expect(images(tile(root))).toEqual([PICTURE_ICON.url]);
    expect(hueOf(root)).toBe("");
  });

  it("masks a subject's own monochrome icon in white on the tile its address picks", async () => {
    const root = await cover({ icon: LINE_ICON });
    expect(tile(root).dataset.kind).toBe("app");
    expect(tile(root).dataset.appHue).toBe(markTileOf(LINE_ICON.url));
    expect(hueOf(root)).toBe(markTileHue(markTileOf(LINE_ICON.url)));
    const mask = tile(root).querySelector<HTMLElement>("img[hidden]")!.parentElement!;
    expect(mask.style.maskImage || mask.getAttribute("style")).toContain(LINE_ICON.url);
  });

  it("fills the tile with a subject's full-colour icon before its mark, and wears the mark once it fails to load", async () => {
    const { container } = await mount(
      createElement(Cover, { icon: LINE_ICON, colorIcon: COLOR_ICON }),
    );
    const root = container.querySelector<HTMLElement>('[data-part="cover"]')!;
    expect(root.dataset.kind).toBe("picture");
    expect(images(tile(root))).toEqual([COLOR_ICON.url]);
    expect(hueOf(root)).toBe("");
    await fire(container.querySelector("img")!, new Event("error"));
    const now = container.querySelector<HTMLElement>('[data-part="cover"]')!;
    expect(tile(now).dataset.appHue).toBe(markTileOf(LINE_ICON.url));
    const mask = tile(now).querySelector<HTMLElement>("img[hidden]")!.parentElement!;
    expect(mask.style.maskImage || mask.getAttribute("style")).toContain(LINE_ICON.url);
    // Our artwork wins over a colour icon too.
    const goal = pluginArtOf("goal")!;
    expect(drawn(await cover({ art: goal, colorIcon: COLOR_ICON }))).toEqual(
      goal.layers.map((layer) => layer.d),
    );
  });

  it("wears the default app icon without an icon, or once a picture icon fails to load", async () => {
    expect(drawn(await cover())).toEqual(DEFAULT_APP_ART.layers.map((layer) => layer.d));
    const { container } = await mount(createElement(Cover, { icon: PICTURE_ICON }));
    await fire(container.querySelector("img")!, new Event("error"));
    const now = container.querySelector<HTMLElement>('[data-part="cover"]')!;
    expect(now.dataset.kind).toBe("icon");
    expect(images(now)).toEqual([]);
    expect(drawn(now)).toEqual(DEFAULT_APP_ART.layers.map((layer) => layer.d));
  });

  it("differs between two plugins only in their icons and their tints", async () => {
    const a = await cover({ art: pluginArtOf("goal")! });
    const b = await cover({ art: pluginArtOf("plan")! });
    expect(hueOf(a)).not.toBe(hueOf(b));
    const frame = (el: HTMLElement) => [el.className, el.dataset.kind, el.children.length];
    expect(frame(a)).toEqual(frame(b));
  });

  it("wears a screenshot it opts into in place of the icon", async () => {
    const root = await cover({ art: pluginArtOf("goal")!, shot: { src: SHOT } });
    expect(root.dataset.kind).toBe("shot");
    expect(images(root)).toEqual([SHOT]);
    expect(root.querySelector('[data-part="shot"]')!.getAttribute("loading")).toBe("lazy");
    expect(root.querySelector('[data-part="tile"]')).toBeNull();
  });

  it("loads a page hero's screenshot at once", async () => {
    const root = await cover({ shot: { src: SHOT, eager: true } });
    expect(root.querySelector('[data-part="shot"]')!.getAttribute("loading")).toBe("eager");
  });

  it("falls back to the icon once the screenshot fails to load", async () => {
    const goal = pluginArtOf("goal")!;
    const { container } = await mount(createElement(Cover, { art: goal, shot: { src: SHOT } }));
    await fire(container.querySelector('[data-part="shot"]')!, new Event("error"));
    const now = container.querySelector<HTMLElement>('[data-part="cover"]')!;
    expect(now.dataset.kind).toBe("icon");
    expect(drawn(now)).toEqual(goal.layers.map((layer) => layer.d));
  });
});
