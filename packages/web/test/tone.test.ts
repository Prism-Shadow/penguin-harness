/**
 * A status can be seen and read in every theme, light and dark, on the page and in an app's page.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { INITIAL_THEME_ID, THEME_IDS, THEME_MODES } from "@prismshadow/penguin-kit/themes";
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

/**
 * The kit's names, each as the theme pack answers it on the page. Further down the file answers a
 * few again for a desktop window's material, so the first answer stands.
 */
const kit = new Map(
  [
    ...readFileSync(
      new URL("../../kit/src/styles/theme-pack.css", import.meta.url),
      "utf8",
    ).matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm),
  ]
    .reverse()
    .map((m) => [m[1]!, m[2]!]),
);
/** The inks for a pale ground, `text-success-ink` and its like, are colours of the kit's own tokens. */
for (const [, name, value] of readFileSync(
  new URL("../../kit/src/styles/tokens.css", import.meta.url),
  "utf8",
).matchAll(/^\s*--color-([\w-]+-ink):\s*(color-mix[^;]+);/gm))
  kit.set(`--${name}`, value!);
const base = analyzePack(INITIAL_THEME_ID);
const LOOKS = THEME_IDS.flatMap((id) => THEME_MODES.map((mode) => ({ id, mode })));

const kitTokens = readFileSync(new URL("../../kit/src/styles/tokens.css", import.meta.url), "utf8");
/** A share the kit mixes a colour with: the first in tokens.css is light's, the last is dark's. */
function mixShare(name: string, mode: (typeof THEME_MODES)[number]): string | undefined {
  const found = [...kitTokens.matchAll(new RegExp(`^\\s*${name}:\\s*(\\d+%);`, "gm"))];
  return found.at(mode === "dark" ? -1 : 0)?.[1];
}

/** `value` with every variable replaced by what it is in one look. */
function resolved(value: string, { id, mode }: (typeof LOOKS)[number]): string {
  let out = value;
  for (let hop = 0; hop < 20 && out.includes("var("); hop++)
    out = out.replace(
      /var\((--[\w-]+)\)/g,
      (_, name: string) =>
        kit.get(name) ??
        resolveThemeValue(name, mode, analyzePack(id), base, null) ??
        mixShare(name, mode) ??
        name,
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
  // A colour the kit mixes itself (`success-ink`) stands beside its utilities, in tokens.css.
  const mixed = new RegExp(`^\\s*--color-${name}:\\s*(color-mix\\([^;]+);`, "m").exec(
    kitTokens,
  )?.[1];
  if (mixed !== undefined && share === undefined) return mixed;
  return share === undefined
    ? `var(--${name})`
    : `color-mix(in srgb, var(--${name}) ${share}%, transparent)`;
}

/** A kit class as style-penguin.css paints it: what it applies at rest, dark first where it says so. */
const kitCss = readFileSync(
  new URL("../../kit/src/styles/style-penguin.css", import.meta.url),
  "utf8",
);
function applied(selector: string, mode: (typeof THEME_MODES)[number]): string {
  const body = kitCss.slice(kitCss.indexOf(`\n  ${selector} {`));
  const classes = /@apply ([^;]+);/.exec(body)![1]!.split(" ");
  const dark = classes.filter((c) => c.startsWith("dark:")).map((c) => c.slice("dark:".length));
  return [...(mode === "dark" ? dark : []), ...classes].join(" ");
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

  it.each(["success", "warning", "info", "destructive"])(
    "the kit's %s badge can be read on the page, a card and a popup",
    (variant) => {
      const classes = applied(`.pk-badge-variant-${variant}`, look.mode);
      for (const under of ["--background", "--card", "--popover"]) {
        const surface = composite(color(`var(${under})`), canvas);
        const tint = composite(color(painted(classes, "bg")), surface);
        expect(on(painted(classes, "text"), tint), under).toBeGreaterThanOrEqual(4.5);
      }
    },
  );

  it("the mark of a warning stands out on every ground, and in light is paler than its text", () => {
    for (const ground of ["background", "card", "popover", "muted", "accent", "sidebar"]) {
      const under = composite(color(`var(--${ground})`), canvas);
      const mark = on("var(--warning-mark)", under);
      expect(mark, ground).toBeGreaterThanOrEqual(3);
      if (look.mode === "light") expect(mark).toBeLessThan(on("var(--warning-ink)", under));
    }
  });

  it("is handed to an app's page as an ink that can be read there", () => {
    const overlay = kitTokenOverlay((name) => resolved(`var(${name})`, look));
    for (const tone of ["danger", "success", "attention", "info"]) {
      const name = `--ui-tone-${tone}-fg`;
      expect(on(overlay[name] ?? `var(${name})`), name).toBeGreaterThanOrEqual(4.5);
    }
  });
});
