/**
 * The first paint of the home page.
 *
 * - Given a visitor's language, theme, screen and motion setting, the HTML itself asks for the
 *   picture their first screen shows, and for no other.
 * - Given a build that lost a picture, the build says so.
 * - Given a page with stylesheets, the loading picture does not wait for them, and the page does.
 */
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { firstScreenTags, stylesAfterBoot } from "../scripts/first-screen.mjs";

const NAMES = ["opening-zh", "opening-en", "phone-zh", "phone-en"]
  .flatMap((name) => [name, `${name}-light`])
  .flatMap((name) => [name, `${name}-end`]);
const manifest = Object.fromEntries(
  NAMES.map((name) => [
    `src/sections/stage/film/${name}.webp`,
    { file: `assets/${name}-hash.webp` },
  ]),
);

function visit({ stored = null as string | null, language = "en-US", dark = true, media = "" }) {
  const links: { href?: string }[] = [];
  const code = firstScreenTags(manifest, {}, "").match(/<script>(.*)<\/script>/s)![1]!;
  runInNewContext(code, {
    localStorage: { getItem: () => stored },
    navigator: { language },
    matchMedia: (query: string) => ({ matches: media !== "" && query.includes(media) }),
    document: {
      createElement: () => ({}),
      head: { append: (link: object) => links.push(link) },
      documentElement: { classList: { contains: () => dark } },
    },
  });
  return links.map((link) => link.href);
}

describe("the first screen's picture", () => {
  it.each([
    [{ language: "zh-CN" }, "opening-zh"],
    [{ language: "fr" }, "opening-en"],
    [{ language: "zh-CN", stored: "en" }, "opening-en"],
    [{ stored: "zh", media: "max-width" }, "phone-zh"],
    [{ stored: "system", language: "zh-TW", media: "max-width" }, "phone-zh"],
    [{ stored: "en", media: "reduced-motion" }, "opening-en-end"],
    [{ language: "zh-CN", dark: false }, "opening-zh-light"],
    [{ stored: "en", dark: false, media: "reduced-motion" }, "opening-en-light-end"],
  ])("%o gets %s", (visitor, picture) => {
    expect(visit(visitor)).toEqual([`/assets/${picture}-hash.webp`]);
  });

  it("stops the build when a picture is missing", () => {
    expect(() => firstScreenTags({}, {}, "")).toThrow(/first picture/);
  });
});

it("paints the loading picture before the stylesheets, and the page after them", () => {
  const sheet = '<link rel="stylesheet" crossorigin href="/a.css">';
  const html = `<head>${sheet}<title>x</title></head><body><div id="boot"></div><div id="root"></div>`;
  expect(stylesAfterBoot(html)).toBe(
    `<head><title>x</title></head><body><div id="boot"></div>${sheet}<div id="root"></div>`,
  );
});
