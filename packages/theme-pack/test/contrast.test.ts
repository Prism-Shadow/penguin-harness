/**
 * What a reader has to tell apart, in every theme, both modes and every accent: worked out from the
 * theme packs' values, laid on what is behind them, and measured (WCAG 2). Words hold 4.5:1, marks
 * 3:1. A value that changes far from here is unreadable in one theme, where nobody looks.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  INITIAL_THEME_ID,
  THEME_ACCENT_PRESETS,
  THEME_IDS,
  THEME_MODES,
  TOKEN_NAMES,
  TONES,
} from "../../kit/src/themes/tokens.js";
import type { ThemeId, ThemeModeName, TokenName } from "../../kit/src/themes/tokens.js";
import {
  BLACK,
  WHITE,
  analyzePack,
  composite,
  contrastRatio,
  formatColor,
  parseColor,
  resolveThemeValue,
} from "../src/testing/index.js";
import type { Rgba } from "../src/testing/index.js";

const base = analyzePack(INITIAL_THEME_ID);
/** Reads a theme's colours in one mode, with one of its accents or its own (null). */
const reader = (id: ThemeId, mode: ThemeModeName, accent: string | null = null) => {
  const theme = analyzePack(id);
  const preset = accent === null ? null : theme.accents.get(accent)!;
  return (name: string): Rgba => {
    const value = resolveThemeValue(name as TokenName, mode, theme, base, preset);
    const color = value === null ? null : parseColor(value);
    if (color === null) throw new Error(`${name} = ${value} is no colour`);
    return color;
  };
};
type Read = ReturnType<typeof reader>;

const PAGES = ["--ui-canvas", "--ui-surface", "--ui-surface-muted", "--ui-inset"];
/** A ground as it is seen: the page over the window, a card over the page, a fill over a card. */
function ground(name: string, mode: ThemeModeName, read: Read): Rgba {
  const under =
    name === "--ui-canvas" || name === "--ui-shell-field"
      ? null
      : PAGES.includes(name) || name === "--ui-overlay"
        ? "--ui-canvas"
        : name.startsWith("--ui-shell-")
          ? "--ui-shell-field"
          : "--ui-surface";
  const below = under === null ? (mode === "light" ? WHITE : BLACK) : ground(under, mode, read);
  return composite(read(name), below);
}

/** Collects what is too close to its ground, so that a failure names them all. */
function checker() {
  const failures: string[] = [];
  return {
    least(fg: Rgba, bg: Rgba, min: number, what: string) {
      const ratio = contrastRatio(fg, bg);
      if (ratio < min)
        failures.push(
          `${what}: ${ratio.toFixed(2)}:1 < ${min}:1 (${formatColor(composite(fg, bg))} on ${formatColor(bg)})`,
        );
    },
    done: () => expect(failures, `\n${failures.join("\n")}\n`).toEqual([]),
  };
}

const HUES = TOKEN_NAMES.filter((name) => name.startsWith("--ui-icon-tint-"));
const themes = THEME_IDS.flatMap((id) => THEME_MODES.map((mode) => [id, mode] as const));
const accentsOf = (id: ThemeId) => [null, ...THEME_ACCENT_PRESETS[id]];

/** Ink, grounds and the least ratio. */
type Row = readonly [fg: string, on: readonly string[], min: number];
const PAIRS = (mode: ThemeModeName): readonly Row[] => [
  // Dark is held higher: a first dark at 7 and 4.5 read too dim.
  ["--ui-fg", PAGES.slice(0, 3), mode === "light" ? 7 : 11],
  ["--ui-fg-muted", PAGES.slice(0, 3), mode === "light" ? 4.5 : 6],
  ...(mode === "dark" ? [["--ui-fg-subtle", PAGES.slice(0, 3), 4.5] as const] : []),
  ["--ui-fg", ["--ui-inset", "--ui-overlay", "--ui-shell-nav-bg", "--ui-shell-main-bg"], 4.5],
  ["--ui-fg-muted", ["--ui-shell-main-bg"], 4.5],
  ["--ui-shell-fg-muted-vibrant", ["--ui-shell-nav-bg", "--ui-shell-field"], 4.5],
  ["--ui-fg-emphasis", ["--ui-canvas", "--ui-surface"], 4.5],
  ["--ui-fg-link", ["--ui-canvas", "--ui-surface"], 4.5],
  ["--ui-tone-danger-fg", [...PAGES.slice(0, 3), "--ui-overlay"], 4.5],
  ...TONES.flatMap((tone): Row[] => [
    [`--ui-tone-${tone}-fg`, [`--ui-tone-${tone}-bg`], 4.5],
    [`--ui-tone-${tone}-emphasis-fg`, [`--ui-tone-${tone}-emphasis`], 4.5],
    // The neutral mark may step back: its meaning stands beside it in words.
    ...(tone === "neutral" ? [] : [[`--ui-tone-${tone}-fg`, PAGES, 3] as const]),
  ]),
  ...HUES.map((hue): Row => [hue, [...PAGES, "--ui-shell-nav-bg"], 3]),
];
const ACCENT: readonly Row[] = [
  ["--ui-accent-fg", ["--ui-accent", "--ui-accent-hover"], 4.5],
  ["--ui-accent", ["--ui-canvas", "--ui-surface"], 3],
  ["--ui-switch-knob-on", ["--ui-accent"], 3],
];
/** Where the tint under a person's own words is held lower, by the owner's choice of its strength. */
const TINTS: Partial<Record<ThemeId, { ink: number; page?: number }>> = {
  github: { ink: 10 },
  geek: { ink: 10, page: 1.06 },
};

describe.each(themes)("%s, %s", (id, mode) => {
  const read = reader(id, mode);

  it("words and marks read on every ground they stand on", () => {
    const { least, done } = checker();
    for (const [fg, on, min] of PAIRS(mode))
      for (const bg of on) least(read(fg), ground(bg, mode, read), min, `${fg} on ${bg}`);
    // The switch's knob, or its edge where a theme keeps a pale one.
    const track = ground("--ui-switch-track", mode, read);
    const knobs = ["--ui-switch-knob", "--ui-switch-knob-line"].map(read);
    const knob = knobs.sort((a, b) => contrastRatio(b, track) - contrastRatio(a, track))[0]!;
    least(knob, track, 3, "the switch's knob");
    // A chart's marks, or their outline where a theme draws them pale.
    const style = (name: string) =>
      resolveThemeValue(name as TokenName, mode, analyzePack(id), base) ?? "";
    const outline =
      Number.parseFloat(style("--ui-chart-bar-stroke")) >= 1
        ? parseColor(style("--ui-chart-bar-stroke-color"))
        : null;
    const canvas = ground("--ui-canvas", mode, read);
    for (const series of [1, 2, 3, 4, 5, 6, 7, 8, "ref"]) {
      const color = read(`--ui-chart-${series}`);
      const edge = outline !== null && contrastRatio(outline, canvas) >= 3 ? outline : color;
      least(edge, canvas, 3, `chart ${series}`);
    }
    done();
  });

  it("every accent reads, as a button, a mark and under a person's own words", () => {
    const { least, done } = checker();
    for (const accent of accentsOf(id)) {
      const own = reader(id, mode, accent);
      const said = accent ?? "its own accent";
      for (const [fg, on, min] of ACCENT)
        for (const bg of on) least(own(fg), ground(bg, mode, own), min, `${said}: ${fg} on ${bg}`);
      const tint = own("--ui-accent-tint");
      const held = mode === "dark" ? TINTS[id] : undefined;
      expect(tint.a, said).toBe(1);
      least(own("--ui-fg"), tint, held?.ink ?? (mode === "light" ? 7 : 11), `${said}: words`);
      const canvas = ground("--ui-canvas", mode, own);
      least(canvas, tint, held?.page ?? 1.08, `${said}: the tint on the page`);
      // Over a picture it is the same tint with the page's colour taken away.
      const laid = composite(own("--ui-accent-muted"), canvas);
      for (const c of ["r", "g", "b"] as const)
        expect(Math.abs(laid[c] - tint[c]), `${said}: the wash`).toBeLessThanOrEqual(1);
    }
    done();
  });
});

const kitStyle = (file: string) =>
  readFileSync(new URL(`../../kit/src/styles/${file}`, import.meta.url), "utf8");
const BRIDGE = kitStyle("theme-pack.css");
const TOKENS = (() => {
  const css = kitStyle("tokens.css");
  const dark = css.indexOf("\n.dark {");
  const values = (text: string) =>
    new Map([...text.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map((m) => [m[1]!, m[2]!]));
  const light = values(css.slice(0, dark));
  return { light, dark: new Map([...light, ...values(css.slice(dark))]) };
})();
const found = (css: string, pattern: RegExp) => {
  const m = pattern.exec(css);
  if (m === null) throw new Error(`${pattern} is not in the kit's sheet`);
  return m.slice(1);
};

/** A sidebar row's ground, under the pointer and as the current one: black or white over the column. */
const rowsOn = (column: Rgba, mode: ThemeModeName) => {
  const [row] = found(
    kitStyle("style-penguin.css"),
    /\.pk-sidebar-menu-button \{[^}]*?@apply ([^;]+);/,
  );
  const [full] = found(TOKENS[mode].get("--sidebar-accent")!, /\/ ([\d.]+)\)$/);
  const filled = (state: string) => {
    const [part] = found(
      row!,
      new RegExp(`(?:^|\\s)${state}:bg-sidebar-accent(?:/(\\d+))?(?=\\s)`),
    );
    const a = (Number(full) * Number(part ?? 100)) / 100;
    return composite({ ...(mode === "light" ? BLACK : WHITE), a }, column);
  };
  return { hover: filled("not-data-active:hover"), current: filled("data-active") };
};
/** How much of the quiet ink is left in small words on a row with a fill. */
const ROW_MUTED =
  1 -
  Number(
    found(
      BRIDGE,
      /\[data-sidebar="menu-button"\]:is\(:hover, :active, \[data-active\]\) \{\s*--muted-foreground:\s*color-mix\(\s*in srgb,[^%]*?calc\((\d+)%/,
    )[0],
  ) /
    100;

/**
 * What macOS paints behind the sidebar over a plain desktop of each colour: measured in the active
 * window, the only one that lets the desktop through; `inactive` is the grey of every other one.
 */
const MATERIAL: Record<ThemeModeName, Record<string, string>> = {
  light: {
    white: "#e5e4e3",
    black: "#cbcaca",
    red: "#e7ccc9",
    blue: "#cbd0e0",
    inactive: "#ebeae9",
  },
  dark: {
    white: "#555453",
    black: "#282727",
    red: "#582124",
    blue: "#222b53",
    inactive: "#2f2e2d",
  },
};

/** The column's tint and quiet inks at one place of the transparency slider, as the kit mixes them. */
function sidebarAt(
  clarity: number,
  mode: ThemeModeName,
  own: { tint: Rgba; field: Rgba; muted: Rgba },
  ink: Rgba,
) {
  const at = BRIDGE.indexOf(`:root[data-theme][data-vibrancy]${mode === "dark" ? ".dark" : ""} {`);
  const part = (name: string) => {
    const [value, unit] = found(BRIDGE.slice(at), new RegExp(`\\s${name}: ([\\d.]+)(%?);`));
    return Number(value) / (unit === "%" ? 100 : 1);
  };
  const { tint, field, muted } = own;
  const clear = Math.max(0, clarity);
  const solid = Math.max(0, -clarity);
  // It takes nearly all of a grey tint, and less the more colour a tint has.
  const spread = Math.max(tint.r, tint.g, tint.b) - Math.min(tint.r, tint.g, tint.b);
  const takes = Math.min(
    Math.max(part("--clear-tint"), 1 - (9 * spread) / 255),
    part("--clear-grey"),
  );
  const kept = tint.a * (1 - clear * takes) * (1 - solid);
  const a = kept + solid;
  const mix = (c: "r" | "g" | "b") => (tint[c] * kept + field[c] * solid) / a;
  const quiet = composite({ ...muted, a: 1 - clear * part("--clear-ink") }, ink);
  return {
    fill: { r: mix("r"), g: mix("g"), b: mix("b"), a },
    quiet,
    small: composite({ ...quiet, a: ROW_MUTED - clear * part("--clear-row") }, ink),
  };
}

describe("the sidebar over the desktop, from hidden to clear", () => {
  const frost = THEME_MODES.map((mode) => {
    const read = reader(INITIAL_THEME_ID, mode);
    const own = {
      tint: read("--ui-shell-nav-vibrant"),
      field: read("--ui-shell-field"),
      muted: read("--ui-shell-fg-muted-vibrant"),
    };
    return { name: `Frost ${mode}`, mode, own, frost: true };
  });
  // Colours of the reader's own, with the quiet ink the app takes for them (own-theme.ts).
  const chosen = (
    [
      ["light", "#b9d3f5", "#595a5a", 0x73, 0.74],
      ["light", "#f5c2d0", "#575758", 0x73, 0.74],
      ["dark", "#3a1526", "#a5a5a6", 0x80, 0.87],
    ] as const
  ).map(([mode, color, muted, part, over]) => {
    const field = parseColor(color)!;
    const ink = reader(INITIAL_THEME_ID, mode)("--ui-fg");
    const own = {
      tint: { ...field, a: part / 255 },
      field,
      muted: composite({ ...parseColor(muted)!, a: over }, ink),
    };
    return { name: color, mode, own, frost: false };
  });

  it.each([...frost, ...chosen])("$name: every word reads over every desktop", (column) => {
    const { mode, own } = column;
    const read = reader(INITIAL_THEME_ID, mode);
    const ink = read("--ui-fg");
    const { least, done } = checker();
    for (let clarity = -1; clarity <= 1; clarity += 0.125)
      for (const [desktop, color] of Object.entries(MATERIAL[mode])) {
        const behind = parseColor(color)!;
        const { fill, quiet, small } = sidebarAt(clarity, mode, own, ink);
        const seen = composite(fill, behind);
        const { hover, current } = rowsOn(seen, mode);
        const at = `at ${clarity} over ${desktop}`;
        least(ink, seen, 4.5, `ink ${at}`);
        least(quiet, seen, 4.5, `quiet ${at}`);
        least(small, hover, 4.5, `small under the pointer ${at}`);
        least(ink, current, 4.5, `ink on the current row ${at}`);
        least(quiet, current, 3, `a mark on the current row ${at}`);
        least(current, seen, 1.18, `the current row ${at}`);
        least(own.muted, seen, 3, `the window's buttons ${at}`);
        // On a dark colour of one's own it is a little under 4.5 already; the slider keeps it there.
        const rest = sidebarAt(0, mode, own, ink);
        const row = rowsOn(composite(rest.fill, behind), mode).current;
        const min = column.frost ? 4.5 : Math.min(4.5, contrastRatio(rest.small, row) - 0.005);
        least(small, current, min, `small on the current row ${at}`);
        if (!column.frost) continue;
        for (const tone of ["success", "danger", "info"])
          least(read(`--ui-tone-${tone}-fg`), seen, 3, `${tone} ${at}`);
        if (clarity <= 0) for (const hue of HUES) least(read(hue), seen, 3, `${hue} ${at}`);
      }
    done();
  });
});

describe("over the reader's own picture", () => {
  const block = BRIDGE.slice(BRIDGE.indexOf("[data-wallpaper]"));
  const mix = (name: string, css = block) => {
    const [token, percent] = found(
      css,
      new RegExp(`\\s${name}: color-mix\\(in srgb, var\\((--[\\w-]+)\\) (\\d+)%`),
    );
    return { token: token!, part: Number(percent) / 100 };
  };
  const onRow = mix("--muted-foreground", block.slice(block.indexOf("[data-active]")));

  // Black and white are as far as a picture can pull a fill.
  it.each(themes)("%s, %s: words read, and the picture shows", (id, mode) => {
    const read = reader(id, mode);
    const { least, done } = checker();
    const ink = read("--ui-fg");
    const over = ({ token, part }: { token: string; part: number }, under: Rgba) =>
      composite({ ...read(token), a: part }, under);
    for (const name of ["--sidebar-over-picture", "--card-over-picture", "--muted-over-picture"]) {
      const planes = [BLACK, WHITE].map((picture) => over(mix(name), picture));
      for (const plane of planes) {
        least(ink, plane, 4.5, `ink on ${name}`);
        least(over(mix("--muted-foreground-over-picture"), ink), plane, 4.5, `quiet on ${name}`);
        if (name !== "--sidebar-over-picture") {
          least(read("--ui-tone-attention-fg"), plane, 3, `a warning on ${name}`);
          continue;
        }
        const { current } = rowsOn(plane, mode);
        least(composite({ ...over(mix("--warning"), ink), a: 0.5 }, ink), plane, 3, "waiting");
        least(ink, current, 4.5, "ink on the current row");
        least(over(onRow, ink), current, 4.5, "small on the current row");
        least(current, plane, 1.18, "the current row");
      }
      const shown = Math.abs(planes[0]!.g - planes[1]!.g);
      expect(shown, name).toBeGreaterThanOrEqual(name === "--sidebar-over-picture" ? 25 : 40);
    }
    done();
  });
});

/** The kit writes the colours for kinds as `oklch(L C H)`. */
const paint = (l: number, c: number, h: number, a = 1): Rgba => ({
  ...parseColor(`oklch(${l} ${c} ${h})`)!,
  a,
});

it.each(themes)("%s, %s: the seven colours for kinds read on their pale ground", (id, mode) => {
  const read = reader(id, mode);
  const { least, done } = checker();
  const number = (name: string) => Number.parseFloat(TOKENS[mode].get(name)!);
  for (let kind = 1; kind <= 7; kind++) {
    const [l, c, h] = found(
      TOKENS[mode].get(`--kind-${kind}`)!,
      /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/,
    ).map(Number) as [number, number, number];
    for (const bg of [
      ...PAGES.slice(1, 3),
      "--ui-shell-main-bg",
      "--ui-overlay",
      "--ui-shell-field",
    ]) {
      const pale = composite(paint(l, c, h, number("--tint-share") / 100), ground(bg, mode, read));
      for (const [what, min] of [
        ["word", 4.5],
        ["mark", 3],
      ] as const) {
        const ink = paint(number(`--tint-${what}`), c * number(`--tint-${what}-chroma`), h);
        least(ink, pale, min, `${what} of kind ${kind} on ${bg}`);
      }
    }
  }
  done();
});
