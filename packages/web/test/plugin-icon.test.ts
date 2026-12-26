// @vitest-environment jsdom
/**
 * A plugin's one icon (src/components/ui/plugin-icon.tsx).
 *
 * - Ours wears its drawing by package name, before any picture its package carries; another scope's
 *   plugin of the same short name never does.
 * - Another's wears its full-colour picture, else its raster icon, else its monochrome icon in
 *   white on a tile its name picks, as a mask: nothing of it enters the page as markup.
 * - A plugin with no picture, and one whose picture or mask does not load, wears the default app
 *   icon: one fallback, and never the line-drawn puzzle.
 */
import { act, createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { PluginIcon, type PluginIconSource } from "../src/components/ui/plugin-icon";
import { markHueOf } from "../src/lib/app-mark-hue";
import { mount, unmountAll } from "./helpers/dom";

const LINE = { url: "/api/plugins/acme/icon?rev=1", tint: true };
const PNG = { url: "/api/plugins/acme/icon.png?rev=1", tint: false };
const COLOR = { url: "/api/plugins/acme/color-icon?rev=1", tint: false };

async function draw(plugin: PluginIconSource) {
  const { container } = await mount(h(PluginIcon, { plugin }));
  const icon = container.querySelector<HTMLElement>(".pk-app-icon")!;
  const all = (event: "load" | "error") =>
    act(async () => {
      for (const img of icon.querySelectorAll("img")) img.dispatchEvent(new Event(event));
    });
  return {
    icon,
    src: () => icon.querySelector<HTMLImageElement>(":scope > img")?.getAttribute("src") ?? null,
    /** The picture somebody sees: one that is still asked for is a hidden <img>. */
    seen: () => icon.querySelector(":scope > img:not([hidden])")?.getAttribute("src") ?? null,
    load: () => all("load"),
    fail: () => all("error"),
  };
}

afterEach(unmountAll);

describe("a plugin's icon", () => {
  it("is our drawing for ours, whatever pictures its package has, and for no other scope's", async () => {
    const ours = await draw({ package: "@penguinharness/goal", icon: LINE, colorIcon: COLOR });
    expect(ours.src()).toMatch(/@penguinharness--goal\.svg/);
    const namesake = await draw({ package: "@acme/goal" });
    expect(namesake.src()).toMatch(/default\.svg/);
  });

  it("is another's full-colour picture, else its raster icon", async () => {
    expect((await draw({ package: "@acme/notes", icon: LINE, colorIcon: COLOR })).src()).toBe(
      COLOR.url,
    );
    expect((await draw({ package: "@acme/notes", icon: PNG })).src()).toBe(PNG.url);
  });

  it("is another's monochrome icon as a mask on the tile its name picks", async () => {
    const { icon, seen, load } = await draw({ package: "@acme/notes", icon: LINE });
    expect(seen()).toMatch(/default\.svg/);
    await load();
    expect(seen()).toBeNull();
    expect(icon.style.background).toBe(`var(--app-tile-${markHueOf("@acme/notes")})`);
    expect(icon.innerHTML).toContain(LINE.url);
    expect(icon.querySelector("svg")).toBeNull();
  });

  it("is the default app icon with no picture, and when a picture does not load", async () => {
    expect((await draw({ package: "@acme/none" })).src()).toMatch(/default\.svg/);
    for (const picture of [{ icon: PNG }, { icon: LINE }, { colorIcon: COLOR }]) {
      const drawn = await draw({ package: "@acme/broken", ...picture });
      await drawn.fail();
      expect(drawn.src()).toMatch(/default\.svg/);
    }
  });
});
