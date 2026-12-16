// @vitest-environment jsdom
/**
 * The three forms of an app's icon (src/components/icons/app-tile-icon/) on a real page
 * (test/helpers/dom.ts) — the App Center's tile (AppTileIcon), the sidebar's round mark
 * (AppFaviconIcon) and the bare glyph (AppGlyphIcon) — drawn from the artwork registry.
 *
 * - Given an app's artwork, the tile draws that drawing over the whole tile on the artwork's tile,
 *   in the palette's fixed colours (the same in every theme), its object lifted off the tile by
 *   a soft shadow at home-screen size and flat at a row's; each with the outer shadow its size
 *   takes, the spread one at home-screen size, the tight one at a row's.
 * - Given the same artwork, the round mark draws it on a disc of the same tile, as its own bolder
 *   mark where it has one, else without the fine marks that would blur at a row's size, and the bare form draws the app's line glyph with no
 *   background and no colour of its own: one app, one drawing on its tile and its sidebar mark.
 * - Given no artwork, every form draws the default app icon, with no text, on the default's white
 *   tile, and for a coloured picture. A third party's monochrome image is its mark in white on a
 *   saturated tile its key picks — the same tile on its tile and its sidebar mark, every time —
 *   at the size our drawings' grid takes; if it fails to load, the default app's line glyph
 *   stands in on that tile.
 * - Given a third party's full-colour icon, the tile and the round mark draw it before its mark,
 *   filling the shape edge to edge on the white tile, the shape's own shadow (spread at
 *   home-screen size, tight at a row's) cast outside and its inset part drawn again over the
 *   picture; if it fails to load, the mark on its saturated tile, else the default app icon,
 *   stands in. Our artwork wins over both.
 * - While a revision loads, a placeholder holds its place. Late responses cannot replace a newer image.
 * - The registry draws our apps by app id and our plugins by package name, scoped or short; a
 *   name it does not know, or another scope's, has no artwork. No drawing has a hairline.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement as h } from "react";
import { AppTileIcon, appTileArtPx } from "../src/components/icons/app-tile-icon/app-tile-icon";
import { AppGlyphIcon } from "../src/components/icons/app-tile-icon/app-glyph-icon";
import { AppFaviconIcon } from "../src/components/icons/app-tile-icon/app-favicon-icon";
import {
  DEFAULT_APP_ART,
  DEFAULT_APP_GLYPH,
  DEFAULT_APP_HUE,
} from "../src/components/icons/app-tile-icon/default-app-icon";
import {
  APP_ART,
  appArtOf,
  pluginArtNames,
  pluginArtOf,
} from "../src/components/icons/app-tile-icon/app-art-registry";
import type { AppArt } from "../src/components/icons/app-tile-icon/app-art";
import { APP_TILES, ART_WHITE } from "../src/components/icons/app-tile-icon/app-art-palette";
import { MARK_TILES, markTileOf } from "../src/components/icons/app-tile-icon/mark-tile";
import { ICONS } from "../src/components/icons/icons";
import { mount, unmountAll } from "./helpers/dom";

afterEach(unmountAll);

const art = (id: string): AppArt => appArtOf(id)!;

/** The paths of the artwork an element draws, bottom to top. */
const drawn = (el: Element) =>
  [...el.querySelectorAll("[data-app-art] path")].map((p) => p.getAttribute("d"));

/** The paths an artwork draws: all of them, or the round mark's (its mark, else no fine marks). */
const layersOf = (a: AppArt, compact = false) =>
  (compact ? (a.mark ?? a.layers.filter((layer) => !layer.fine)) : a.layers).map(
    (layer) => layer.d,
  );

/** The two stops of a tile's fall of light, as the browser writes them back. */
const stopsOf = (el: HTMLElement) => el.style.background;

/** Whether the drawing lifts its object off the tile with a soft shadow. */
const lifted = (el: Element) =>
  el.querySelector("[data-app-art] g")!.getAttribute("filter")?.startsWith("url(") === true;

/** A hex colour as the browser writes it back in an inline style. */
const rgb = (hex: string) => {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`;
};

async function tile(props: Parameters<typeof AppTileIcon>[0]) {
  const { container } = await mount(h(AppTileIcon, props));
  return container.querySelector<HTMLElement>("[data-app-tile]")!;
}

describe("AppTileIcon", () => {
  it("draws the app's artwork on its tile's two stops, at home-screen size", async () => {
    const el = await tile({ art: art("plugins"), size: 56 });
    expect(el.dataset.appHue).toBe("green");
    expect(el.getAttribute("aria-hidden")).toBe("true");
    expect(el.style.width).toBe("56px");
    const [top, bottom] = APP_TILES.green;
    expect(stopsOf(el)).toContain(rgb(top));
    expect(stopsOf(el)).toContain(rgb(bottom));
    expect(el.style.boxShadow).toBe("var(--ui-app-tile-shadow)");
    expect(drawn(el)).toEqual(layersOf(art("plugins")));
    // The drawing covers the tile, its grid filling four fifths, the rest the tile's margin.
    const svg = el.querySelector("[data-app-art]")!;
    expect(svg.getAttribute("width")).toBe("56");
    expect(svg.getAttribute("viewBox")).toBe("-6 -6 60 60");
  });

  it("paints an icon in its own colours, whatever the theme", async () => {
    const el = await tile({ art: art("usage"), size: 56 });
    expect(stopsOf(el)).not.toContain("var(");
    for (const stop of el.querySelectorAll<SVGStopElement>("stop")) {
      expect(stop.style.stopColor).not.toContain("var(");
    }
  });

  it("lifts the object off the tile at home-screen size, and keeps it flat at a row's", async () => {
    expect(lifted(await tile({ art: art("terminal"), size: 56 }))).toBe(true);
    const small = await tile({ art: art("terminal"), size: 16 });
    expect(lifted(small)).toBe(false);
    expect(small.style.boxShadow).toBe("var(--ui-app-tile-shadow-sm)");
  });

  it("gives every icon on a page its own gradients", async () => {
    const { container } = await mount(
      h("div", null, h(AppTileIcon, { art: art("usage") }), h(AppTileIcon, { art: art("usage") })),
    );
    const ids = [...container.querySelectorAll("linearGradient, radialGradient, filter")].map(
      (g) => g.id,
    );
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the forms outside the App Center", () => {
  it("draws the app's line glyph bare, with no background and no colour of its own", async () => {
    const { container } = await mount(
      h(AppGlyphIcon, { glyph: art("tasks").glyph, size: 16, appId: "tasks" }),
    );
    const el = container.querySelector<HTMLElement>("[data-app-glyph]")!;
    expect(el.dataset.appId).toBe("tasks");
    expect(el.style.background).toBe("");
    expect(el.style.color).toBe("");
    expect(el.querySelector("[data-app-tile], [data-app-hue], [data-app-art]")).toBeNull();
    expect(el.innerHTML).toContain(`d="${ICONS.pulse}"`);
    expect(el.querySelector("svg")!.getAttribute("width")).toBe("16");
  });

  it("draws one app as one drawing on one tile, on its tile and its sidebar mark", async () => {
    const app = { art: art("builtin-browser"), appId: "builtin-browser" };
    const tileEl = await tile({ ...app, size: 56 });
    const { container } = await mount(h(AppFaviconIcon, { ...app, size: 16 }));
    const mark = container.querySelector<HTMLElement>("[data-app-favicon]")!;
    expect(mark.dataset.appId).toBe(tileEl.dataset.appId);
    expect(mark.dataset.appHue).toBe(tileEl.dataset.appHue);
    expect(mark.style.background).toBe(tileEl.style.background);
    expect(mark.style.borderRadius).toBe("50%");
    // The round mark is the same metaphor redrawn bolder, with fewer parts and no shadow.
    expect(drawn(tileEl)).toEqual(layersOf(app.art));
    expect(drawn(mark)).toEqual(layersOf(app.art, true));
    expect(drawn(mark).length).toBeLessThan(drawn(tileEl).length);
    expect(lifted(mark)).toBe(false);
  });
});

describe("an app with no artwork of its own", () => {
  it("wears the default app icon in every form, and never a letter", async () => {
    const tileEl = await tile({});
    const favicon = (await mount(h(AppFaviconIcon, { size: 16 }))).container;
    const bare = (await mount(h(AppGlyphIcon, { size: 16 }))).container;
    expect(tileEl.dataset.appHue).toBe(DEFAULT_APP_HUE);
    expect(drawn(tileEl)).toEqual(layersOf(DEFAULT_APP_ART));
    expect(drawn(favicon)).toEqual(layersOf(DEFAULT_APP_ART, true));
    expect(bare.innerHTML).toContain(`d="${DEFAULT_APP_GLYPH}"`);
    for (const el of [tileEl, favicon, bare]) expect(el.textContent).toBe("");
  });

  it("shows its own monochrome image in white on the saturated tile its key picks", async () => {
    const el = await tile({
      appId: "acme/board",
      image: { url: "/api/icons/mono.svg", tint: true },
    });
    expect(el.dataset.appHue).toBe(markTileOf("acme/board"));
    expect(MARK_TILES).toContain(el.dataset.appHue);
    expect(el.style.color).toBe(rgb(ART_WHITE));
    // The mask is the span around the image's error watcher.
    const mask = el.querySelector<HTMLElement>("img[hidden]")!.parentElement!;
    expect(mask.style.backgroundColor).toBe("currentcolor");
    expect(mask.style.maskImage || mask.getAttribute("style")).toContain("/api/icons/mono.svg");
    expect(el.querySelector("[data-app-art]")).toBeNull();
    // It takes the box our drawings' grid takes on a tile of the same size, not a smaller one.
    expect(mask.style.width).toBe(`${appTileArtPx(56)}px`);
  });

  it("wears the default app icon for a coloured picture; a mark that fails to load, the default glyph", async () => {
    const coloured = await tile({ image: { url: "/api/icons/photo.png", tint: false } });
    expect(coloured.querySelector("img")).toBeNull();
    expect(drawn(coloured)).toEqual(layersOf(DEFAULT_APP_ART));

    const broken = await tile({ image: { url: "/missing.svg", tint: true } });
    await act(async () => {
      broken.querySelector("img")!.dispatchEvent(new Event("error"));
    });
    expect(broken.innerHTML).toContain(`d="${DEFAULT_APP_GLYPH}"`);
    expect(broken.dataset.appHue).toBe(markTileOf("/missing.svg"));
  });

  it("gives one app's mark the same tile on its tile and its sidebar mark, and apps different ones", async () => {
    const image = { url: "/api/icons/mono.svg", tint: true };
    const ids = ["acme/board", "acme/ledger", "acme/notes", "acme/radar", "acme/inbox"];
    const tileHues: (string | undefined)[] = [];
    const discHues: (string | undefined)[] = [];
    for (const appId of ids) {
      tileHues.push((await tile({ appId, image })).dataset.appHue);
      const disc = (await mount(h(AppFaviconIcon, { size: 16, appId, image }))).container;
      discHues.push(disc.querySelector<HTMLElement>("[data-app-favicon]")!.dataset.appHue);
    }
    expect(discHues).toEqual(tileHues);
    expect(new Set(tileHues).size).toBeGreaterThan(1);
  });

  it("keeps an app we draw on its artwork, whatever image it brings", async () => {
    const el = await tile({
      art: art("multimodal-tools/images"),
      image: { url: "/api/icons/mono.svg", tint: true },
      colorImage: { url: "/api/icons/colour.svg" },
    });
    expect(el.querySelector("img")).toBeNull();
    expect(drawn(el)).toEqual(layersOf(art("multimodal-tools/images")));
  });
});

describe("an app's full-colour icon", () => {
  const image = { url: "/api/icons/mono.svg", tint: true };
  const colorImage = { url: "/api/icons/colour.svg" };
  /** The colour icon's picture in an element, and the layer above it that carries the shadow. */
  const pictureOf = (el: Element) => el.querySelector<HTMLImageElement>("img[data-app-color-icon]");

  it("fills the tile edge to edge on the white tile, under the tile's own shadow, before its mark", async () => {
    const el = await tile({ appId: "acme/peaks", image, colorImage, size: 56 });
    expect(el.dataset.appHue).toBe("white");
    expect(el.dataset.appId).toBe("acme/peaks");
    expect(el.style.boxShadow).toBe("var(--ui-app-tile-shadow)");
    expect(el.style.overflow).toBe("hidden");
    const picture = pictureOf(el)!;
    expect(picture.getAttribute("src")).toBe("/api/icons/colour.svg");
    expect(picture.getAttribute("alt")).toBe("");
    expect(picture.style.width).toBe("100%");
    expect(picture.style.height).toBe("100%");
    expect(picture.style.objectFit).toBe("cover");
    // The inset part of the tile's shadow (its top highlight) is drawn again over the picture.
    const over = picture.nextElementSibling as HTMLElement;
    expect(over.style.boxShadow).toBe("var(--ui-app-tile-shadow)");
    expect(over.style.borderRadius).toBe("inherit");
    // The pending request costs no mark fetch. The placeholder disappears on success.
    expect(picture.loading || picture.getAttribute("loading")).toBe("lazy");
    expect(el.querySelector("[data-app-art]")).not.toBeNull();
    await act(async () => {
      picture.dispatchEvent(new Event("load"));
    });
    expect(el.querySelector("img[hidden]")).toBeNull();
    expect(el.querySelector("[data-app-art]")).toBeNull();
  });

  it("ignores a late failure from a superseded revision", async () => {
    const { container, rerender } = await mount(h(AppTileIcon, { colorImage }));
    const old = pictureOf(container)!;
    const next = { url: colorImage.url + "?rev=2" };
    await rerender(h(AppTileIcon, { colorImage: next }));
    await act(async () => {
      pictureOf(container)!.dispatchEvent(new Event("load"));
      old.dispatchEvent(new Event("error"));
    });
    expect(pictureOf(container)?.getAttribute("src")).toBe(next.url);
    expect(container.querySelector("[data-app-art]")).toBeNull();
  });

  it("takes the tight shadow at a row's size, on the tile and in the sidebar's round mark", async () => {
    const small = await tile({ appId: "acme/peaks", image, colorImage, size: 20 });
    expect(small.style.boxShadow).toBe("var(--ui-app-tile-shadow-sm)");
    const { container } = await mount(
      h(AppFaviconIcon, { appId: "acme/peaks", image, colorImage, size: 14 }),
    );
    const disc = container.querySelector<HTMLElement>("[data-app-favicon]")!;
    expect(disc.style.borderRadius).toBe("50%");
    expect(disc.style.width).toBe("14px");
    expect(disc.style.boxShadow).toBe("var(--ui-app-tile-shadow-sm)");
    expect(pictureOf(disc)!.getAttribute("src")).toBe("/api/icons/colour.svg");
    expect((pictureOf(disc)!.nextElementSibling as HTMLElement).style.boxShadow).toBe(
      "var(--ui-app-tile-shadow-sm)",
    );
  });

  it("gives way to the mark on its saturated tile when it fails to load, on the tile and the round mark", async () => {
    const el = await tile({ appId: "acme/peaks", image, colorImage });
    await act(async () => {
      pictureOf(el)!.dispatchEvent(new Event("error"));
    });
    const after = document.querySelector<HTMLElement>('[data-app-tile][data-app-id="acme/peaks"]')!;
    expect(pictureOf(after)).toBeNull();
    expect(after.dataset.appHue).toBe(markTileOf("acme/peaks"));
    const mask = after.querySelector<HTMLElement>("img[hidden]")!.parentElement!;
    expect(mask.style.maskImage || mask.getAttribute("style")).toContain("/api/icons/mono.svg");

    const { container } = await mount(
      h(AppFaviconIcon, { appId: "acme/peaks", colorImage, size: 14 }),
    );
    await act(async () => {
      pictureOf(container)!.dispatchEvent(new Event("error"));
    });
    // With no mark either, the default app icon.
    const disc = container.querySelector<HTMLElement>("[data-app-favicon]")!;
    expect(pictureOf(disc)).toBeNull();
    expect(drawn(disc)).toEqual(layersOf(DEFAULT_APP_ART, true));
  });
});

describe("the artwork registry", () => {
  it("draws our plugins by package name, scoped or short, and no other scope's", () => {
    expect(pluginArtOf("@penguinharness/goal")).toBeDefined();
    expect(pluginArtOf("goal")).toBe(pluginArtOf("@penguinharness/goal"));
    expect(pluginArtOf("@someone/goal")).toBeUndefined();
    expect(pluginArtOf("acme-board")).toBeUndefined();
    expect(appArtOf("acme/board")).toBeUndefined();
  });

  it("draws a plugin that is one app as that app", () => {
    expect(pluginArtOf("use-bento-slides")).toBe(appArtOf("use-bento-slides/slides"));
    expect(pluginArtOf("task-manager")).toBe(appArtOf("tasks"));
  });
});

describe("the drawings", () => {
  it("draw no hairline: every stroke is at least two units of the grid", () => {
    const arts = [
      ...APP_ART.values(),
      ...pluginArtNames().map((n) => pluginArtOf(n)!),
      DEFAULT_APP_ART,
    ];
    for (const a of arts) {
      for (const layer of [...a.layers, ...(a.mark ?? [])]) {
        if (layer.stroke !== undefined) expect(layer.stroke).toBeGreaterThanOrEqual(2);
      }
    }
  });
});
