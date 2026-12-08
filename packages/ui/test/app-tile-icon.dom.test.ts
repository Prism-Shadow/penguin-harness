// @vitest-environment jsdom
/**
 * AppTileIcon (src/components/icons/app-tile-icon/app-tile-icon.tsx) on a real page
 * (test/helpers/dom.ts): every app's icon, one monochrome mark on the theme's tile material.
 *
 * - Given a glyph, the tile draws it in the tile's ink on the tile's slab, with the shadow its
 *   size takes: the spread one at home-screen size, the tight one at a tab's size.
 * - Given the active state, the slab is the accent and the mark its label ink; given disabled, the
 *   tile recedes.
 * - Given a monochrome image, the image is the mark, masked in the ink; given a coloured or raster
 *   image, the glyph stands in; given an image that fails to load, the glyph stands in too.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement as h } from "react";
import { AppTileIcon } from "../src/components/icons/app-tile-icon/app-tile-icon";
import { ICONS } from "../src/components/icons/icons";
import { mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

async function tile(props: Parameters<typeof AppTileIcon>[0]) {
  const { container } = await mount(h(AppTileIcon, props));
  return container.querySelector<HTMLElement>("[data-app-tile]")!;
}

describe("AppTileIcon", () => {
  it("draws the glyph in the tile's ink on the tile's slab", async () => {
    const el = await tile({ glyph: ICONS.gauge, size: 56 });
    expect(el.dataset.appTile).toBe("default");
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.style.width).toBe("56px");
    expect(el.style.background).toContain("var(--ui-app-tile-top)");
    expect(el.style.color).toBe("var(--ui-app-tile-ink)");
    expect(el.style.boxShadow).toBe("var(--ui-app-tile-shadow)");
    const svg = el.querySelector("svg")!;
    expect(el.innerHTML).toContain(`d="${ICONS.gauge}"`);
    // The mark sits well inside the tile, as on a phone's home screen.
    expect(Number(svg.getAttribute("width"))).toBeLessThan(56 / 2);
  });

  it("takes the tight shadow and a mark still large enough to read at a tab's size", async () => {
    const el = await tile({ glyph: ICONS.terminalPrompt, size: 16 });
    expect(el.style.boxShadow).toBe("var(--ui-app-tile-shadow-sm)");
    expect(Number(el.querySelector("svg")!.getAttribute("width"))).toBe(10);
  });

  it("wears the accent only while active, and recedes while disabled", async () => {
    const active = await tile({ glyph: ICONS.gauge, state: "active" });
    expect(active.dataset.appTile).toBe("active");
    expect(active.style.background).toContain("var(--ui-accent)");
    expect(active.style.color).toBe("var(--ui-accent-fg)");
    const disabled = await tile({ glyph: ICONS.gauge, state: "disabled" });
    expect(disabled.style.background).not.toContain("var(--ui-accent)");
    expect(Number(disabled.style.opacity)).toBeLessThan(1);
  });

  it("masks a monochrome image in the ink, and draws the glyph for a coloured one", async () => {
    const mono = await tile({
      glyph: ICONS.puzzle,
      image: { url: "/api/icons/mono.svg", tint: true },
    });
    const mask = mono.querySelector<HTMLElement>("span[aria-hidden]")!;
    expect(mask.style.backgroundColor).toBe("currentcolor");
    expect(mask.style.maskImage || mask.getAttribute("style")).toContain("/api/icons/mono.svg");
    expect(mono.querySelector("svg")).toBeNull();

    const coloured = await tile({
      glyph: ICONS.puzzle,
      image: { url: "/api/icons/photo.png", tint: false },
    });
    expect(coloured.querySelector("img")).toBeNull();
    expect(coloured.innerHTML).toContain(`d="${ICONS.puzzle}"`);
  });

  it("falls back to the glyph when the monochrome image does not load", async () => {
    const el = await tile({ glyph: ICONS.puzzle, image: { url: "/missing.svg", tint: true } });
    await act(async () => {
      el.querySelector("img")!.dispatchEvent(new Event("error"));
    });
    expect(el.innerHTML).toContain(`d="${ICONS.puzzle}"`);
  });
});
