// @vitest-environment jsdom
/**
 * The three forms of an app's icon (src/components/icons/app-tile-icon/) on a real page
 * (test/helpers/dom.ts) — the App Center's tile (AppTileIcon), the sidebar's round mark
 * (AppFaviconIcon) and the bare glyph (AppGlyphIcon) — and hashedAppHue (app-hue.ts), the colour
 * of an app nobody assigned one.
 *
 * - Given a glyph and a hue, the tile draws the glyph in the tile's ink on that hue's two stops,
 *   with the shadow its size takes: the spread one at home-screen size, the tight one at a row's.
 * - Given the same glyph, the bare form draws it with no background and no colour of its own, and
 *   the round form draws it in a circle washed from the text colour, with no colour of the app's.
 * - Given the same id twice, hashedAppHue picks the same hue; given many ids, it spreads them over
 *   the palette.
 * - Given a monochrome image, the image is the mark, masked in the ink; given a coloured or raster
 *   image, the glyph stands in; given an image that fails to load, the glyph stands in too.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement as h } from "react";
import { AppTileIcon } from "../src/components/icons/app-tile-icon/app-tile-icon";
import { AppGlyphIcon } from "../src/components/icons/app-tile-icon/app-glyph-icon";
import { AppFaviconIcon } from "../src/components/icons/app-tile-icon/app-favicon-icon";
import { hashedAppHue } from "../src/components/icons/app-tile-icon/app-hue";
import { APP_HUES } from "../src/tokens";
import { ICONS } from "../src/components/icons/icons";
import { mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

async function tile(props: Parameters<typeof AppTileIcon>[0]) {
  const { container } = await mount(h(AppTileIcon, props));
  return container.querySelector<HTMLElement>("[data-app-tile]")!;
}

describe("AppTileIcon", () => {
  it("draws the glyph in the tile's ink on its hue's slab", async () => {
    const el = await tile({ glyph: ICONS.gauge, hue: "teal", size: 56 });
    expect(el.dataset.appHue).toBe("teal");
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.style.width).toBe("56px");
    expect(el.style.background).toContain("var(--ui-app-hue-teal-top)");
    expect(el.style.background).toContain("var(--ui-app-hue-teal-bottom)");
    expect(el.style.color).toBe("var(--ui-app-tile-ink)");
    expect(el.style.boxShadow).toBe("var(--ui-app-tile-shadow)");
    const svg = el.querySelector("svg")!;
    expect(el.innerHTML).toContain(`d="${ICONS.gauge}"`);
    // The mark sits well inside the tile, as on a phone's home screen.
    expect(Number(svg.getAttribute("width"))).toBeLessThan(56 / 2);
  });

  it("takes the tight shadow and a mark still large enough to read at a row's size", async () => {
    const el = await tile({ glyph: ICONS.terminalPrompt, hue: "graphite", size: 16 });
    expect(el.style.boxShadow).toBe("var(--ui-app-tile-shadow-sm)");
    expect(Number(el.querySelector("svg")!.getAttribute("width"))).toBe(10);
  });

  it("masks a monochrome image in the ink, and draws the glyph for a coloured one", async () => {
    const mono = await tile({
      glyph: ICONS.puzzle,
      hue: "blue",
      image: { url: "/api/icons/mono.svg", tint: true },
    });
    // The mask is the span around the image's error watcher.
    const mask = mono.querySelector<HTMLElement>("img[hidden]")!.parentElement!;
    expect(mask.style.backgroundColor).toBe("currentcolor");
    expect(mask.style.maskImage || mask.getAttribute("style")).toContain("/api/icons/mono.svg");
    expect(mono.querySelector("svg")).toBeNull();

    const coloured = await tile({
      glyph: ICONS.puzzle,
      hue: "blue",
      image: { url: "/api/icons/photo.png", tint: false },
    });
    expect(coloured.querySelector("img")).toBeNull();
    expect(coloured.innerHTML).toContain(`d="${ICONS.puzzle}"`);
  });

  it("falls back to the glyph when the monochrome image does not load", async () => {
    const el = await tile({
      glyph: ICONS.puzzle,
      hue: "blue",
      image: { url: "/missing.svg", tint: true },
    });
    await act(async () => {
      el.querySelector("img")!.dispatchEvent(new Event("error"));
    });
    expect(el.innerHTML).toContain(`d="${ICONS.puzzle}"`);
  });
});

describe("the forms outside the App Center", () => {
  it("draws the same glyph bare, with no background and no colour of its own", async () => {
    const { container } = await mount(
      h(AppGlyphIcon, { glyph: ICONS.gauge, size: 16, appId: "acme/board" }),
    );
    const el = container.querySelector<HTMLElement>("[data-app-glyph]")!;
    expect(el.dataset.appId).toBe("acme/board");
    expect(el.style.background).toBe("");
    expect(el.style.color).toBe("");
    expect(el.querySelector("[data-app-tile], [data-app-hue]")).toBeNull();
    expect(el.innerHTML).toContain(`d="${ICONS.gauge}"`);
    expect(el.querySelector("svg")!.getAttribute("width")).toBe("16");
  });

  it("draws the sidebar's mark as the glyph in a circle washed from the text colour", async () => {
    const { container } = await mount(
      h(AppFaviconIcon, { glyph: ICONS.gauge, size: 16, appId: "acme/board" }),
    );
    const el = container.querySelector<HTMLElement>("[data-app-favicon]")!;
    expect(el.dataset.appId).toBe("acme/board");
    expect(el.style.borderRadius).toBe("50%");
    expect(el.style.width).toBe("16px");
    expect(el.style.background).toContain("currentcolor");
    expect(el.style.background).not.toContain("--ui-app-hue-");
    expect(el.innerHTML).toContain(`d="${ICONS.gauge}"`);
    // The glyph keeps inside the circle.
    expect(Number(el.querySelector("svg")!.getAttribute("width"))).toBeLessThan(16);
  });

  it("draws a coloured image as the glyph, bare as on the tile", async () => {
    const { container } = await mount(
      h(AppGlyphIcon, {
        glyph: ICONS.puzzle,
        size: 16,
        image: { url: "/api/icons/photo.png", tint: false },
      }),
    );
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).toContain(`d="${ICONS.puzzle}"`);
  });
});

describe("hashedAppHue", () => {
  it("gives the same id the same hue, and spreads ids over the palette", () => {
    expect(hashedAppHue("acme-tools/board")).toBe(hashedAppHue("acme-tools/board"));
    const hues = new Set(Array.from({ length: 200 }, (_, i) => hashedAppHue(`vendor/app-${i}`)));
    expect(hues.size).toBe(APP_HUES.length);
  });
});
