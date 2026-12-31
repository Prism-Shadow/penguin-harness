/**
 * The first paint of the home page.
 *
 * - Given a visitor's language, screen and motion setting, the HTML itself asks for the picture
 *   their first screen shows, and for no other.
 * - Given an address without a target, the bar starts in the stage's dark; with one, it waits.
 * - Given a build that lost a picture, the build says so.
 */
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { firstScreenTags } from "../scripts/first-screen.mjs";

const NAMES = ["opening-zh", "opening-en", "phone-zh", "phone-en"].flatMap((name) => [
  name,
  `${name}-end`,
]);
const manifest = Object.fromEntries(
  NAMES.map((name) => [
    `src/sections/stage/film/${name}.webp`,
    { file: `assets/${name}-hash.webp` },
  ]),
);

function visit({ stored = null as string | null, language = "en-US", hash = "", media = "" }) {
  const links: { href?: string }[] = [];
  const marks: string[] = [];
  const code = firstScreenTags(manifest, {}, "").match(/<script>(.*)<\/script>/s)![1]!;
  runInNewContext(code, {
    localStorage: { getItem: () => stored },
    navigator: { language },
    location: { hash },
    matchMedia: (query: string) => ({ matches: media !== "" && query.includes(media) }),
    document: {
      createElement: () => ({}),
      head: { append: (link: object) => links.push(link) },
      documentElement: { setAttribute: (name: string) => marks.push(name) },
    },
  });
  return { pictures: links.map((link) => link.href), dark: marks.includes("data-on-stage") };
}

describe("the first screen's picture", () => {
  it.each([
    [{ language: "zh-CN" }, "opening-zh"],
    [{ language: "fr" }, "opening-en"],
    [{ language: "zh-CN", stored: "en" }, "opening-en"],
    [{ stored: "zh", media: "max-width" }, "phone-zh"],
    [{ stored: "system", language: "zh-TW", media: "max-width" }, "phone-zh"],
    [{ stored: "en", media: "reduced-motion" }, "opening-en-end"],
  ])("%o gets %s", (visitor, picture) => {
    expect(visit(visitor).pictures).toEqual([`/assets/${picture}-hash.webp`]);
  });

  it("stops the build when a picture is missing", () => {
    expect(() => firstScreenTags({}, {}, "")).toThrow(/first picture/);
  });
});

it("starts dark at the top of the page only", () => {
  expect(visit({}).dark).toBe(true);
  expect(visit({ hash: "#faq" }).dark).toBe(false);
});
