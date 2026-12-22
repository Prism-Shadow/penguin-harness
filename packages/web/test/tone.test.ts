/**
 * A status can be seen and read in every theme, light and dark, on the page and in an app's page.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INITIAL_THEME_ID, THEME_IDS, THEME_MODES } from "@prismshadow/penguin-ui";
import {
  analyzePack,
  composite,
  contrastRatio,
  parseColor,
  resolveThemeValue,
} from "@prismshadow/penguin-ui/testing";
import { toneDot, toneInk, toneSurface, type Tone } from "../src/lib/tone";
import { kitTokenOverlay } from "../src/lib/workbench-theme";

const TONES = Object.keys(toneInk) as Tone[];

/** The kit's names, each as the theme pack answers it. */
const kit = new Map(
  [
    ...readFileSync(
      new URL("../../kit/src/styles/theme-pack.css", import.meta.url),
      "utf8",
    ).matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm),
  ].map((m) => [m[1]!, m[2]!]),
);
const base = analyzePack(INITIAL_THEME_ID);
const LOOKS = THEME_IDS.flatMap((id) => THEME_MODES.map((mode) => ({ id, mode })));

/** `value` with every variable replaced by what it is in one look. */
function resolved(value: string, { id, mode }: (typeof LOOKS)[number]): string {
  let out = value;
  for (let hop = 0; hop < 20 && out.includes("var("); hop++)
    out = out.replace(
      /var\((--[\w-]+)\)/g,
      (_, name: string) =>
        kit.get(name) ?? resolveThemeValue(name, mode, analyzePack(id), base, null) ?? name,
    );
  // The two mixes differ by a hair; the reader of colours here knows the one in sRGB.
  return out.replace("in oklab", "in srgb");
}

/** The colour a class paints with: `text-success`, `bg-warning/12`, `text-(--name)`, `text-[…]`. */
function painted(classes: string, kind: "text" | "bg"): string {
  const found = classes.split(" ").find((c) => c.startsWith(`${kind}-`))!;
  const [, own, any, name, share] = /^\w+-(?:\((--[\w-]+)\)|\[(.+)\]|([\w-]+)(?:\/(\d+))?)$/.exec(
    found,
  )!;
  if (own !== undefined) return `var(${own})`;
  if (any !== undefined) return any.replaceAll("_", " ");
  return share === undefined
    ? `var(--${name})`
    : `color-mix(in srgb, var(--${name}) ${share}%, transparent)`;
}

describe.each(LOOKS)("a status in $id, $mode", (look) => {
  const color = (value: string) => {
    const found = parseColor(resolved(value, look));
    if (found === null) throw new Error(`${value} is ${resolved(value, look)}`);
    return found;
  };
  const canvas = color("var(--background)");
  const on = (value: string, under = canvas) =>
    contrastRatio(composite(color(value), under), under);

  it.each(TONES)("%s: a glyph, a label on its tint and a dot stand out", (tone) => {
    // A receding dot always comes with its words; it may not get fainter than it was.
    expect(on(painted(toneInk[tone], "text"))).toBeGreaterThanOrEqual(4.5);
    expect(on(painted(toneDot[tone], "bg"))).toBeGreaterThanOrEqual(tone === "muted" ? 2.6 : 3);
    const tint = composite(color(painted(toneSurface[tone], "bg")), canvas);
    expect(on(painted(toneSurface[tone], "text"), tint)).toBeGreaterThanOrEqual(4.5);
  });

  it("is handed to an app's page as an ink that can be read there", () => {
    const overlay = kitTokenOverlay((name) => resolved(`var(${name})`, look));
    for (const tone of ["danger", "success", "attention", "info"]) {
      const name = `--ui-tone-${tone}-fg`;
      expect(on(overlay[name] ?? `var(${name})`), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
