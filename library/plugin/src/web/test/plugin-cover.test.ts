// @vitest-environment jsdom
/**
 * A plugin's cover (library/plugin/src/web/plugin-cover.tsx), rendered.
 *
 * - A plugin whose curation names no screenshot cover wears the unified cover: its icon on the
 *   tile, no screenshot.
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

const draw = (
  art: PluginArt | null,
  more: { rendition?: "thumb" | "full"; eager?: boolean } = {},
) => {
  const html = renderToStaticMarkup(createElement(PluginCover, { row: ROW, art, ...more }));
  const doc = new DOMParser().parseFromString(html, "text/html");
  return doc.querySelector<HTMLElement>('[data-part="cover"]')!;
};

describe("a plugin's cover", () => {
  it("is the unified cover around the icon when no screenshot cover is named", () => {
    const cover = draw({ icon: { url: ICON }, screenshots: [{ url: FULL, thumbUrl: THUMB }] });
    expect(cover.dataset.kind).toBeUndefined();
    expect(cover.querySelector('[data-part="tile"]')).not.toBeNull();
    expect(cover.querySelector('[data-part="shot"]')).toBeNull();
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
