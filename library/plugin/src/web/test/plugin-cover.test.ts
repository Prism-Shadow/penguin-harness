// @vitest-environment jsdom
/**
 * A plugin's cover (library/plugin/src/web/plugin-cover.tsx), rendered.
 *
 * - A plugin whose curation names no screenshot cover wears the generated cover: a third party's
 *   own picture icon filling the tile; otherwise its icon on the tile, its hue picked by its full
 *   package name, so another scope's plugin of the same short name never takes it.
 * - A plugin whose curation opts into a screenshot cover wears it: a card the small rendition,
 *   loaded lazily; the detail's hero the full one, loaded at once. A screenshot cover without a
 *   small rendition is drawn full on a card too.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PluginArt } from "@prismshadow/penguin-library-plugin/types";
import type { PluginRow } from "@prismshadow/penguin-library-plugin/web/plugin-groups";
import { PluginCover } from "../plugin-cover";

const ROW: PluginRow = {
  key: "module:@acme/slides",
  name: "slides",
  category: "other",
  module: {
    specifier: "@acme/slides",
    entry: { name: "@acme/slides", description: "Slides", version: "1.0.0", license: "MIT" },
    state: "none",
    shipped: false,
  },
} as PluginRow;

const ICON = "/api/plugins/market/asset?path=slides/icon.png&rev=1";
const FULL = "/api/plugins/market/asset?path=slides/shot-1.webp&rev=1";
const THUMB = "/api/plugins/market/asset?path=slides/shot-1-640.webp&rev=1";

/** Our goal plugin, as the library lists it. */
const OURS = {
  key: "library:goal",
  name: "goal",
  category: "workflow",
  library: { name: "goal", package: "@penguinharness/goal" },
} as PluginRow;

/** Another scope's plugin that shares our plugin's short name. */
const NAMESAKE = {
  ...ROW,
  key: "module:@acme/goal",
  name: "goal",
  module: { ...ROW.module!, specifier: "@acme/goal" },
} as PluginRow;

const draw = (
  art: PluginArt | null,
  more: { rendition?: "thumb" | "full"; eager?: boolean; row?: PluginRow } = {},
) => {
  const html = renderToStaticMarkup(createElement(PluginCover, { row: ROW, art, ...more }));
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.querySelector<HTMLElement>('[data-part="cover"]')!;
};

describe("a plugin's cover", () => {
  it("is the icon cover when no screenshot cover is named", () => {
    const cover = draw({ icon: { url: ICON }, screenshots: [{ url: FULL, thumbUrl: THUMB }] });
    expect(cover.dataset.kind).toBe("picture");
    expect(cover.querySelector('[data-part="tile"] img')!.getAttribute("src")).toBe(ICON);
    expect(cover.querySelector('[data-part="shot"]')).toBeNull();
  });

  it("draws a plugin with no picture icon on the generated cover, its tile in the plugin's own icon", () => {
    const ours = draw(null, { row: OURS });
    expect(ours.dataset.kind).toBe("icon");
    expect(ours.querySelector('[data-part="tile"]')).not.toBeNull();
    expect(ours.querySelector('[data-part="shot"]')).toBeNull();
    // Ours wears upstream main's crafted drawing, large in the middle of the cover.
    const art = (cover: HTMLElement) =>
      cover.querySelector('[data-part="tile"] [data-slot="app-icon"] img')!.getAttribute("src");
    expect(art(ours)).toMatch(/@penguinharness--goal\.\w+\.svg/);
    // The hue is picked by the full package name, so another scope's namesake is its own plugin,
    // and it never borrows our drawing: it wears the default app icon.
    const namesake = draw(null, { row: NAMESAKE });
    expect(namesake.dataset.hue).toBe("slate");
    expect(art(namesake)).toMatch(/default\.white\.svg/);
  });

  it("wears the screenshot cover: small and lazy on a card, full and at once on the detail", () => {
    const art: PluginArt = { coverShot: { url: FULL, thumbUrl: THUMB } };
    const card = draw(art).querySelector('[data-part="shot"]')!;
    expect(card.getAttribute("src")).toBe(THUMB);
    expect(card.getAttribute("loading")).toBe("lazy");
    const hero = draw(art, { rendition: "full", eager: true }).querySelector('[data-part="shot"]')!;
    expect(hero.getAttribute("src")).toBe(FULL);
    expect(hero.getAttribute("loading")).toBe("eager");
    expect(
      draw({ coverShot: { url: FULL } })
        .querySelector('[data-part="shot"]')!
        .getAttribute("src"),
    ).toBe(FULL);
  });
});
