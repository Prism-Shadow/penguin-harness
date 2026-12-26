/**
 * WCAG 2 contrast of the theme tokens, computed from the theme packs (packages/kit/src/themes/<id>/).
 *
 * The web app used to record its ratios in comments beside `tone.ts`, measured against the two
 * surfaces it had. Three themes × two modes each bring their own surfaces, and a comment cannot
 * follow a value that changes in a file three directories away — so the pairs a reader actually
 * sees are resolved here from the CSS, composited onto what sits behind them, and measured.
 *
 * The pairs (A-architecture §7.2, plus the text pairs every surface implies):
 * - text: `fg` on every surface and the overlay, `fg-muted` on the page surfaces, the link on the
 *   page — 4.5:1;
 * - a tone's ink (`tone-*-fg`) as a glyph or status word on the four page surfaces — 3:1, except
 *   `neutral`, the one tone allowed to recede where its meaning is already in text;
 * - a decorative icon's hue (`icon-tint-*`) as a mark on the four page surfaces and on the
 *   navigation column — 3:1, in every theme, whether or not its recipe paints decorative icons
 *   in them;
 * - the danger ink as a sentence, an error under a field or on a card, on the page surfaces and the
 *   overlay — 4.5:1;
 * - a tone's ink on its own tint (`tone-*-bg`, a badge) and a solid badge's label on its fill — 4.5:1;
 * - the accent's label on the accent at rest and on hover (the primary button) — 4.5:1 — and the
 *   accent as a mark on the page and the card (a selected row's `>`, a link-coloured glyph) —
 *   3:1; both for the theme's own accent and, in the second suite, for every preset the theme
 *   lists, overlaid on the theme's values for that mode (a dark lift included);
 *   and, where a pack draws its decorative icons in the accent, every preset as a mark on the
 *   navigation column — 3:1;
 * - text and muted text on the shell's two columns, composited onto the field behind the window
 *   (Frost's navigation column is translucent glass on the field) — 4.5:1;
 * - the calm dark (2026-09-29, raised the same day after the owner found the first pass too
 *   dim): in dark, body text at 11:1 or better on the three page surfaces, the muted ink at
 *   6:1 and the subtle ink at 4.5:1; light keeps 7:1 and 4.5:1; the emphasis ink at 4.5:1 in
 *   both;
 * - the switch: its knob on the off track — 3:1, the knob itself or its hairline edge
 *   (`knob-line` over the track) — and, for the theme's accent and every preset, the `knob-on`
 *   on the accent — 3:1, so the knob never vanishes on a near-white dark accent;
 * - the accent's tint, the fill under the person's own words (the user bubble, the steering
 *   chip), for the theme's accent and every preset: body text on it, the steering label's
 *   included, at the page's body-text floor, the tint off the canvas at 1.08:1 so the bubble is
 *   there at all — a tint below a floor is named in TINT_SHORTFALLS, as EXCEPTIONS names a pair
 *   — and the accent's wash laid on the canvas landing on the tint, so a bubble on an image the
 *   page's colour looks as it does on the page.
 * - a pack that lays its navigation column translucent over the macOS sidebar material: the inks
 *   and the icon hues on what that comes to, over a white, a black, a red and a blue desktop and
 *   in a window without the focus, and that the column keeps its grey over each of them, with a
 *   trace of the desktop.
 * - what lies on the user's own picture (the sidebar, a message, a notice, an approval): the ink
 *   and the secondary text at 4.5:1 and a mark at 3:1 over a black and over a white picture, and
 *   that the picture shows through.
 *
 * - the kit's colours for kinds and its colour of a control that is on, as tokens.css and
 *   theme-pack.css give them: words on a colour's pale ground at 4.5:1 and marks at 3:1, and a
 *   control where it stands at 3:1 with its tick at 3:1, for the packs' accents and every preset.
 *
 * `fg-subtle` has no floor in light — placeholder and disabled ink, which WCAG exempts, and
 * Primer's is the app's — and holds 4.5:1 in dark, where timestamps and meta text read from it.
 *
 * A pair a theme cannot meet yet goes in EXCEPTIONS with the reason and the wave that fixes it; an
 * exception that has started passing fails the suite until it is removed.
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
  analyzeThemeFile,
  composite,
  contrastRatio,
  formatColor,
  parseColor,
  resolveThemeValue,
} from "../src/testing/index.js";
import type { AccentPresetRules, Rgba, ThemeFileAnalysis } from "../src/testing/index.js";

/** The tints of decorative icons, by the names the contract gives them. */
const ICON_TINT_NAMES = TOKEN_NAMES.filter((name) => name.startsWith("--ui-icon-tint-")).map(
  (name) => name.slice("--ui-icon-tint-".length),
);

interface Pair {
  readonly fg: TokenName;
  readonly bg: TokenName;
  readonly min: number;
}

interface ContrastException {
  readonly theme: ThemeId;
  readonly mode: ThemeModeName;
  readonly fg: TokenName;
  readonly bg: TokenName;
  /** Why the pair is below its floor today. */
  readonly reason: string;
  /** The wave or PR that lifts it. */
  readonly until: string;
}

/**
 * Known shortfalls. Empty is the goal, and it is empty: the last entries — Primer's white knob on
 * its gray-200 track, and its light chart palette at the 500 steps — were lifted on 2026-09-30
 * (a gray-500 hairline on the knob, which the switch check measures as its edge; the 600 steps
 * for the light series). An entry names its fix and the wave that lifts it.
 */
const EXCEPTIONS: readonly ContrastException[] = [];

const PAGE_SURFACES = ["--ui-canvas", "--ui-surface", "--ui-surface-muted", "--ui-inset"] as const;

/**
 * What an accent must clear, the theme's own or a preset's: its label on it, and it as a mark,
 * and the switch knob on it (the on track).
 */
const ACCENT_PAIRS: readonly Pair[] = [
  { fg: "--ui-accent-fg", bg: "--ui-accent", min: 4.5 },
  { fg: "--ui-accent-fg", bg: "--ui-accent-hover", min: 4.5 },
  { fg: "--ui-accent", bg: "--ui-canvas", min: 3 },
  { fg: "--ui-accent", bg: "--ui-surface", min: 3 },
  { fg: "--ui-switch-knob-on", bg: "--ui-accent", min: 3 },
];

/**
 * The packs that draw their decorative icons in the accent: there the accent is a mark on the
 * navigation column too, in every preset the pack lists.
 */
const ACCENT_ICON_PACKS: readonly ThemeId[] = [];
const accentPairs = (id: ThemeId): readonly Pair[] =>
  ACCENT_ICON_PACKS.includes(id)
    ? [...ACCENT_PAIRS, { fg: "--ui-accent", bg: "--ui-shell-nav-bg", min: 3 }]
    : ACCENT_PAIRS;

/**
 * The ink floors on the three page surfaces, per mode. Light keeps the WCAG floors and exempts
 * the subtle ink (placeholders and disabled text; Primer's is the app's). Dark is held higher
 * on purpose: a first calm dark at 7 / 4.5 read too dim to the owner (2026-09-29), so body text
 * holds 11:1, the muted ink 6:1 and the subtle ink — timestamps, placeholders, meta — 4.5:1.
 */
const INK_FLOORS: Readonly<Record<ThemeModeName, ReadonlyArray<readonly [TokenName, number]>>> = {
  light: [
    ["--ui-fg", 7],
    ["--ui-fg-muted", 4.5],
  ],
  dark: [
    ["--ui-fg", 11],
    ["--ui-fg-muted", 6],
    ["--ui-fg-subtle", 4.5],
  ],
};
const INK_SURFACES = ["--ui-canvas", "--ui-surface", "--ui-surface-muted"] as const;

/**
 * The ink on the accent's tint, per mode: the page's floor for body text. The bubble's text and
 * the steering chip's label are both the body ink — the owner darkened the label from the muted
 * ink so it reads on the tint (2026-10-19) — and the chip's glyph is a mark, not text.
 */
const TINT_INK_FLOORS: Readonly<
  Record<ThemeModeName, ReadonlyArray<readonly [TokenName, number]>>
> = {
  light: INK_FLOORS.light.filter(([fg]) => fg === "--ui-fg"),
  dark: INK_FLOORS.dark.filter(([fg]) => fg === "--ui-fg"),
};

/** How far the tint must stand off the canvas: Primer's gray-100 bubble on white is 1.10:1. */
const TINT_STANDS_OFF = 1.08;

interface TintShortfall {
  readonly theme: ThemeId;
  readonly mode: ThemeModeName;
  /** The ink on the tint, or `--ui-canvas` for the tint's stand-off from the page. */
  readonly pair: TokenName;
  /** The least ratio held in the floor's place, on every accent the theme lists. */
  readonly holds: number;
  /** Why the tint is below the floor, with the neutral bubble's ratio it replaced. */
  readonly reason: string;
  readonly until: string;
}

/**
 * Where the tint is below its floor, kept by the owner's call (2026-10-19): the strengths stay
 * 8 % of the accent in light, 10 % in dark and 12 % for Primer's presets, and body text on a dark
 * tint holds about 10:1, above AAA's 7:1 — the neutral bubble the tint replaced was below the
 * same floor too. An entry no accent needs any more fails the suite until it is removed.
 */
const UNTIL_TINT_FLOORS = "kept by the owner's call on the tint's strengths (2026-10-19)";
const NEAR_WHITE =
  "the theme's own dark accent is a near-white, so its 10 % tint is as light as the gray-800 bubble it replaced";
const TINT_SHORTFALLS: readonly TintShortfall[] = [
  {
    theme: "github",
    mode: "dark",
    pair: "--ui-fg",
    holds: 10,
    reason: `${NEAR_WHITE} (10.06:1; the bubble 10.41:1)`,
    until: UNTIL_TINT_FLOORS,
  },
  {
    theme: "geek",
    mode: "dark",
    pair: "--ui-fg",
    holds: 10,
    reason: `${NEAR_WHITE} (10.15:1; the bubble 10.99:1); gold, phosphor and cyan lift the page a little too (10.75-10.96:1)`,
    until: UNTIL_TINT_FLOORS,
  },
  {
    theme: "geek",
    mode: "dark",
    pair: "--ui-canvas",
    holds: 1.06,
    reason:
      "orange, a saturated red-orange kept unlifted in dark, tints the near-black page by hue more than by lightness (1.07:1, a dark brick)",
    until: UNTIL_TINT_FLOORS,
  },
];

const pairsFor = (mode: ThemeModeName): readonly Pair[] => [
  ...[...PAGE_SURFACES, "--ui-overlay" as const].map((bg) => ({
    fg: "--ui-fg" as const,
    bg,
    min: 4.5,
  })),
  ...INK_FLOORS[mode].flatMap(([fg, min]) => INK_SURFACES.map((bg) => ({ fg, bg, min }))),
  ...(["--ui-canvas", "--ui-surface"] as const).map((bg) => ({
    fg: "--ui-fg-emphasis" as const,
    bg,
    min: 4.5,
  })),
  // The knob on the off track is measured by `knobReads` below: the knob, or its hairline edge.
  ...(["--ui-canvas", "--ui-surface"] as const).map((bg) => ({
    fg: "--ui-fg-link" as const,
    bg,
    min: 4.5 as const,
  })),
  ...TONES.filter((tone) => tone !== "neutral").flatMap((tone) =>
    PAGE_SURFACES.map((bg) => ({ fg: `--ui-tone-${tone}-fg` as TokenName, bg, min: 3 as const })),
  ),
  ...(["--ui-canvas", "--ui-surface", "--ui-surface-muted", "--ui-overlay"] as const).map((bg) => ({
    fg: "--ui-tone-danger-fg" as const,
    bg,
    min: 4.5 as const,
  })),
  // Where decorative icons sit: a page's empty state and group headers, and the nav column.
  ...ICON_TINT_NAMES.flatMap((tint) => {
    const fg = `--ui-icon-tint-${tint}` as TokenName;
    return [
      ...PAGE_SURFACES.map((bg) => ({ fg, bg, min: 3 as const })),
      { fg, bg: "--ui-shell-nav-bg" as const, min: 3 as const },
    ];
  }),
  ...TONES.flatMap((tone) => [
    {
      fg: `--ui-tone-${tone}-fg` as TokenName,
      bg: `--ui-tone-${tone}-bg` as TokenName,
      min: 4.5 as const,
    },
    {
      fg: `--ui-tone-${tone}-emphasis-fg` as TokenName,
      bg: `--ui-tone-${tone}-emphasis` as TokenName,
      min: 4.5 as const,
    },
  ]),
  ...ACCENT_PAIRS,
  // The navigation column has a muted ink of its own (the kit's `--sidebar-muted-foreground`).
  { fg: "--ui-fg", bg: "--ui-shell-nav-bg", min: 4.5 },
  { fg: "--ui-shell-fg-muted-vibrant", bg: "--ui-shell-nav-bg", min: 4.5 },
  { fg: "--ui-fg", bg: "--ui-shell-main-bg", min: 4.5 },
  { fg: "--ui-fg-muted", bg: "--ui-shell-main-bg", min: 4.5 },
];

/**
 * What a background token is painted over: the page over the UA canvas, surfaces over the page,
 * fills (an accent, a tint, the switch's track) over a surface, the shell's field over the UA
 * canvas and its columns over the field.
 */
function layerBelow(bg: TokenName): TokenName | "base" {
  if (bg === "--ui-canvas" || bg === "--ui-shell-field") return "base";
  if ((PAGE_SURFACES as readonly string[]).includes(bg) || bg === "--ui-overlay")
    return "--ui-canvas";
  if (bg === "--ui-shell-nav-bg" || bg === "--ui-shell-main-bg") return "--ui-shell-field";
  return "--ui-surface";
}

type Resolve = (name: TokenName) => Rgba | string;

/** The opaque colour a background token shows, composited down its layers; a string is an error. */
function opaqueBackground(bg: TokenName, mode: ThemeModeName, resolve: Resolve): Rgba | string {
  const color = resolve(bg);
  if (typeof color === "string") return color;
  const below = layerBelow(bg);
  // The page sits on the UA canvas.
  const under =
    below === "base" ? (mode === "light" ? WHITE : BLACK) : opaqueBackground(below, mode, resolve);
  if (typeof under === "string") return under;
  return composite(color, under);
}

function measure(
  pair: Pair,
  mode: ThemeModeName,
  resolve: Resolve,
): { ratio: number; detail: string } | string {
  const fg = resolve(pair.fg);
  if (typeof fg === "string") return fg;
  const bg = opaqueBackground(pair.bg, mode, resolve);
  if (typeof bg === "string") return bg;
  const ratio = contrastRatio(fg, bg);
  return { ratio, detail: `${formatColor(composite(fg, bg))} on ${formatColor(bg)}` };
}

/** A built-in pack's analysis, or null while it is still a stub. */
function themeAnalysis(id: ThemeId): ThemeFileAnalysis | null {
  const analysis = analyzePack(id);
  return analysis.isStub ? null : analysis;
}

/**
 * The base pack, Frost, whose values every pack's root also matches (in `ui-base`): a pair a pack
 * leaves to it is measured on Frost's value, composited the way the page composites it.
 */
const baseTheme = themeAnalysis(INITIAL_THEME_ID) ?? analyzeThemeFile("", INITIAL_THEME_ID);

/** The series colours and the reference line: the marks a chart draws on the page. */
const SERIES_TOKENS = [
  "--ui-chart-1",
  "--ui-chart-2",
  "--ui-chart-3",
  "--ui-chart-4",
  "--ui-chart-5",
  "--ui-chart-6",
  "--ui-chart-7",
  "--ui-chart-8",
  "--ui-chart-ref",
] as const;

/**
 * Whether a series reads on the canvas: a bar, a line or a point must clear WCAG's 3:1 for a
 * graphical object. A theme may draw its bars pale (`--ui-chart-bar-opacity` under 1) so long
 * as the full series colour still clears the floor — the bar's outline (`--ui-chart-bar-stroke`
 * of at least 1px, in the series colour or a colour of the theme's) and every line and point
 * carry it at full strength, so a mark's edge reads even where its fill is soft. So a series
 * passes when its colour clears 3:1, or when its outline is at least 1px wide and does. The
 * result names the ratios so a failure says which of the two fell short.
 */
function seriesReads(
  token: (typeof SERIES_TOKENS)[number],
  mode: ThemeModeName,
  theme: ThemeFileAnalysis,
): { ok: boolean; detail: string } {
  const resolve: Resolve = (name) => {
    const value = resolveThemeValue(name, mode, theme, baseTheme);
    if (value === null) return `${name} does not resolve to a value`;
    return parseColor(value) ?? `${name} = \`${value}\` is not a colour this suite can read`;
  };
  const series = resolve(token);
  const canvas = opaqueBackground("--ui-canvas", mode, resolve);
  if (typeof series === "string") return { ok: false, detail: series };
  if (typeof canvas === "string") return { ok: false, detail: canvas };
  const direct = contrastRatio(series, canvas);
  const strokeWidth = Number.parseFloat(
    resolveThemeValue("--ui-chart-bar-stroke", mode, theme, baseTheme) ?? "0",
  );
  const strokeSpec = resolveThemeValue("--ui-chart-bar-stroke-color", mode, theme, baseTheme);
  const outlineColor =
    strokeSpec === null || strokeSpec.trim() === "series" ? series : parseColor(strokeSpec);
  const outline =
    strokeWidth >= 1 && outlineColor !== null ? contrastRatio(outlineColor, canvas) : null;
  const colors = `${formatColor(series)} on ${formatColor(canvas)}`;
  const edge = outline === null ? "no outline" : `outline ${outline.toFixed(2)}:1`;
  return {
    ok: direct >= 3 || (outline !== null && outline >= 3),
    detail: `${token}: ${direct.toFixed(2)}:1 on the canvas (${colors}), ${edge}`,
  };
}

describe("theme contrast", () => {
  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id);
    if (theme === null) {
      it.skip(`src/themes/${id}/ — PENDING, contrast not checked: no tokens declared yet`, () => {});
      continue;
    }
    for (const mode of THEME_MODES) {
      const resolve: Resolve = (name) => {
        const value = resolveThemeValue(name, mode, theme, baseTheme);
        if (value === null) return `${name} does not resolve to a value`;
        return parseColor(value) ?? `${name} = \`${value}\` is not a colour this suite can read`;
      };
      const excepted = (pair: Pair) =>
        EXCEPTIONS.find(
          (e) => e.theme === id && e.mode === mode && e.fg === pair.fg && e.bg === pair.bg,
        );

      it(`${id} ${mode}: every listed pair clears its floor`, () => {
        const failures: string[] = [];
        for (const pair of pairsFor(mode)) {
          const result = measure(pair, mode, resolve);
          const name = `${pair.fg} on ${pair.bg}`;
          if (typeof result === "string") failures.push(`${name}: ${result}`);
          else if (result.ratio < pair.min && excepted(pair) === undefined) {
            failures.push(
              `${name}: ${result.ratio.toFixed(2)}:1 < ${pair.min}:1 (${result.detail})`,
            );
          }
        }
        // Joined into the message: vitest elides long arrays in a diff, and the list is the finding.
        expect(failures, `\n${failures.join("\n")}\n`).toEqual([]);
      });

      it(`${id} ${mode}: carries no exception that has started passing`, () => {
        const stale = EXCEPTIONS.filter((e) => e.theme === id && e.mode === mode).filter((e) => {
          const pair = pairsFor(mode).find((p) => p.fg === e.fg && p.bg === e.bg);
          if (pair === undefined) {
            // A series exception is stale once the series reads, itself or by its outline.
            const series = SERIES_TOKENS.find((token) => token === e.fg);
            return series === undefined || e.bg !== "--ui-canvas"
              ? true
              : seriesReads(series, mode, theme).ok;
          }
          const result = measure(pair, mode, resolve);
          return typeof result !== "string" && result.ratio >= pair.min;
        });
        const names = stale.map((e) => `${e.fg} on ${e.bg} (${e.until})`);
        expect(names, `remove from EXCEPTIONS:\n${names.join("\n")}\n`).toEqual([]);
      });
    }
  }
});

const kitStyle = (file: string) =>
  readFileSync(new URL(`../../kit/src/styles/${file}`, import.meta.url), "utf8");

/** The fill the kit lays on a sidebar row: black in light, white in dark, how much of it for each state (0 to 1). */
const ROW_FILL = (() => {
  const tokens = kitStyle("tokens.css");
  const row = /\.pk-sidebar-menu-button \{[^}]*?@apply ([^;]+);/.exec(
    kitStyle("style-penguin.css"),
  )![1]!;
  const part = (state: string) => {
    const [, percent] = new RegExp(`(?:^|\\s)${state}:bg-sidebar-accent(?:/(\\d+))?(?=\\s)`).exec(
      row,
    )!;
    return Number(percent ?? 100) / 100;
  };
  const strength = (css: string, lightness: 0 | 1) =>
    Number(new RegExp(`--sidebar-accent: oklch\\(${lightness} 0 0 / ([\\d.]+)\\);`).exec(css)![1]);
  const inMode = (current: number) => ({
    hover: current * part("not-data-active:hover"),
    pressed: current * part("active"),
    current: current * part("data-active"),
  });
  const dark = tokens.indexOf("\n.dark {");
  return {
    light: inMode(strength(tokens.slice(0, dark), 0)),
    dark: inMode(strength(tokens.slice(dark), 1)),
  };
})();
const rowsOn = (ground: Rgba, mode: ThemeModeName) => {
  const filled = (a: number) => composite({ ...(mode === "light" ? BLACK : WHITE), a }, ground);
  const { hover, pressed, current } = ROW_FILL[mode];
  return { hover: filled(hover), pressed: filled(pressed), current: filled(current) };
};
/**
 * The owner's rule (2026-12-24): the current row is darker than the ground in light and lighter in
 * dark; hover is a weaker step the same way and pressed lies between the two.
 */
function expectCurrentRowTold(
  ground: Rgba,
  mode: ThemeModeName,
  seen: string,
  least = { offHover: 1.08, offGround: 1.18 },
) {
  const { hover, pressed, current } = rowsOn(ground, mode);
  const from = mode === "light" ? WHITE : BLACK;
  const steps = [ground, hover, pressed, current].map((color) => contrastRatio(color, from));
  expect(steps, `ground, hover, pressed, current in one direction, ${seen}`).toEqual(
    [...steps].sort((a, b) => a - b),
  );
  expect(contrastRatio(hover, ground), `hover off the ground, ${seen}`).toBeGreaterThanOrEqual(
    1.04,
  );
  expect(contrastRatio(current, hover), `current off hover, ${seen}`).toBeGreaterThanOrEqual(
    least.offHover,
  );
  expect(contrastRatio(current, ground), `current off the ground, ${seen}`).toBeGreaterThanOrEqual(
    least.offGround,
  );
}

describe("the sidebar's current row is a step off the ground, hover between them", () => {
  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id);
    if (theme === null) continue;
    for (const mode of THEME_MODES) {
      it(`${id} ${mode}: in light and in dark, and every ink reads on all four`, () => {
        const read = (name: TokenName) =>
          parseColor(resolveThemeValue(name, mode, theme, baseTheme) ?? "")!;
        const ground = opaqueBackground("--ui-shell-nav-bg", mode, read) as Rgba;
        expectCurrentRowTold(ground, mode, formatColor(ground));
        for (const [state, fill] of Object.entries({ ground, ...rowsOn(ground, mode) })) {
          const muted = read("--ui-shell-fg-muted-vibrant");
          const small =
            state === "ground" ? muted : composite({ ...muted, a: ROW_MUTED }, read("--ui-fg"));
          for (const [name, ink] of Object.entries({ ink: read("--ui-fg"), small }))
            expect(contrastRatio(ink, fill), `${name}, ${state}`).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
});

/**
 * What macOS paints behind a window with Electron's `sidebar` vibrancy, per appearance, over a
 * plain backdrop of each colour: measured on macOS 27 in the active window, the only one whose
 * material lets the desktop through, and `inactive`, the flat grey every other window gets.
 */
const SIDEBAR_MATERIAL: Readonly<Record<ThemeModeName, Readonly<Record<string, string>>>> = {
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
const KIT_THEME_PACK = readFileSync(
  new URL("../../kit/src/styles/theme-pack.css", import.meta.url),
  "utf8",
);
/** How much of the muted ink the kit leaves in secondary text on a sidebar row with a fill. */
const ROW_MUTED =
  1 -
  Number(
    KIT_THEME_PACK.match(
      /\[data-sidebar="menu-button"\]:is\(:hover, :active, \[data-active\]\) \{\s*--muted-foreground:\s*color-mix\(\s*in srgb,[^%]*?calc\((\d+)%/,
    )?.[1] ?? Number.NaN,
  ) /
    100;
/**
 * What the clear end of the sidebar's transparency takes from the tint and gives the quiet ink
 * (Settings › Appearance; the kit's theme-pack.css, `--sidebar-clarity`).
 */
const CLEAR_END = (mode: ThemeModeName) => {
  const at = KIT_THEME_PACK.indexOf(
    `:root[data-theme][data-vibrancy]${mode === "dark" ? ".dark" : ""} {`,
  );
  const part = (name: string) => {
    const [, value, unit] =
      KIT_THEME_PACK.slice(at).match(new RegExp(`\\s${name}: ([\\d.]+)(%?);`)) ?? [];
    return Number(value ?? Number.NaN) / (unit === "%" ? 100 : 1);
  };
  return {
    /** What it takes from a tint: nearly all of a grey one, less the more colour it has. */
    tint: ({ r, g, b }: Rgba) =>
      Math.min(
        Math.max(part("--clear-tint"), 1 - (9 * (Math.max(r, g, b) - Math.min(r, g, b))) / 255),
        part("--clear-grey"),
      ),
    ink: part("--clear-ink"),
    row: part("--clear-row"),
  };
};
/** `color-mix(in oklab, a 50%, b)`, as the Web App mixes a waiting conversation's mark. */
const halfwayInOklab = (a: Rgba, b: Rgba): Rgba => {
  const linear = (v: number) =>
    v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
  const cones = (color: Rgba) => {
    const [r, g, b] = [linear(color.r), linear(color.g), linear(color.b)];
    return [
      Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b),
      Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
      Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b),
    ];
  };
  // OKLab is linear in the cube roots, so halfway there is halfway in OKLab.
  const other = cones(b);
  const [l, m, s] = cones(a).map((v, i) => ((v + other[i]!) / 2) ** 3) as [number, number, number];
  const channel = (v: number) =>
    255 * (v <= 0.0031308 ? 12.92 * Math.max(0, v) : 1.055 * v ** (1 / 2.4) - 0.055);
  return {
    r: channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    a: 1,
  };
};
/** How far a colour moves between the backdrops: the widest channel's range, out of 255. */
const backdropSpread = (colors: readonly Rgba[]) =>
  Math.max(
    ...(["r", "g", "b"] as const).map((channel) => {
      const values = colors.map((color) => color[channel]);
      return Math.max(...values) - Math.min(...values);
    }),
  );

// The sidebar without the material, and the window's bar beside it (web's window-chrome.css).
describe("the shell's quiet ink on the opaque chrome", () => {
  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id);
    if (theme === null) continue;
    for (const mode of THEME_MODES) {
      it(`${id} ${mode}: small words read`, () => {
        const read = (name: TokenName) =>
          parseColor(resolveThemeValue(name, mode, theme, baseTheme) ?? "")!;
        const seen = contrastRatio(read("--ui-shell-fg-muted-vibrant"), read("--ui-shell-field"));
        expect(seen).toBeGreaterThanOrEqual(4.5);
      });
    }
  }
});

describe("the navigation column over the macOS material", () => {
  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id);
    if (theme === null) continue;
    for (const mode of THEME_MODES) {
      const read = (name: TokenName) =>
        parseColor(resolveThemeValue(name, mode, theme, baseTheme) ?? "");
      const fill = read("--ui-shell-nav-vibrant");
      // `none`: the pack keeps the column opaque.
      if (fill === null) continue;
      const material = Object.entries(SIDEBAR_MATERIAL[mode]);
      const columnOver = (color: string) => composite(fill, parseColor(color)!);
      const ink = read("--ui-fg")!;
      const muted = read("--ui-shell-fg-muted-vibrant")!;

      for (const [backdrop, color] of material) {
        const column = columnOver(color);
        const seen = `${formatColor(column)} over ${backdrop}`;

        it(`${id} ${mode} over ${backdrop}: inks and icon hues read, at rest and on the current row`, () => {
          expectCurrentRowTold(column, mode, seen);
          const { hover, current } = rowsOn(column, mode);
          // The kit's group labels are the ink at 70%.
          const label = composite({ ...ink, a: 0.7 }, column);
          expect(contrastRatio(ink, current), seen).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(label, column), seen).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(muted, column), seen).toBeGreaterThanOrEqual(4.5);
          // A mark on the current row keeps the muted ink; small text there is a step stronger.
          expect(contrastRatio(muted, current), seen).toBeGreaterThanOrEqual(3);
          const small = composite({ ...muted, a: ROW_MUTED }, ink);
          expect(contrastRatio(small, current), seen).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(small, hover), seen).toBeGreaterThanOrEqual(4.5);
          expect(contrastRatio(ink, small), seen).toBeGreaterThanOrEqual(1.4);
          for (const tint of ICON_TINT_NAMES) {
            const hue = read(`--ui-icon-tint-${tint}` as TokenName)!;
            expect(contrastRatio(hue, column), `${tint} on ${seen}`).toBeGreaterThanOrEqual(3);
          }
        });
      }

      it(`${id} ${mode}: is one grey over any desktop, with a trace of it`, () => {
        const columns = material.map(([, color]) => columnOver(color));
        expect(backdropSpread(columns)).toBeGreaterThan(0);
        expect(backdropSpread(columns)).toBeLessThanOrEqual(6);
      });

      it(`${id} ${mode}: the muted ink over the material still sits under the main one`, () => {
        // Primary text reads at least half as strong again as secondary text.
        for (const [backdrop, color] of material) {
          const column = columnOver(color);
          const step = contrastRatio(ink, column) / contrastRatio(muted, column);
          expect(step, backdrop).toBeGreaterThanOrEqual(1.5);
        }
      });
    }
  }
});

/** What the kit's bridge gives the surfaces that lie on the user's own picture. */
const OVER_PICTURE = (() => {
  const css = readFileSync(new URL("../../kit/src/styles/theme-pack.css", import.meta.url), "utf8");
  const block = css.slice(css.indexOf("[data-wallpaper]"));
  const mix = (name: string, from = block) => {
    const [, token, percent] =
      from.match(new RegExp(`\\s${name}: color-mix\\(in srgb, var\\((--[\\w-]+)\\) (\\d+)%`)) ?? [];
    return { token: token as TokenName, part: Number(percent) / 100 };
  };
  return {
    fills: ["--sidebar-over-picture", "--card", "--muted"].map((name) => mix(name)),
    muted: mix("--muted-foreground"),
    warning: mix("--warning"),
    mutedOnCurrent: mix("--muted-foreground", block.slice(block.indexOf("[data-active]"))),
  };
})();

describe("the surfaces over the user's own picture", () => {
  // A picture can be any colour; black and white are as far as it can pull a fill.
  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id);
    if (theme === null) continue;
    for (const mode of THEME_MODES) {
      const read = (name: TokenName) =>
        parseColor(resolveThemeValue(name, mode, theme, baseTheme) ?? "")!;
      const ink = read("--ui-fg");
      const secondary = ({ token, part }: { token: TokenName; part: number }) =>
        composite({ ...read(token), a: part }, ink);
      const muted = secondary(OVER_PICTURE.muted);
      const mutedOnCurrent = secondary(OVER_PICTURE.mutedOnCurrent);
      for (const { token, part } of OVER_PICTURE.fills) {
        const planes = [BLACK, WHITE].map((picture) =>
          composite({ ...read(token), a: part }, picture),
        );

        it(`${id} ${mode}: ink and secondary text read on ${token} over any picture`, () => {
          for (const plane of planes) {
            const seen = formatColor(plane);
            expect(contrastRatio(ink, plane), `ink on ${seen}`).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(muted, plane), `muted on ${seen}`).toBeGreaterThanOrEqual(4.5);
            // A waiting conversation's mark in the sidebar is its tone halfway to the ink (web's
            // WorkMark); elsewhere the tone's own text grade.
            const mark =
              token === "--ui-shell-field"
                ? composite({ ...secondary(OVER_PICTURE.warning), a: 0.5 }, ink)
                : read("--ui-tone-attention-fg");
            expect(contrastRatio(mark, plane), `warning on ${seen}`).toBeGreaterThanOrEqual(3);
            if (token !== "--ui-shell-field") continue;
            expectCurrentRowTold(plane, mode, seen);
            // The sidebar's current row lays its own fill on the column's.
            const { current } = rowsOn(plane, mode);
            expect(contrastRatio(ink, current), `current row, ${seen}`).toBeGreaterThanOrEqual(4.5);
            expect(contrastRatio(mutedOnCurrent, current), `small, ${seen}`).toBeGreaterThanOrEqual(
              4.5,
            );
          }
        });

        it(`${id} ${mode}: ${token} lets the picture through`, () => {
          // The sidebar is a grey of its own with a trace of the picture.
          const least = token === "--ui-shell-field" ? 25 : 40;
          expect(backdropSpread(planes)).toBeGreaterThanOrEqual(least);
        });
      }
    }
  }
});

describe("the sidebar's transparency, as its slider sets it", () => {
  const base = (name: TokenName, mode: ThemeModeName) =>
    parseColor(resolveThemeValue(name, mode, baseTheme, baseTheme) ?? "")!;
  /** Frost's own tint, and a colour of the reader's own as such a theme lays it, with the muted
      ink the theme takes for it (own-theme.ts). */
  const columns = [
    ...THEME_MODES.map((mode) => ({
      name: `Frost ${mode}`,
      mode,
      tint: base("--ui-shell-nav-vibrant", mode),
      field: base("--ui-shell-field", mode),
      muted: base("--ui-shell-fg-muted-vibrant", mode),
      frost: true,
    })),
    ...(
      [
        ["light", "#b9d3f5", "#595a5a", 0x73, 0.74],
        ["light", "#f5c2d0", "#575758", 0x73, 0.74],
        ["light", "#cfe0d2", "#606162", 0x73, 0.74],
        ["dark", "#3a1526", "#a5a5a6", 0x80, 0.87],
      ] as const
    ).map(([mode, color, muted, part, over]) => ({
      name: color,
      mode,
      tint: { ...parseColor(color)!, a: part / 255 },
      field: parseColor(color)!,
      muted: composite({ ...parseColor(muted)!, a: over }, base("--ui-fg", mode)),
      frost: false,
    })),
  ];
  for (const { name, mode, tint, field, muted, frost } of columns) {
    const ink = base("--ui-fg", mode);
    const end = CLEAR_END(mode);
    /** The tint and the inks at one place of the slider, as the kit mixes them. */
    const at = (clarity: number) => {
      const clear = Math.max(0, clarity);
      const solid = Math.max(0, -clarity);
      const kept = tint.a * (1 - clear * end.tint(tint)) * (1 - solid);
      const a = kept + solid;
      const channel = (c: "r" | "g" | "b") => (tint[c] * kept + field[c] * solid) / a;
      const quiet = composite({ ...muted, a: 1 - clear * end.ink }, ink);
      return {
        fill: { r: channel("r"), g: channel("g"), b: channel("b"), a },
        quiet,
        small: composite({ ...quiet, a: ROW_MUTED - clear * end.row }, ink),
      };
    };
    const material = Object.entries(SIDEBAR_MATERIAL[mode]);
    const spread = (clarity: number) =>
      backdropSpread(
        material
          .filter(([backdrop]) => backdrop !== "inactive")
          .map(([, color]) => composite(at(clarity).fill, parseColor(color)!)),
      );

    it(`${name}: text reads over every desktop, from one end to the other`, () => {
      for (let clarity = -1; clarity <= 1; clarity += 0.125) {
        const { fill, quiet, small } = at(clarity);
        for (const [backdrop, color] of material) {
          const column = composite(fill, parseColor(color)!);
          const seen = `${clarity} over ${backdrop}`;
          const { hover, current } = rowsOn(column, mode);
          const least = (fg: Rgba, bg: Rgba, min: number, what: string) =>
            expect(contrastRatio(fg, bg), `${what}, ${seen}`).toBeGreaterThanOrEqual(min);
          // Small text on the current row of a dark colour is a little under 4.5 at the default
          // already: no place of the slider makes it worse.
          const rest = at(0);
          const row = rowsOn(composite(rest.fill, parseColor(color)!), mode).current;
          const smallMin = frost ? 4.5 : Math.min(4.5, contrastRatio(rest.small, row) - 0.005);
          least(ink, column, 4.5, "ink");
          least(quiet, column, 4.5, "quiet");
          least(small, hover, 4.5, "small under the pointer");
          least(ink, current, 4.5, "ink on the current row");
          least(small, current, smallMin, "small on the current row");
          least(quiet, current, 3, "a mark on the current row");
          // The window's buttons, on the same tint beside the sidebar, keep the pack's ink.
          least(muted, column, 3, "a button of the window");
          if (!frost) continue;
          // What has a colour of its own in the Web App's sidebar: a conversation's state. Toward
          // the clear end the icon hues of `ui-icon-decor` may fall under 3:1; no window with
          // the material draws one.
          for (const tone of ["success", "danger", "info"] as const)
            least(base(`--ui-tone-${tone}-fg` as TokenName, mode), column, 3, tone);
          const waiting = halfwayInOklab(base("--ui-tone-attention-emphasis", mode), ink);
          least(waiting, column, 3, "waiting");
          if (clarity > 0) continue;
          for (const hue of ICON_TINT_NAMES)
            least(base(`--ui-icon-tint-${hue}` as TokenName, mode), column, 3, hue);
        }
      }
    });

    it(`${name}: 0 is the theme's own tint, one end hides the desktop, the other shows more`, () => {
      expect(formatColor(at(0).fill)).toBe(formatColor(tint));
      expect(at(0).quiet).toEqual(muted);
      expect(spread(-1)).toBe(0);
      expect(formatColor(at(-1).fill)).toBe(formatColor(field));
      expect(spread(1)).toBeGreaterThan(spread(0) * 1.2);
    });

    if (mode === "light" && frost)
      it(`${name}: from the middle to the clear end the column changes enough to see`, () => {
        // In light the material itself hides most of the desktop.
        const over = (clarity: number) =>
          composite(at(clarity).fill, parseColor(SIDEBAR_MATERIAL.light.black!)!).g;
        expect(over(0) - over(1)).toBeGreaterThan(10);
      });
  }
});

describe("the material tokens under a pack built on Frost", () => {
  // Such a pack takes every value it leaves out from Frost. Its own page, chrome and ink still
  // decide what lies over the material.
  const pack = analyzeThemeFile(
    `@layer ui-theme { :root[data-theme="sepia"] {
      --ui-shell-field: #e8d9b8; --ui-shell-main-bg: #fbf0d9; --ui-canvas: #fbf0d9;
      --ui-fg: #3b2a14; --ui-fg-muted: #705c40;
    } }`,
    "sepia",
  );
  const packWith = (mode: ThemeModeName, field: string) =>
    analyzeThemeFile(
      `@layer ui-theme { :root[data-theme="own"]${mode === "dark" ? ".dark" : ""} { --ui-shell-field: ${field}; } }`,
      "own",
    );
  const columnsOf = (mode: ThemeModeName, field: string) => {
    const theme = packWith(mode, field);
    const fill = parseColor(
      resolveThemeValue("--ui-shell-nav-vibrant", mode, theme, baseTheme) ?? "",
    )!;
    return Object.entries(SIDEBAR_MATERIAL[mode]).map(([backdrop, color]) => ({
      backdrop,
      material: parseColor(color)!,
      column: composite(fill, parseColor(color)!),
    }));
  };
  it.each(["#b9d3f5", "#f5c2d0", "#cfe0d2"])("%s is still told in the column", (field) => {
    // The column goes 45% of the way from the material to the pack's colour, in every channel.
    const chosen = parseColor(field)!;
    for (const { backdrop, material, column } of columnsOf("light", field)) {
      for (const channel of ["r", "g", "b"] as const) {
        const way = 0.45 * (chosen[channel] - material[channel]);
        expect(column[channel] - material[channel], `${channel} over ${backdrop}`).toBeCloseTo(
          way,
          0,
        );
      }
    }
  });
  it("quiet text on a wine column reads as well as over half of the colour", () => {
    const wine = parseColor("#3a1526")!;
    const muted = parseColor(
      resolveThemeValue("--ui-shell-fg-muted-vibrant", "dark", baseTheme, baseTheme) ?? "",
    )!;
    for (const { backdrop, material, column } of columnsOf("dark", "#3a1526")) {
      const half = contrastRatio(muted, composite({ ...wine, a: 0.5 }, material));
      expect(contrastRatio(muted, column), backdrop).toBeGreaterThanOrEqual(half - 0.01);
      expect(contrastRatio(muted, column), backdrop).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("the column and the muted ink follow the pack's own colours", () => {
    const read = (name: TokenName) =>
      parseColor(resolveThemeValue(name, "light", pack, baseTheme) ?? "")!;
    for (const name of ["--ui-shell-nav-vibrant", "--ui-shell-fg-muted-vibrant"] as const) {
      const { r, b } = read(name);
      expect(r - b, `${name} keeps the pack's warmth`).toBeGreaterThan(5);
    }
  });
});

/**
 * Whether the switch's knob reads on its off track: the knob itself at 3:1, or — where a theme
 * keeps a knob that does not (Primer's white knob on gray-200, today's look) — its hairline edge,
 * `--ui-switch-knob-line` composited over the track, at 3:1. A transparent edge is no edge.
 */
function knobReads(mode: ThemeModeName, theme: ThemeFileAnalysis): { ok: boolean; detail: string } {
  const resolve: Resolve = (name) => {
    const value = resolveThemeValue(name, mode, theme, baseTheme);
    if (value === null) return `${name} does not resolve to a value`;
    return parseColor(value) ?? `${name} = \`${value}\` is not a colour this suite can read`;
  };
  const track = opaqueBackground("--ui-switch-track", mode, resolve);
  const knob = resolve("--ui-switch-knob");
  const line = resolve("--ui-switch-knob-line");
  if (typeof track === "string") return { ok: false, detail: track };
  if (typeof knob === "string") return { ok: false, detail: knob };
  if (typeof line === "string") return { ok: false, detail: line };
  const direct = contrastRatio(composite(knob, track), track);
  const edge = line.a === 0 ? null : contrastRatio(composite(line, track), track);
  const colors = `${formatColor(composite(knob, track))} on ${formatColor(track)}`;
  const edgeNote = edge === null ? "no edge" : `edge ${edge.toFixed(2)}:1`;
  return {
    ok: direct >= 3 || (edge !== null && edge >= 3),
    detail: `knob ${direct.toFixed(2)}:1 on the off track (${colors}), ${edgeNote}`,
  };
}

describe("the switch's knob on its off track", () => {
  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id);
    if (theme === null) {
      it.skip(`src/themes/${id}/ — PENDING, switch not checked: no tokens declared yet`, () => {});
      continue;
    }
    for (const mode of THEME_MODES) {
      it(`${id} ${mode}: the knob reads at 3:1, itself or by its edge`, () => {
        const result = knobReads(mode, theme);
        expect(result.ok, result.detail).toBe(true);
      });
    }
  }
});

describe("chart series marks", () => {
  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id);
    if (theme === null) {
      it.skip(`src/themes/${id}/ — PENDING, series not checked: no tokens declared yet`, () => {});
      continue;
    }
    for (const mode of THEME_MODES) {
      it(`${id} ${mode}: every series reads on the canvas, itself or by its bar's outline`, () => {
        const failures = SERIES_TOKENS.flatMap((token) => {
          const result = seriesReads(token, mode, theme);
          const excepted = EXCEPTIONS.some(
            (e) => e.theme === id && e.mode === mode && e.fg === token && e.bg === "--ui-canvas",
          );
          return result.ok || excepted ? [] : [result.detail];
        });
        expect(failures, `\n${failures.join("\n")}\n`).toEqual([]);
      });
    }
  }
});

describe("accent presets, per theme", () => {
  // A preset replaces the accent tokens under its theme, in both modes (a dark rule lifts it
  // where the theme says so), and everything else stays the theme's: so each preset is measured
  // on its own theme's surfaces for that mode, exactly as the theme's own accent is above.
  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id);
    if (theme === null) {
      it.skip(`src/themes/${id}/ — PENDING, presets not checked: no tokens declared yet`, () => {});
      continue;
    }

    it(`${id}: declares a rule for every preset tokens.ts lists for it, and no other`, () => {
      expect([...theme.accents.keys()]).toEqual([...THEME_ACCENT_PRESETS[id]]);
    });

    for (const accent of THEME_ACCENT_PRESETS[id]) {
      for (const mode of THEME_MODES) {
        it(`${id} ${mode} · ${accent}: its label clears 4.5:1 on it, and it clears 3:1 as a mark`, () => {
          const preset: AccentPresetRules | null = theme.accents.get(accent) ?? null;
          expect(preset, `${accent} has no rule`).not.toBeNull();
          const resolve: Resolve = (name) => {
            const value = resolveThemeValue(name, mode, theme, baseTheme, preset);
            if (value === null) return `${name} does not resolve to a value`;
            return (
              parseColor(value) ?? `${name} = \`${value}\` is not a colour this suite can read`
            );
          };
          const failures: string[] = [];
          for (const pair of accentPairs(id)) {
            const result = measure(pair, mode, resolve);
            if (typeof result === "string") failures.push(`${pair.fg} on ${pair.bg}: ${result}`);
            else if (result.ratio < pair.min) {
              failures.push(
                `${pair.fg} on ${pair.bg}: ${result.ratio.toFixed(2)}:1 < ${pair.min}:1 (${result.detail})`,
              );
            }
          }
          expect(failures, `\n${failures.join("\n")}\n`).toEqual([]);
        });
      }
    }
  }
});

describe("the accent's tint under the person's own words", () => {
  // The user bubble and the steering chip sit on `--ui-accent-tint`, the accent mixed into the
  // canvas; on a custom background they take `--ui-accent-muted`, the same wash with the canvas
  // taken away. Measured for the theme's own accent and every preset, on the theme's values for
  // the mode, the way the presets are measured above.
  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id);
    if (theme === null) {
      it.skip(`src/themes/${id}/ — PENDING, the tint not checked: no tokens declared yet`, () => {});
      continue;
    }
    const accents: readonly (string | null)[] = [null, ...THEME_ACCENT_PRESETS[id]];
    for (const mode of THEME_MODES) {
      /** Resolves each accent's tokens; a string names what could not be read. */
      const resolverFor = (accent: string | null): Resolve => {
        const preset = accent === null ? null : (theme.accents.get(accent) ?? null);
        return (name) => {
          const value = resolveThemeValue(name, mode, theme, baseTheme, preset);
          if (value === null) return `${name} does not resolve to a value`;
          return parseColor(value) ?? `${name} = \`${value}\` is not a colour this suite can read`;
        };
      };
      const label = (accent: string | null) => accent ?? "the theme's own accent";

      it(`${id} ${mode}: body text and the steering label read on every accent's tint, which stands off the canvas`, () => {
        const shortfalls = TINT_SHORTFALLS.filter((s) => s.theme === id && s.mode === mode);
        const floors: ReadonlyArray<readonly [TokenName, number]> = [
          ...TINT_INK_FLOORS[mode],
          ["--ui-canvas", TINT_STANDS_OFF],
        ];
        const failures: string[] = [];
        const needed = new Set<TintShortfall>();
        for (const accent of accents) {
          const resolve = resolverFor(accent);
          const tint = resolve("--ui-accent-tint");
          if (typeof tint === "string") {
            failures.push(`${label(accent)}: ${tint}`);
            continue;
          }
          // A surface text sits on: a translucent tint would take whatever happens to be under it.
          if (tint.a < 1) {
            failures.push(`${label(accent)}: the tint ${formatColor(tint)} is translucent`);
            continue;
          }
          for (const [other, floor] of floors) {
            const color =
              other === "--ui-canvas" ? opaqueBackground(other, mode, resolve) : resolve(other);
            if (typeof color === "string") {
              failures.push(`${label(accent)}: ${color}`);
              continue;
            }
            const ratio = contrastRatio(color, tint);
            if (ratio >= floor) continue;
            const shortfall = shortfalls.find((s) => s.pair === other);
            if (shortfall !== undefined) needed.add(shortfall);
            const held = shortfall?.holds ?? floor;
            if (ratio < held) {
              failures.push(
                `${label(accent)}: ${other} and the tint ${ratio.toFixed(2)}:1 < ${held}:1 (${formatColor(composite(color, tint))} / ${formatColor(tint)})`,
              );
            }
          }
        }
        const stale = shortfalls
          .filter((s) => !needed.has(s))
          .map((s) => `${s.pair}: no accent needs it any more — remove it from TINT_SHORTFALLS`);
        expect([...failures, ...stale], `\n${[...failures, ...stale].join("\n")}\n`).toEqual([]);
      });

      it(`${id} ${mode}: every accent's wash laid on the page colour is its tint`, () => {
        const failures: string[] = [];
        for (const accent of accents) {
          const resolve = resolverFor(accent);
          const wash = resolve("--ui-accent-muted");
          const tint = resolve("--ui-accent-tint");
          const canvas = opaqueBackground("--ui-canvas", mode, resolve);
          if (typeof wash === "string" || typeof tint === "string" || typeof canvas === "string") {
            failures.push(
              `${label(accent)}: ${[wash, tint, canvas].find((c) => typeof c === "string")}`,
            );
            continue;
          }
          const laid = composite(wash, canvas);
          const apart = Math.max(
            Math.abs(laid.r - tint.r),
            Math.abs(laid.g - tint.g),
            Math.abs(laid.b - tint.b),
            Math.abs(laid.a - tint.a) * 255,
          );
          if (apart > 1) {
            failures.push(
              `${label(accent)}: the wash on the canvas is ${formatColor(laid)}, the tint ${formatColor(tint)}`,
            );
          }
        }
        expect(failures, `\n${failures.join("\n")}\n`).toEqual([]);
      });
    }
  }
});

/** CSS of the kit by its variables: what `:root` and `.dark` say in tokens.css. */
const KIT_TOKENS = (() => {
  const css = kitStyle("tokens.css");
  const dark = css.indexOf("\n.dark {");
  const read = (text: string) =>
    new Map([...text.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map((m) => [m[1]!, m[2]!]));
  const light = read(css.slice(0, dark));
  return { light, dark: new Map([...light, ...read(css.slice(dark))]) } as const;
})();
const kitNumber = (mode: ThemeModeName, name: string) =>
  Number.parseFloat(KIT_TOKENS[mode].get(name)!);
/** A colour written `oklch(L C H)`. */
type Lch = readonly [number, number, number];
const lchOf = (value: string) =>
  /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/.exec(value)!.slice(1).map(Number) as unknown as Lch;
const paint = ([l, c, h]: Lch, a = 1): Rgba => ({ ...parseColor(`oklch(${l} ${c} ${h})`)!, a });

/** A colour as `oklch(L C H)`. */
function oklchOf({ r, g, b }: Rgba): Lch {
  const [R, G, B] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    Math.hypot(x, y),
    (Math.atan2(y, x) * 180) / Math.PI,
  ];
}

describe("the kit's colours for kinds, and a control that is on", () => {
  const GROUNDS = [
    "--ui-shell-main-bg",
    "--ui-surface",
    "--ui-surface-muted",
    "--ui-overlay",
    "--ui-shell-field",
  ] as const;
  const kinds = (mode: ThemeModeName) =>
    Array.from({ length: 7 }, (_, i) => lchOf(KIT_TOKENS[mode].get(`--kind-${i + 1}`)!));

  for (const id of THEME_IDS) {
    const theme = themeAnalysis(id)!;
    for (const mode of THEME_MODES) {
      const resolverFor =
        (accent: string | null): Resolve =>
        (name) => {
          const preset = accent === null ? null : (theme.accents.get(accent) ?? null);
          const value = resolveThemeValue(name, mode, theme, baseTheme, preset);
          return (value === null ? null : parseColor(value)) ?? `${name} is not a colour`;
        };
      const grounds = GROUNDS.map(
        (name) => [name, opaqueBackground(name, mode, resolverFor(null)) as Rgba] as const,
      );
      // The ground of the App Center's tiles, `--tile` in tokens.css: a step lighter than a card.
      const [cardL, cardC, cardH] = oklchOf(
        opaqueBackground("--ui-surface", mode, resolverFor(null)) as Rgba,
      );
      const tile = paint([Math.min(1, cardL + 0.08), cardC * Math.min(1, 2 - 2 * cardL), cardH]);

      it(`${id} ${mode}: words on a colour's pale ground clear 4.5:1 and marks 3:1, on every surface`, () => {
        const share = kitNumber(mode, "--tint-share") / 100;
        const failures = kinds(mode).flatMap(([l, c, h], i) =>
          [...grounds, ["--tile", tile] as const].flatMap(([name, ground]) => {
            const tint = composite(paint([l, c, h], share), ground);
            return (
              [
                ["word", 4.5],
                ["mark", 3],
              ] as const
            ).flatMap(([what, min]) => {
              const ink = paint([
                kitNumber(mode, `--tint-${what}`),
                c * kitNumber(mode, `--tint-${what}-chroma`),
                h,
              ]);
              const ratio = contrastRatio(ink, tint);
              return ratio >= min
                ? []
                : [`${what} of --kind-${i + 1} on ${name}: ${ratio.toFixed(2)}:1`];
            });
          }),
        );
        expect(failures, `\n${failures.join("\n")}\n`).toEqual([]);
      });

      it(`${id} ${mode}: a control that is on clears 3:1 where it stands, and its tick on it`, () => {
        const failures = [null, ...THEME_ACCENT_PRESETS[id]].flatMap((accent) => {
          const own = resolverFor(accent)("--ui-accent") as Rgba;
          const [lightness, chroma] = oklchOf(own);
          // The two greys theme-pack.css names are a pick, so they are worn as they are.
          const picked = accent === "slate" || accent === "ink";
          const l = kitNumber(mode, "--control-on-l");
          const worn = chroma > 0.05 || picked ? own : paint([l, 0.2, 260]);
          const tick = (worn === own ? lightness : l) >= 0.65 ? paint([0.16, 0, 0]) : WHITE;
          const said = accent ?? "own accent";
          return [
            ...(contrastRatio(tick, worn) >= 3
              ? []
              : [`${said}: tick ${contrastRatio(tick, worn).toFixed(2)}:1`]),
            ...grounds
              .filter(([name]) => name !== "--ui-shell-field")
              // A picked accent is held to the page and the card, as ACCENT_PAIRS holds it above.
              .filter(([name]) => accent === null || name !== "--ui-surface-muted")
              .filter(([, ground]) => contrastRatio(worn, ground) < 3)
              .map(([n, ground]) => `${said} on ${n}: ${contrastRatio(worn, ground).toFixed(2)}:1`),
          ];
        });
        expect(failures, `\n${failures.join("\n")}\n`).toEqual([]);
      });
    }
  }
});
