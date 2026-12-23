/**
 * The theme's colours as pairs: which text belongs on which background. Contrast holds for the
 * pairs listed here in every theme, light and dark, with every accent (a test measures them all),
 * and for no other combination, so an answer never names one half without the other in mind.
 */
import type { Surface } from "../types.js";
import type { Ink } from "./values.js";

export type Themed = Exclude<Surface, "standalone">;
export type Tone = "danger" | "attention" | "success" | "info" | "done" | "neutral";

/** What a background is for. */
export type Fill =
  | "page"
  | "surface"
  /** A quiet fill: a hovered row, a chip. */
  | "hover"
  /** One step past `hover`, for something that rests on it. */
  | "pressed"
  | "accent"
  | "accent-hover"
  /** The page turned inside out: a tooltip. */
  | "inverse"
  | `soft-${Tone}`
  | `solid-${Tone}`
  | `solid-hover-${Tone}`;

/** A fill the page's own text colour cannot be read on. */
export const isStrong = (fill: Fill): boolean => /^(accent|inverse|solid)/.test(fill);

interface Names {
  readonly page: string;
  readonly surface: string;
  readonly hover: string;
  readonly text: string;
  readonly quiet: string;
  readonly line: string;
  readonly accent: string;
  readonly accentHover: string;
  readonly accentText: string;
  readonly scrim: string;
  readonly raised: string;
  readonly overlay: string;
  tone(tone: Tone, part: "fg" | "bg" | "line"): string;
}

const KIT_TONE: Partial<Record<Tone, string>> = {
  danger: "--destructive",
  success: "--success",
  info: "--info",
  neutral: "--muted-foreground",
};

export const NAMES: Readonly<Record<Themed, Names>> = {
  "app-plain": {
    page: "--wb-canvas",
    surface: "--wb-surface",
    hover: "--wb-hover",
    text: "--wb-fg",
    quiet: "--wb-muted",
    line: "--wb-border",
    accent: "--wb-accent",
    accentHover: "--ui-accent-hover",
    accentText: "--wb-accent-fg",
    scrim: "--ui-overlay-backdrop",
    raised: "--ui-shadow-raised",
    overlay: "--ui-shadow-overlay",
    tone: (tone, part) => `--wb-tone-${tone}-${part}`,
  },
  "app-tsx": {
    page: "--ui-canvas",
    surface: "--ui-surface",
    hover: "--ui-fill-neutral",
    text: "--ui-fg",
    quiet: "--ui-fg-muted",
    line: "--ui-line",
    accent: "--ui-accent",
    accentHover: "--ui-accent-hover",
    accentText: "--ui-accent-fg",
    scrim: "--ui-overlay-backdrop",
    raised: "--ui-shadow-raised",
    overlay: "--ui-shadow-overlay",
    tone: (tone, part) => `--ui-tone-${tone}-${part}`,
  },
  product: {
    page: "--background",
    surface: "--muted",
    hover: "--accent",
    text: "--foreground",
    quiet: "--muted-foreground",
    line: "--border",
    accent: "--primary",
    accentHover: "--ui-accent-hover",
    accentText: "--primary-foreground",
    scrim: "--overlay",
    raised: "--shadow-4",
    overlay: "--shadow-16",
    tone: (tone, part) =>
      (part === "fg" ? KIT_TONE[tone] : undefined) ?? `--ui-tone-${tone}-${part}`,
  },
};

const use = (name: string) => `var(${name})`;
const toneOf = (fill: string) => fill.slice(fill.lastIndexOf("-") + 1) as Tone;

/** The background to write for a fill. */
export function background(fill: Fill, surface: Themed): string {
  const names = NAMES[surface];
  switch (fill) {
    case "page":
    case "surface":
    case "hover":
    case "accent":
      return use(names[fill]);
    case "accent-hover":
      return surface === "app-plain"
        ? `var(${names.accentHover}, ${use(names.accent)})`
        : use(names.accentHover);
    case "pressed":
      return `color-mix(in srgb, ${use(names.text)} 12%, ${use(names.hover)})`;
    case "inverse":
      return use(names.text);
  }
  const tone = toneOf(fill);
  if (fill.startsWith("soft-")) return use(names.tone(tone, "bg"));
  // Towards the text colour, which lies opposite the page's: the text on it only gets clearer.
  if (fill.startsWith("solid-hover-"))
    return `color-mix(in srgb, ${use(names.tone(tone, "fg"))} 88%, ${use(names.text)})`;
  return use(names.tone(tone, "fg"));
}

/** Below this a text is a grey to anyone who is not told otherwise, however it is tinted. */
const TINT = 0.055;
const isGrey = (ink: Ink): boolean => ink.chroma < TINT;
/** A grey, or a colour so deep that it reads as ink: a slate, a navy. */
export const isNeutral = (ink: Ink): boolean =>
  isGrey(ink) || (ink.light < 0.36 && ink.chroma < 0.1);

/** The meaning a hue has in every theme. */
export function toneOfHue(hue: number): Tone {
  if (hue >= 5 && hue < 38) return "danger";
  if (hue >= 38 && hue < 112) return "attention";
  if (hue >= 112 && hue < 200) return "success";
  return hue >= 200 && hue < 282 ? "info" : "done";
}

/** The text to write on a fill, for a text that was `ink`; the fill's plainest one without it. */
export function textOn(fill: Fill, ink: Ink | null, surface: Themed): string {
  const names = NAMES[surface];
  if (fill === "accent" || fill === "accent-hover") return use(names.accentText);
  if (fill === "inverse" || fill.startsWith("solid-")) {
    const kit = surface === "product" && fill !== "inverse" ? KIT_TONE[toneOf(fill)] : undefined;
    return use(kit === undefined || toneOf(fill) === "neutral" ? names.page : `${kit}-foreground`);
  }
  if (fill === "hover" || fill === "pressed" || fill === "soft-neutral") return use(names.text);
  if (fill.startsWith("soft-"))
    return ink !== null && isGrey(ink) ? use(names.text) : use(names.tone(toneOf(fill), "fg"));
  if (ink === null) return use(names.text);
  if (!isNeutral(ink)) return use(names.tone(toneOfHue(ink.hue), "fg"));
  return use(ink.light >= 0.42 && ink.light < 0.86 ? names.quiet : names.text);
}

/** A line's colour: the theme's hairline, or the tone a coloured one stands for. */
export function lineFor(ink: Ink, surface: Themed): string {
  const names = NAMES[surface];
  if (ink.chroma < 0.03 || ink.alpha < 0.3) return use(names.line);
  const tone = toneOfHue(ink.hue);
  if (ink.light >= 0.8) return use(names.tone(tone, "line"));
  return tone === "info" || tone === "done" ? use(names.accent) : use(names.tone(tone, "fg"));
}

export interface FillHint {
  /** The text on it, when that is known. */
  readonly text: Ink | null;
  /** The selector, the variable's name or the element's classes: `.btn-primary:hover`. */
  readonly name: string;
  /** What the same thing rests on, for a hovered or pressed state. */
  readonly rest: Fill | null;
  /** The state sets a text of its own: a button turned inside out, not the same one hovered. */
  readonly turned?: boolean;
}

/** Names for a page's own main colour, whatever its hue. */
export const PRIMARY = /primary|brand|accent|\bcta\b|submit/i;
const BUTTON = /btn|button|primary|submit|\bcta\b|active|selected|current|checked|\bon\b/i;
const BUBBLE = /tooltip|toast|snack|bubble|popper|\btip\b/i;

/** What a background of this colour is for, going by how it looks, its text and its name. */
export function fillOf(ink: Ink, { text, name, rest, turned }: FillHint): Fill {
  const { light, chroma, hue, alpha } = ink;
  const colouredText = text !== null && !isNeutral(text);
  const pale = light >= 0.8 && chroma < 0.125;
  // A faint tint takes its meaning from the text on it: a pink under red text is red.
  const tone = toneOfHue(pale && chroma < 0.045 && colouredText ? text.hue : hue);
  if (rest !== null && isStrong(rest) && rest !== "inverse" && turned !== true && alpha >= 0.35)
    return /^accent/.test(rest) ? "accent-hover" : (`solid-hover-${toneOf(rest)}` as Fill);
  if (alpha < 0.35) {
    if (chroma >= (light < 0.4 ? 0.1 : 0.05)) return `soft-${tone}`;
    return rest === "hover" ? "pressed" : "hover";
  }
  // Paper, cream and a white with a hint of blue are surfaces, unless the text has that meaning.
  if (pale && (chroma < 0.02 || (chroma < 0.035 && tone === "attention")) && !colouredText) {
    // A hover is a hover however faint it is drawn: as a surface it would not show on one.
    if (light >= 0.955 && rest !== "hover")
      return rest === null || turned === true ? "surface" : "hover";
    return rest === "hover" ? "pressed" : "hover";
  }
  if (pale) {
    if (chroma >= 0.012) return `soft-${tone}`;
    return light >= 0.985 ? "page" : light >= 0.955 ? "surface" : "hover";
  }
  if (chroma < 0.05) {
    if (light >= 0.42) return light >= 0.8 ? "hover" : "solid-neutral";
    if (BUBBLE.test(name)) return "inverse";
    if (rest !== null && rest !== "accent") return "hover";
    return BUTTON.test(name) || PRIMARY.test(name)
      ? rest === "accent"
        ? "accent-hover"
        : "accent"
      : "surface";
  }
  // A deep tint under light text is a dark page's soft tone.
  if (light < 0.4 && chroma < 0.13 && !PRIMARY.test(name) && rest === null) return `soft-${tone}`;
  if (rest?.startsWith("solid-")) return `solid-hover-${toneOf(rest)}`;
  if (rest === "accent") return "accent-hover";
  return tone === "info" || tone === "done" || PRIMARY.test(name) ? "accent" : `solid-${tone}`;
}

/** Which fill a theme variable is when it is used as a background, or null. */
export function fillOfToken(name: string, surface: Themed): Fill | null {
  const names = NAMES[surface];
  for (const fill of ["page", "surface", "hover", "accent"] as const)
    if (names[fill] === name) return fill;
  if (name === names.accentHover) return "accent-hover";
  if (name === names.text) return "inverse";
  if (name === "--wb-bg" || name === "--ui-surface-muted" || name === "--card") return "surface";
  const kit = Object.entries(KIT_TONE).find(([, token]) => token === name)?.[0];
  if (kit !== undefined) return surface === "product" ? `solid-${kit as Tone}` : null;
  const tone = /^--(?:wb|ui)-tone-(danger|attention|success|info|done|neutral)-(fg|bg)$/.exec(name);
  if (tone === null) return null;
  return `${tone[2] === "bg" ? "soft" : "solid"}-${tone[1] as Tone}`;
}

/** Whether contrast holds for this text variable on that fill; only what is known is refused. */
export function belongs(text: string, fill: Fill, surface: Themed): boolean {
  const names = NAMES[surface];
  const known =
    /-tone-/.test(text) ||
    Object.values(names).includes(text) ||
    fillOfToken(text, surface) !== null;
  if (!known) return true;
  if (fill === "accent" || fill === "accent-hover") return text === names.accentText;
  if (isStrong(fill))
    return (
      text === names.page ||
      // The page's colour under its other name.
      text === "--wb-bg" ||
      (fill === "inverse" && text === names.surface) ||
      /-emphasis-fg$/.test(text)
    );
  return text !== names.accentText && text !== names.page;
}
