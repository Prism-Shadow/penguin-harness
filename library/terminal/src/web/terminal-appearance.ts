/**
 * The terminal's chrome appearance: the kit's tokens, scoped to the terminal's own mode.
 *
 * The terminal's appearance is its own setting (see TerminalThemeMode), so a dark terminal can
 * sit in a light app and a light one in a dark app. The chrome around the screen (the tab strip,
 * the standalone page's header, the touch key bar) is drawn with the kit's semantic tokens, and
 * this module points those tokens at the terminal's mode for the subtree it roots:
 *
 * - a dark terminal in a light app takes the kit's `dark` class, which redefines every token;
 * - a light terminal in a dark app has no class to undo `.dark` (the kit defines its light values
 *   on `:root` only), so the neutral and status tokens the chrome uses are set back to the kit's
 *   light values inline. Overlays portal to the body and follow the app, as every overlay does.
 *
 * What the terminal SCREEN uses is a separate concern: the sixteen ANSI colours live in
 * terminal-view.tsx. Its surface and ink are the chrome's (`screenSurface` reads them off the
 * element the screen sits in), so the screen fills its pane on the pane's own colour under any
 * theme pack, and its face is `TERMINAL_FONT_FAMILY` with a wide face cut to the grid.
 */
import type { CSSProperties } from "react";
import { OWN_FONT_FACES } from "@prismshadow/penguin-kit/boot";
import { useTheme } from "@prismshadow/penguin-web/internal";

export interface TerminalChrome {
  /** True when the terminal is painting dark, whatever the app is doing. */
  dark: boolean;
  /** Spread on the chrome's root element: scopes the kit's tokens to the terminal's mode. */
  root: { className: string; style: CSSProperties | undefined };
}

/**
 * The kit's light values (packages/kit/src/styles/tokens.css `:root`) for the tokens the chrome
 * reads, for a light terminal inside a dark app. Tokens defined as `var(--x)` on `:root` are
 * resolved there, so their light values are spelled out here too.
 */
// ui-allow fixed-color: the light values themselves, for a light terminal inside a dark app
const LIGHT_TOKENS = {
  colorScheme: "light",
  "--background": "oklch(1 0 0)",
  "--foreground": "oklch(0.145 0 0)",
  "--card": "oklch(1 0 0)",
  "--card-foreground": "oklch(0.145 0 0)",
  "--primary": "oklch(0.205 0 0)",
  "--primary-foreground": "oklch(0.985 0 0)",
  "--secondary": "oklch(0.97 0 0)",
  "--secondary-foreground": "oklch(0.205 0 0)",
  "--muted": "oklch(0.97 0 0)",
  "--muted-foreground": "oklch(0.54 0 0)",
  "--accent": "oklch(0 0 0 / 0.04)",
  "--accent-foreground": "oklch(0.205 0 0)",
  "--border": "oklch(0.922 0 0)",
  "--input": "oklch(0.922 0 0)",
  "--input-fill": "oklch(0.922 0 0)",
  "--ring": "oklch(0.6 0.14 248)",
  "--destructive": "oklch(0.53 0.205 25)",
  "--success": "oklch(0.52 0.12 162)",
  "--warning": "oklch(0.66 0.16 52)",
} as CSSProperties;

/** The chrome of a terminal that paints `terminalDark`, in an app that paints `dark`. */
export function terminalChrome(dark: boolean, terminalDark: boolean): TerminalChrome {
  if (terminalDark)
    return { dark: true, root: { className: dark ? "" : "dark", style: undefined } };
  return { dark: false, root: { className: "", style: dark ? LIGHT_TOKENS : undefined } };
}

export function useTerminalChrome(): TerminalChrome {
  const { dark, terminalDark } = useTheme();
  return terminalChrome(dark, terminalDark);
}

/** The screen's face: the code faces, then whatever the system has. */
const BASE_FONT_FAMILY =
  '"JetBrains Mono Variable", "JetBrains Mono", "Fira Code", Menlo, Monaco, "DejaVu Sans Mono", Consolas';

/** The wide face's name: the system's CJK face, enlarged to span two cells. */
const WIDE_FACE = "Penguin Terminal Wide";

/**
 * The system faces a wide glyph is taken from, in order. A CJK glyph is one em wide and the
 * code faces advance 0.6em a cell, so the glyph is scaled by 1.2 to fill its two cells; left at
 * one em, the renderer spreads the gap between the glyphs and the text reads as letter-spaced.
 */
const WIDE_SOURCES = [
  "PingFang SC",
  "Hiragino Sans GB",
  "Microsoft YaHei",
  "Noto Sans CJK SC",
  "Noto Sans SC",
  "Source Han Sans SC",
  "WenQuanYi Micro Hei",
]
  .map((name) => `local("${name}")`)
  .join(", ");

/** The ranges a terminal lays out two cells wide: CJK, kana, Hangul and the fullwidth forms. */
const WIDE_RANGE =
  "U+1100-115F, U+2E80-303E, U+3041-33FF, U+3400-4DBF, U+4E00-9FFF, U+A000-A4CF, " +
  "U+AC00-D7A3, U+F900-FAFF, U+FE30-FE6F, U+FF00-FF60, U+FFE0-FFE6, U+20000-3FFFD";

/** `own`: the reader's own code font stands first (`ownTerminalFace`). */
export function terminalFontFamily(wide: boolean, own = false): string {
  const family = own ? `"${OWN_FACE}", ${BASE_FONT_FAMILY}` : BASE_FONT_FAMILY;
  return wide ? `${family}, "${WIDE_FACE}", monospace` : `${family}, monospace`;
}

const OWN_FACE = OWN_FONT_FACES.mono.family;

/**
 * Whether the screen can be written in the reader's own code font: it is chosen, the device has
 * it, and all of its letters are one width. In any other the columns of a screen would not line
 * up, so the terminal keeps its own face.
 */
export async function ownTerminalFace(): Promise<boolean> {
  if (typeof document === "undefined" || document.documentElement.dataset.fontMono !== "own") {
    return false;
  }
  const loaded = await document.fonts.load(`13px "${OWN_FACE}"`, "iW0").catch(() => []);
  const pen = document.createElement("canvas").getContext("2d");
  if (loaded.length === 0 || pen === null) return false;
  pen.font = `100px "${OWN_FACE}"`;
  const widths = [..."iWm0."].map((letter) => pen.measureText(letter).width);
  return Math.max(...widths) - Math.min(...widths) < 1;
}

/**
 * The screen's punctuation spacing. Chrome's default `text-spacing-trim: normal` halves a
 * fullwidth mark next to another one, and xterm measures a glyph's width from a run of that one
 * glyph, so 。：、 measured one cell and the renderer padded each drawn mark by another cell and
 * a half. `space-all` keeps every wide character at its full advance: two cells, measured and
 * drawn alike.
 */
export const TERMINAL_TEXT_SPACING_TRIM = "space-all";

/** Sets the screen's text spacing on the element xterm opens into, before it first measures. */
export function applyTerminalTextSpacing(element: HTMLElement): void {
  element.style.setProperty("text-spacing-trim", TERMINAL_TEXT_SPACING_TRIM);
}

let wideFace: Promise<boolean> | null = null;

/**
 * Registers the wide face once for the document; resolves to whether a system face answered.
 * Where none does (or the browser has no FontFace) the screen keeps the system's own fallback.
 */
export function loadTerminalWideFace(): Promise<boolean> {
  if (wideFace !== null) return wideFace;
  if (typeof FontFace === "undefined" || typeof document === "undefined" || !document.fonts) {
    wideFace = Promise.resolve(false);
    return wideFace;
  }
  try {
    const face = new FontFace(WIDE_FACE, WIDE_SOURCES, {
      sizeAdjust: "120%",
      unicodeRange: WIDE_RANGE,
    } as FontFaceDescriptors);
    wideFace = face.load().then(
      (loaded) => {
        document.fonts.add(loaded);
        return true;
      },
      () => false,
    );
  } catch {
    wideFace = Promise.resolve(false);
  }
  return wideFace;
}

/** `rgb(r, g, b)` and `#rrggbb` as hex; any other colour syntax through a canvas pixel. */
function toHex(color: string): string | null {
  const value = color.trim();
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value);
  const hex = (parts: ArrayLike<number>): string =>
    `#${[parts[0], parts[1], parts[2]].map((n) => (n ?? 0).toString(16).padStart(2, "0")).join("")}`;
  if (rgb) {
    if (rgb[4] !== undefined && Number(rgb[4]) < 1) return null;
    return hex([Number(rgb[1]), Number(rgb[2]), Number(rgb[3])]);
  }
  if (value === "" || value === "transparent") return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return null;
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const pixel = context.getImageData(0, 0, 1, 1).data;
    return pixel[3] === 255 ? hex(pixel) : null;
  } catch {
    return null;
  }
}

/**
 * The surface and ink of the pane the screen sits in, as the colours xterm takes: `element`
 * carries `bg-background text-foreground`, so these are the kit's tokens as the terminal's own
 * mode and the theme pack resolve them. Null while the element is off the page (a pooled view
 * between two docks) or its fill is not opaque.
 */
export function screenSurface(
  element: HTMLElement,
): { background: string; foreground: string } | null {
  if (!element.isConnected) return null;
  const style = getComputedStyle(element);
  const background = toHex(style.backgroundColor);
  const foreground = toHex(style.color);
  return background !== null && foreground !== null ? { background, foreground } : null;
}
