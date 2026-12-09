// @vitest-environment jsdom
/**
 * The three forms of an app's icon (src/components/icons/app-tile-icon/) on a real page
 * (test/helpers/dom.ts) — the App Center's tile (AppTileIcon), the sidebar's round mark
 * (AppFaviconIcon) and the bare glyph (AppGlyphIcon).
 *
 * - Given a saturated or graphite tile, the tile draws the glyph white on that tile's two stops;
 *   given a light tile (white, silver), it draws the glyph in the app's ink instead; each with
 *   the shadow its size takes: the spread one at home-screen size, the tight one at a row's.
 * - Given the same glyph, the bare form draws it with no background and no colour of its own, and
 *   the round form draws it on a disc of the same tile in the same colour: one app, one tile and
 *   one glyph on its tile and its sidebar mark.
 * - Given no glyph, every form draws the default app icon, with no text; with no tile either, the
 *   tile and the mark take the default's white tile with the blue ink; a coloured picture gives
 *   way to it too.
 * - Given a monochrome image, the image is the mark, masked in the mark's colour; given a coloured
 *   or raster image, the glyph stands in; given an image that fails to load, the glyph stands in.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement as h } from "react";
import { AppTileIcon } from "../src/components/icons/app-tile-icon/app-tile-icon";
import { AppGlyphIcon } from "../src/components/icons/app-tile-icon/app-glyph-icon";
import { AppFaviconIcon } from "../src/components/icons/app-tile-icon/app-favicon-icon";
import {
  DEFAULT_APP_GLYPH,
  DEFAULT_APP_HUE,
} from "../src/components/icons/app-tile-icon/default-app-icon";
import { ICONS } from "../src/components/icons/icons";
import { mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

async function tile(props: Parameters<typeof AppTileIcon>[0]) {
  const { container } = await mount(h(AppTileIcon, props));
  return container.querySelector<HTMLElement>("[data-app-tile]")!;
}

describe("AppTileIcon", () => {
  it("draws the glyph white on a saturated tile's two stops", async () => {
    const el = await tile({ glyph: ICONS.gauge, hue: "green", ink: "amber", size: 56 });
    expect(el.dataset.appHue).toBe("green");
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.style.width).toBe("56px");
    expect(el.style.background).toContain("var(--ui-app-hue-green-top)");
    expect(el.style.background).toContain("var(--ui-app-hue-green-bottom)");
    expect(el.style.color).toBe("var(--ui-app-tile-ink)");
    expect(el.style.boxShadow).toBe("var(--ui-app-tile-shadow)");
    const svg = el.querySelector("svg")!;
    expect(el.innerHTML).toContain(`d="${ICONS.gauge}"`);
    // The mark sits well inside the tile, as on a phone's home screen.
    expect(Number(svg.getAttribute("width"))).toBeLessThan(56 / 2);
  });

  it("draws the glyph in the app's ink on a light tile, and white on graphite", async () => {
    const white = await tile({ glyph: ICONS.gauge, hue: "white", ink: "green", size: 56 });
    expect(white.style.background).toContain("var(--ui-app-hue-white-top)");
    expect(white.style.color).toBe("var(--ui-app-ink-green)");
    const silver = await tile({ glyph: ICONS.gauge, hue: "silver", ink: "amber", size: 56 });
    expect(silver.style.color).toBe("var(--ui-app-ink-amber)");
    const graphite = await tile({ glyph: ICONS.gauge, hue: "graphite", ink: "amber", size: 56 });
    expect(graphite.style.color).toBe("var(--ui-app-tile-ink)");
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

  it("draws the sidebar's mark as the glyph on a disc of the app's tile", async () => {
    const { container } = await mount(
      h(AppFaviconIcon, { glyph: ICONS.gauge, hue: "amber", size: 16, appId: "acme/board" }),
    );
    const el = container.querySelector<HTMLElement>("[data-app-favicon]")!;
    expect(el.dataset.appId).toBe("acme/board");
    expect(el.dataset.appHue).toBe("amber");
    expect(el.style.borderRadius).toBe("50%");
    expect(el.style.width).toBe("16px");
    expect(el.style.background).toContain("var(--ui-app-hue-amber-top)");
    expect(el.style.background).toContain("var(--ui-app-hue-amber-bottom)");
    expect(el.style.color).toBe("var(--ui-app-tile-ink)");
    expect(el.innerHTML).toContain(`d="${ICONS.gauge}"`);
    // The glyph keeps inside the circle.
    expect(Number(el.querySelector("svg")!.getAttribute("width"))).toBeLessThan(16);
  });

  it("draws one app on one tile, in one colour and one glyph, on its tile and its sidebar mark", async () => {
    const app = {
      glyph: ICONS.gauge,
      hue: "silver" as const,
      ink: "green" as const,
      appId: "acme/board",
    };
    const tileEl = await tile({ ...app, size: 56 });
    const { container } = await mount(h(AppFaviconIcon, { ...app, size: 14 }));
    const mark = container.querySelector<HTMLElement>("[data-app-favicon]")!;
    expect(mark.dataset.appHue).toBe(tileEl.dataset.appHue);
    expect(mark.style.background).toBe(tileEl.style.background);
    expect(mark.style.color).toBe("var(--ui-app-ink-green)");
    expect(mark.style.color).toBe(tileEl.style.color);
    const paths = (el: Element) => [...el.querySelectorAll("path")].map((p) => p.getAttribute("d"));
    expect(paths(mark)).toEqual(paths(tileEl));
    expect(paths(mark)).toContain(ICONS.gauge);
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

describe("an app with no glyph of its own", () => {
  it("wears the default app icon in every form, and never a letter", async () => {
    const tileEl = await tile({ hue: "green" });
    const favicon = (await mount(h(AppFaviconIcon, { size: 14 }))).container;
    const bare = (await mount(h(AppGlyphIcon, { size: 16 }))).container;
    for (const el of [tileEl, favicon, bare]) {
      expect(el.innerHTML).toContain(`d="${DEFAULT_APP_GLYPH}"`);
      expect(el.textContent).toBe("");
    }
  });

  it("takes the default's white tile with the blue mark when nobody assigned it one", async () => {
    const tileEl = await tile({});
    const { container } = await mount(h(AppFaviconIcon, { size: 14 }));
    const mark = container.querySelector<HTMLElement>("[data-app-favicon]")!;
    for (const el of [tileEl, mark]) {
      expect(el.dataset.appHue).toBe(DEFAULT_APP_HUE);
      expect(el.style.background).toContain("var(--ui-app-hue-white-top)");
      expect(el.style.color).toBe("var(--ui-app-ink-blue)");
    }
  });

  it("wears the default app icon when its own image is a coloured picture", async () => {
    const el = await tile({ hue: "blue", image: { url: "/api/icons/photo.png", tint: false } });
    expect(el.querySelector("img")).toBeNull();
    expect(el.innerHTML).toContain(`d="${DEFAULT_APP_GLYPH}"`);
  });
});
