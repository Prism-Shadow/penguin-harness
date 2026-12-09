// @vitest-environment jsdom
/**
 * The three forms of an app's icon (src/components/icons/app-tile-icon/) on a real page
 * (test/helpers/dom.ts) — the App Center's tile (AppTileIcon), the sidebar's round mark
 * (AppFaviconIcon) and the bare glyph (AppGlyphIcon) — drawn from the artwork registry.
 *
 * - Given an app's artwork, the tile draws that drawing on the artwork's tile, lit from above:
 *   on a light tile the body takes the app's ink, on a graphite or saturated tile it is white;
 *   each with the shadow its size takes, the spread one at home-screen size, the tight one at a
 *   row's.
 * - Given the same artwork, the round mark draws it on a disc of the same tile, as its own bolder
 *   mark where it has one, else without the fine marks that would blur at a row's size, and the bare form draws the app's line glyph with no
 *   background and no colour of its own: one app, one drawing on its tile and its sidebar mark.
 * - Given no artwork, every form draws the default app icon, with no text, on the default's white
 *   tile; a third party's monochrome image is its mark on that tile instead, masked in the
 *   default ink at the size our drawings take, and the default artwork stands in for a coloured picture or an image that fails
 *   to load.
 * - The registry draws our apps by app id and our plugins by package name, scoped or short; a
 *   name it does not know, or another scope's, has no artwork.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement as h } from "react";
import { AppTileIcon } from "../src/components/icons/app-tile-icon/app-tile-icon";
import { AppGlyphIcon } from "../src/components/icons/app-tile-icon/app-glyph-icon";
import { AppFaviconIcon } from "../src/components/icons/app-tile-icon/app-favicon-icon";
import {
  DEFAULT_APP_ART,
  DEFAULT_APP_GLYPH,
  DEFAULT_APP_HUE,
} from "../src/components/icons/app-tile-icon/default-app-icon";
import { appArtOf, pluginArtOf } from "../src/components/icons/app-tile-icon/app-art-registry";
import type { AppArt } from "../src/components/icons/app-tile-icon/app-art";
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

/** The paint of the first drawn layer of a role. */
const paintOf = (el: Element, role: string) => {
  const path = el.querySelector<SVGPathElement>(`[data-art-role="${role}"]`)!;
  const ref = /url\("?#([^")]+)"?\)/.exec(path.style.fill)?.[1];
  if (ref === undefined) return path.style.fill || path.style.stroke;
  return [...el.querySelectorAll(`[id="${ref}"] stop`)]
    .map((stop) => (stop as SVGStopElement).style.stopColor)
    .join(" | ");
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
    expect(el.style.background).toContain("var(--ui-app-hue-green-top)");
    expect(el.style.background).toContain("var(--ui-app-hue-green-bottom)");
    expect(el.style.boxShadow).toBe("var(--ui-app-tile-shadow)");
    expect(drawn(el)).toEqual(layersOf(art("plugins")));
    // The drawing fills the tile's middle, as a phone's icon fills its mask.
    const svg = el.querySelector("[data-app-art]")!;
    expect(Number(svg.getAttribute("width"))).toBeGreaterThan(56 / 2);
    expect(Number(svg.getAttribute("width"))).toBeLessThan(56);
  });

  it("lights the body in the app's ink on a light tile, and white on a saturated or graphite one", async () => {
    const light = await tile({ art: art("usage"), size: 56 });
    expect(paintOf(light, "body")).toContain("var(--ui-app-ink-green)");
    const saturated = await tile({ art: art("builtin-browser"), size: 56 });
    expect(paintOf(saturated, "body")).toContain("var(--ui-app-tile-ink)");
    expect(paintOf(saturated, "body")).not.toContain("--ui-app-ink-");
    const graphite = await tile({ art: art("terminal"), size: 56 });
    expect(graphite.dataset.appHue).toBe("graphite");
    expect(paintOf(graphite, "body")).toContain("var(--ui-app-tile-ink)");
  });

  it("takes the tight shadow at a row's size", async () => {
    const el = await tile({ art: art("terminal"), size: 16 });
    expect(el.style.boxShadow).toBe("var(--ui-app-tile-shadow-sm)");
  });

  it("gives every icon on a page its own gradients", async () => {
    const { container } = await mount(
      h("div", null, h(AppTileIcon, { art: art("usage") }), h(AppTileIcon, { art: art("usage") })),
    );
    const ids = [...container.querySelectorAll("linearGradient")].map((g) => g.id);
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
    expect(paintOf(mark, "body")).toBe(paintOf(tileEl, "body"));
    // The round mark is the same metaphor redrawn bolder, with fewer parts, for a row's size.
    expect(drawn(tileEl)).toEqual(layersOf(app.art));
    expect(drawn(mark)).toEqual(layersOf(app.art, true));
    expect(drawn(mark).length).toBeLessThan(drawn(tileEl).length);
    // The drawing keeps inside the circle.
    expect(Number(mark.querySelector("[data-app-art]")!.getAttribute("width"))).toBeLessThan(16);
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

  it("shows its own monochrome image on the default tile, masked in the default ink", async () => {
    const el = await tile({ image: { url: "/api/icons/mono.svg", tint: true } });
    expect(el.dataset.appHue).toBe(DEFAULT_APP_HUE);
    expect(el.style.color).toBe("var(--ui-app-ink-blue)");
    // The mask is the span around the image's error watcher.
    const mask = el.querySelector<HTMLElement>("img[hidden]")!.parentElement!;
    expect(mask.style.backgroundColor).toBe("currentcolor");
    expect(mask.style.maskImage || mask.getAttribute("style")).toContain("/api/icons/mono.svg");
    expect(el.querySelector("[data-app-art]")).toBeNull();
    // It takes the box our drawings take on a tile of the same size, not a smaller one.
    const ours = (await tile({ art: art("builtin-browser") })).querySelector("[data-app-art]")!;
    expect(mask.style.width).toBe(`${ours.getAttribute("width")}px`);
  });

  it("wears the default app icon for a coloured picture, or an image that fails to load", async () => {
    const coloured = await tile({ image: { url: "/api/icons/photo.png", tint: false } });
    expect(coloured.querySelector("img")).toBeNull();
    expect(drawn(coloured)).toEqual(layersOf(DEFAULT_APP_ART));

    const broken = await tile({ image: { url: "/missing.svg", tint: true } });
    await act(async () => {
      broken.querySelector("img")!.dispatchEvent(new Event("error"));
    });
    expect(drawn(broken)).toEqual(layersOf(DEFAULT_APP_ART));
  });

  it("keeps an app we draw on its artwork, whatever image it brings", async () => {
    const el = await tile({
      art: art("multimodal-tools/images"),
      image: { url: "/api/icons/mono.svg", tint: true },
    });
    expect(el.querySelector("img")).toBeNull();
    expect(drawn(el)).toEqual(layersOf(art("multimodal-tools/images")));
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
