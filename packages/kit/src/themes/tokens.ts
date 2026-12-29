/**
 * The token contract: every CSS custom property a theme must define, grouped as the gallery's
 * Foundations pages present them.
 * Frost (`themes/modern/tokens.css`) gives every name a value in both modes on the bare root, and so
 * does each built-in pack on its own root; a pack built on Frost may declare only what it changes. The
 * contract test diffs every pack against {@link TOKEN_NAMES}. Components read these names only, through
 * the utilities `theme.css` bridges or `var(--ui-*)`, and never ask which theme is active.
 * Adding, renaming or removing a name is a contract change: every complete pack changes in the same
 * commit, and so does the bridge in `theme.css`. Removing or renaming one also moves {@link THEME_API}.
 * Each theme sets its own space unit (`--ui-space-unit`, Tailwind's `--spacing`), type rungs and
 * paddings, all in rem; switching themes reflows a layout, by design.
 * `--ui-font-ui` is the chrome's face, `--ui-font-sans` the reading face. Every sans stack reads
 * `--ui-font-cjk` for Han, so the user's font pairing replaces both under any theme and leaves the mono
 * face alone.
 * In dark, `--ui-fg` is the body ink at about 12:1, `--ui-fg-emphasis` the near-white of headings,
 * muted never under 6:1, subtle never under 4.5:1.
 * The presence tokens (`--ui-dur-enter`, `--ui-enter-shift`, …) drive the theme-independent rules in
 * `theme.css`; `--ui-dur-fast` / `base` / `slow` are the state changes a component may name. A
 * streaming reply is paced by `--ui-stream-reveal` and `--ui-stream-rate`.
 */

import { THEME_IDS, builtinPack } from "./index";
import type { ThemeId } from "./index";

/*
 * The theme ids and the pack registry live in `themes/index.ts`, beside the manifests; the
 * contract re-exports them so a consumer reads one module.
 */
export { BUILTIN_PACKS, THEME_API, THEME_IDS, builtinPack, isThemeId } from "./index";
export type { ThemeBase, ThemeId, ThemePackManifest, ThemePackSwatch } from "./index";

/**
 * Frost: the base pack, and the theme a browser starts in when it stores no choice, or an unknown one.
 * It is written to the root like any chosen theme, so nothing else names a default.
 */
export const INITIAL_THEME_ID: ThemeId = "modern";

/** The two modes every theme file defines. `system` is a preference, not a mode. */
export const THEME_MODES = ["light", "dark"] as const;
export type ThemeModeName = (typeof THEME_MODES)[number];

/**
 * One accent preset a theme lists: its id (the `data-accent` value) and its swatch, the `--ui-accent`
 * of its light rule, spelled as `accents.css` spells it, so a picker paints it without a stylesheet
 * probe. A test holds the two equal.
 */
export interface AccentPresetSpec {
  readonly id: string;
  readonly swatch: string;
}

/**
 * The accent presets of each theme, from its manifest. A preset sets `--ui-accent` (and
 * `--ui-accent-fg` where its label's ink differs) in the pack's `accents.css`, on
 * `:root[data-accent="<id>"]`; Frost and Console derive the washes from it, Primer's keep all six
 * values literal. `neutral` is the absence of a preset.
 * A stored choice outlives the theme that listed it: one the active theme does not list paints nothing,
 * and comes back with a theme that lists it.
 */
export const ACCENT_PRESETS: Readonly<Record<ThemeId, readonly AccentPresetSpec[]>> =
  /* @__PURE__ */ (() => byTheme((id) => builtinPack(id).accent.presets))();

/**
 * A preset id. Ids come from the manifests, so the type is a string; what a stored value may be is
 * {@link ACCENT_PRESET_IDS}.
 */
export type AccentPreset = string;

/* Computed when the module loads, each marked pure: a public site imports this module for the storage
   keys and would otherwise carry every preset and token name. */

/** A table over the built-in packs, one entry per id. */
function byTheme<T>(entry: (id: ThemeId) => T): Readonly<Record<ThemeId, T>> {
  return Object.fromEntries(THEME_IDS.map((id) => [id, entry(id)])) as Record<ThemeId, T>;
}

/** The preset ids each theme lists, in the theme's own order — what a picker offers. */
export const THEME_ACCENT_PRESETS: Readonly<Record<ThemeId, readonly AccentPreset[]>> =
  /* @__PURE__ */ (() => byTheme((id) => ACCENT_PRESETS[id].map((preset) => preset.id)))();

/** Every id once, across the themes — what a stored value is validated against. */
export const ACCENT_PRESET_IDS: readonly AccentPreset[] = /* @__PURE__ */ (() => [
  ...new Set(THEME_IDS.flatMap((id) => THEME_ACCENT_PRESETS[id])),
])();

/**
 * The accent a theme paints when no preset is chosen, per mode, as the manifest spells it, so a picker
 * paints the swatch without a stylesheet probe. All three are the theme's ink: near-black in light,
 * near-white in dark.
 */
export const THEME_OWN_ACCENTS: Readonly<Record<ThemeId, Readonly<Record<ThemeModeName, string>>>> =
  /* @__PURE__ */ (() => byTheme((id) => builtinPack(id).accent.own))();

/**
 * What a stored choice paints under a theme: the preset when the theme lists it, otherwise `null`, the
 * theme's own accent. The CSS resolves the same way; this is for a picker.
 */
export function resolveAccent(
  themeId: ThemeId,
  choice: string | null | undefined,
): AccentPreset | null {
  const listed = THEME_ACCENT_PRESETS[themeId];
  return (listed as readonly string[]).includes(choice ?? "") ? (choice as AccentPreset) : null;
}

/** Semantic tones. `busy` is a JS alias of `success` (see the web app's `tone.ts`), not a token. */
export const TONES = ["success", "attention", "danger", "done", "neutral", "info"] as const;
export type ToneName = (typeof TONES)[number];

/** The five parts every tone defines. */
export const TONE_PARTS = ["fg", "bg", "line", "emphasis", "emphasis-fg"] as const;
export type TonePart = (typeof TONE_PARTS)[number];

/** Token groups, in the order the Foundations pages and the theme files list them. */
export const TOKEN_GROUPS = [
  {
    id: "color-surfaces",
    title: "Colour — surfaces",
    names: [
      "--ui-canvas",
      "--ui-surface",
      "--ui-surface-muted",
      // The filled neutral surface a message bubble or a chip sits on: a surface, not a tone —
      // Console empties its tone fills, and a bubble must keep its fill there.
      "--ui-fill-neutral",
      "--ui-inset",
      "--ui-overlay",
      "--ui-overlay-backdrop",
      // The plate a picture made for a light page stands on, the same in both modes: a site's
      // own icon on the browser's start page, where a dark mark (a code host's black logo) must
      // read on a dark panel too, as a browser's new-tab page draws favicons.
      "--ui-icon-plate",
    ],
  },
  {
    id: "color-text",
    title: "Colour — text",
    // `fg` is the body ink; `fg-emphasis` the strong ink of headings. `link-decoration` is a link's
    // line at rest: `underline` where the link is the body's own ink, else `none`.
    names: [
      "--ui-fg",
      "--ui-fg-emphasis",
      "--ui-fg-muted",
      "--ui-fg-subtle",
      "--ui-fg-link",
      "--ui-fg-link-hover",
      "--ui-link-decoration",
    ],
  },
  {
    id: "color-lines",
    title: "Colour — lines",
    names: ["--ui-line", "--ui-line-muted", "--ui-line-emphasis", "--ui-divider"],
  },
  {
    id: "color-accent",
    title: "Colour — accent",
    names: [
      "--ui-accent",
      "--ui-accent-hover",
      "--ui-accent-active",
      "--ui-accent-fg",
      "--ui-accent-muted",
      // The accent's wash laid on the canvas: the opaque twin of `accent-muted`, at the same
      // strength, which a surface holding the person's own words sits on (the user bubble).
      "--ui-accent-tint",
      "--ui-accent-line",
    ],
  },
  {
    id: "color-tones",
    title: "Colour — semantic tones",
    names: [
      "--ui-tone-success-fg",
      "--ui-tone-success-bg",
      "--ui-tone-success-line",
      "--ui-tone-success-emphasis",
      "--ui-tone-success-emphasis-fg",
      "--ui-tone-attention-fg",
      "--ui-tone-attention-bg",
      "--ui-tone-attention-line",
      "--ui-tone-attention-emphasis",
      "--ui-tone-attention-emphasis-fg",
      "--ui-tone-danger-fg",
      "--ui-tone-danger-bg",
      "--ui-tone-danger-line",
      "--ui-tone-danger-emphasis",
      "--ui-tone-danger-emphasis-fg",
      "--ui-tone-done-fg",
      "--ui-tone-done-bg",
      "--ui-tone-done-line",
      "--ui-tone-done-emphasis",
      "--ui-tone-done-emphasis-fg",
      "--ui-tone-neutral-fg",
      "--ui-tone-neutral-bg",
      "--ui-tone-neutral-line",
      "--ui-tone-neutral-emphasis",
      "--ui-tone-neutral-emphasis-fg",
      "--ui-tone-info-fg",
      "--ui-tone-info-bg",
      "--ui-tone-info-line",
      "--ui-tone-info-emphasis",
      "--ui-tone-info-emphasis-fg",
    ],
  },
  {
    id: "color-marks",
    title: "Colour — marks",
    // A mark that is deliberately not a tone: `new` is the update dot's fill — "there is something
    // new down this path", neither a fault nor unfinished work. It never carries the meaning alone
    // (its anchor names what is new), so it has no contrast floor and a theme may keep it pale.
    names: ["--ui-mark-new"],
  },
  {
    id: "chart",
    title: "Charts — series colours and geometry",
    // The categorical palette has fixed roles across themes: 1 violet, 2 amber, 3 sky, 4 rose, 5
    // emerald, 6 fuchsia, 7 teal, 8 orange. Usage charts take series from 1–4 in order, the Trace
    // timeline its phases from 1, 3, 2, 4 and 5. `ref` is a reference line. The geometry: the share of
    // its band a bar fills (0–1), a bar's top radius, the stroke, the point radius, how a line joins
    // its points (`linear`, `smooth`, `step`), the fill under a line, and a bar's outline (width, a
    // colour or `series`) and fill opacity. Lengths are px.
    names: [
      "--ui-chart-1",
      "--ui-chart-2",
      "--ui-chart-3",
      "--ui-chart-4",
      "--ui-chart-5",
      "--ui-chart-6",
      "--ui-chart-7",
      "--ui-chart-8",
      "--ui-chart-ref",
      "--ui-chart-cache-read",
      "--ui-chart-cache-write",
      "--ui-chart-output",
      "--ui-chart-grid",
      "--ui-chart-axis",
      "--ui-chart-bar-fill",
      "--ui-chart-bar-radius",
      "--ui-chart-line-width",
      "--ui-chart-point-radius",
      "--ui-chart-curve",
      "--ui-chart-area-opacity",
      "--ui-chart-bar-stroke",
      "--ui-chart-bar-stroke-color",
      "--ui-chart-bar-opacity",
    ],
  },
  {
    id: "color-code",
    title: "Colour — code",
    names: [
      "--ui-code-bg",
      "--ui-code-line",
      "--ui-code-gutter",
      "--ui-code-selection",
      "--ui-diff-add-bg",
      "--ui-diff-add-word",
      "--ui-diff-del-bg",
      "--ui-diff-del-word",
      "--ui-diff-hunk-bg",
    ],
  },
  {
    id: "shape",
    title: "Shape",
    names: [
      "--ui-radius-xs",
      "--ui-radius-sm",
      "--ui-radius-md",
      "--ui-radius-lg",
      "--ui-radius-xl",
      "--ui-radius-pill",
      "--ui-radius-control",
      "--ui-border-w",
      "--ui-border-w-thick",
    ],
  },
  {
    id: "elevation",
    title: "Elevation",
    names: [
      "--ui-shadow-flat",
      "--ui-shadow-raised",
      "--ui-shadow-overlay",
      "--ui-shadow-modal",
      "--ui-shadow-drawer",
      // The two colours of the Fluent 2 shadow ramp (key: sharp and directional; ambient: the soft
      // halo). The kit builds every step from them; the four above override whole steps.
      "--ui-shadow-ambient",
      "--ui-shadow-key",
      // A layer over the page is solid and blurs nothing, so no recipe here reads the first three.
      // They stay, solid and without blur: a plugin's page that was built with its own copy of the
      // shared styles (Self-Evolution) still draws its panels from them.
      "--ui-glass-bg",
      "--ui-glass-blur",
      "--ui-glass-saturate",
      "--ui-glass-line",
    ],
  },
  {
    id: "shell",
    title: "Shell",
    // The app window's own frame: the field behind it, the two columns' fills, the rule between them,
    // and the main column's inset, corner and shadow when it floats. `--ui-shell-nav-vibrant` is the
    // field laid over the window's own material (macOS vibrancy), or `none`;
    // `--ui-shell-fg-muted-vibrant` the muted ink on it.
    names: [
      "--ui-shell-field",
      "--ui-shell-nav-bg",
      "--ui-shell-nav-vibrant",
      "--ui-shell-fg-muted-vibrant",
      "--ui-shell-main-bg",
      "--ui-shell-line",
      "--ui-shell-gap",
      "--ui-shell-radius",
      "--ui-shell-shadow",
    ],
  },
  {
    id: "structure",
    title: "Structure — trees and fields",
    // A tree row's base inset and its indent per level, the colour of a connector rule, and a field's
    // label column width and the gap to its control.
    names: [
      "--ui-tree-inset",
      "--ui-tree-indent",
      "--ui-tree-guide",
      "--ui-field-label-w",
      "--ui-field-gap",
    ],
  },
  {
    id: "controls",
    title: "Controls — the switch",
    // The switch's off track, the knob on it, and the knob on the on track. A knob keeps 3:1 against
    // its track in every theme; where it does not reach that itself, `knob-line`, its hairline edge,
    // does.
    names: [
      "--ui-switch-track",
      "--ui-switch-knob",
      "--ui-switch-knob-on",
      "--ui-switch-knob-line",
    ],
  },
  {
    id: "badge",
    title: "Badges — the tag",
    // What `Badge` and `Count` draw a tag with: the width of the inset rule of a soft tag (0px, never a
    // bare 0, where it has none), its weight, the md tag's padding as `<block> <inline>`, and its font
    // size and line-height, fixed so a tag's height does not follow its row's.
    names: [
      "--ui-badge-soft-ring",
      "--ui-badge-weight",
      "--ui-badge-pad-md",
      "--ui-badge-size",
      "--ui-badge-lh",
    ],
  },
  {
    id: "type-families",
    title: "Typography — families",
    names: [
      "--ui-font-sans",
      "--ui-font-ui",
      "--ui-font-mono",
      "--ui-font-display",
      "--ui-font-cjk",
    ],
  },
  {
    id: "type-scale",
    title: "Typography — scale and roles",
    names: [
      "--ui-text-body-size",
      "--ui-text-body-lh",
      "--ui-text-small-size",
      "--ui-text-small-lh",
      "--ui-text-caption-size",
      "--ui-text-caption-lh",
      "--ui-text-code-size",
      "--ui-text-code-lh",
      "--ui-text-prose-size",
      "--ui-text-prose-lh",
      "--ui-h1-size",
      "--ui-h1-lh",
      "--ui-h1-weight",
      "--ui-h1-tracking",
      "--ui-h1-transform",
      "--ui-h1-font",
      "--ui-h2-size",
      "--ui-h2-lh",
      "--ui-h2-weight",
      "--ui-h2-tracking",
      "--ui-h2-transform",
      "--ui-h2-font",
      "--ui-h3-size",
      "--ui-h3-lh",
      "--ui-h3-weight",
      "--ui-h3-tracking",
      "--ui-h3-transform",
      "--ui-h3-font",
      "--ui-h4-size",
      "--ui-h4-lh",
      "--ui-h4-weight",
      "--ui-h4-tracking",
      "--ui-h4-transform",
      "--ui-h4-font",
      "--ui-h5-size",
      "--ui-h5-lh",
      "--ui-h5-weight",
      "--ui-h5-tracking",
      "--ui-h5-transform",
      "--ui-h5-font",
      "--ui-h6-size",
      "--ui-h6-lh",
      "--ui-h6-weight",
      "--ui-h6-tracking",
      "--ui-h6-transform",
      "--ui-h6-font",
      "--ui-md-h1-size",
      "--ui-md-h2-size",
      "--ui-md-h3-size",
      "--ui-weight-body",
      "--ui-weight-medium",
      "--ui-weight-strong",
      "--ui-tracking-body",
      "--ui-tracking-mono",
      "--ui-tracking-label",
    ],
  },
  {
    id: "density",
    title: "Density",
    names: [
      "--ui-space-unit",
      "--ui-control-py-sm",
      "--ui-control-py-md",
      "--ui-control-py-lg",
      "--ui-control-px-sm",
      "--ui-control-px-md",
      "--ui-control-px-lg",
      "--ui-control-gap-sm",
      "--ui-control-gap-md",
      "--ui-row-py",
      "--ui-row-px",
      "--ui-menu-row-py",
      "--ui-menu-row-px",
      "--ui-card-p",
      "--ui-panel-p",
      "--ui-stack-0",
      "--ui-stack-1",
      "--ui-stack-2",
      "--ui-stack-3",
      "--ui-stack-4",
    ],
  },
  {
    id: "motion",
    title: "Motion",
    names: [
      "--ui-dur-fast",
      "--ui-dur-base",
      "--ui-dur-slow",
      "--ui-ease-out",
      "--ui-ease-in-out",
      "--ui-ease-spring",
      "--ui-ease-overlay-in",
      "--ui-ease-overlay-out",
      "--ui-live-timing",
      "--ui-dur-enter",
      "--ui-dur-exit",
      "--ui-ease-enter",
      "--ui-ease-exit",
      "--ui-enter-shift",
      "--ui-enter-scale",
      "--ui-enter-blur",
      "--ui-page-duration",
      "--ui-page-enter",
      "--ui-page-exit",
      "--ui-dur-reveal",
      "--ui-reveal-blur",
      "--ui-dur-layout",
      "--ui-ease-layout",
    ],
  },
  {
    id: "stream",
    title: "Streaming — how a reply is revealed",
    // How fast a reply that is still arriving shows: the reveal ({@link STREAM_REVEALS}) and its rate
    // in characters per second (0 where the reveal is `instant`).
    names: ["--ui-stream-reveal", "--ui-stream-rate"],
  },
  {
    id: "icons",
    title: "Icons",
    // The line set's stroke, the opacity of its duotone body (0 in a theme without one), and the nine
    // hues a decorative icon may wear (`ICON_TINTS`), each at 3:1 on the theme's page and its
    // navigation column.
    names: [
      "--ui-icon-stroke",
      "--ui-icon-cap",
      "--ui-icon-join",
      "--ui-icon-duo-opacity",
      "--ui-icon-tint-blue",
      "--ui-icon-tint-violet",
      "--ui-icon-tint-pink",
      "--ui-icon-tint-red",
      "--ui-icon-tint-orange",
      "--ui-icon-tint-amber",
      "--ui-icon-tint-green",
      "--ui-icon-tint-teal",
      "--ui-icon-tint-slate",
    ],
  },
  {
    id: "app-tile",
    title: "App tiles",
    // The shadow every app icon casts, with a tight twin for tiles under 28px, where a spread shadow
    // smears.
    names: ["--ui-app-tile-shadow", "--ui-app-tile-shadow-sm"],
  },
  {
    id: "agent-cursor",
    title: "Agent cursor",
    // The Agent's pointer drawn over a web page it drives. The same in every mode and pack, like a
    // system pointer: the page under it is the site's.
    names: [
      "--ui-agent-cursor-ink",
      "--ui-agent-cursor-edge",
      "--ui-agent-cursor-shadow",
      "--ui-agent-cursor-drop",
    ],
  },
  {
    id: "focus",
    title: "Focus, selection and scrollbar",
    names: [
      "--ui-focus-ring",
      "--ui-focus-ring-offset",
      "--ui-focus-ring-input",
      "--ui-selection-bg",
      "--ui-scrollbar-w",
      "--ui-scrollbar-thumb",
      "--ui-scrollbar-thumb-hover",
      "--ui-scrollbar-track",
      "--ui-scrollbar-visibility",
    ],
  },
] as const;

export type TokenGroup = (typeof TOKEN_GROUPS)[number];
export type TokenGroupId = TokenGroup["id"];
/** One contract name, e.g. `"--ui-surface"`. */
export type TokenName = TokenGroup["names"][number];

/** Every contract name, flattened in group order. The contract test diffs the theme files against this. */
export const TOKEN_NAMES: readonly TokenName[] = /* @__PURE__ */ TOKEN_GROUPS.flatMap(
  (group): readonly TokenName[] => group.names,
);

/**
 * The keywords `--ui-stream-reveal` takes: `instant` (as it lands), `fade` (word by word, over
 * `--ui-dur-reveal`) and `typewriter` (character by character), the last two at `--ui-stream-rate`.
 * Anything else reads as `instant`.
 */
export const STREAM_REVEALS = ["instant", "fade", "typewriter"] as const;
export type StreamReveal = (typeof STREAM_REVEALS)[number];

/** `var(--ui-…)` for a contract name — for inline styles and SVG attributes that cannot take a class. */
export function tokenVar(name: TokenName): `var(${TokenName})` {
  return `var(${name})`;
}
