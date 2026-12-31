/**
 * How a terminal looks. Its appearance is a setting of its own (see TerminalThemeMode), so a dark
 * terminal can sit in a light app and a light one in a dark app. The chrome around the screen is
 * drawn with the kit's tokens, which are pointed at the terminal's mode here: a dark terminal takes
 * the kit's `dark` class; no class undoes `.dark`, so a light one gets the light values inline.
 *
 * The screen takes its surface and ink from the pane it sits in, under any theme pack, and its
 * sixteen ANSI colours and its faces from here.
 */
import type { CSSProperties } from "react";
// Types only: the xterm runtime is loaded lazily (terminal-view.tsx).
import type { ITheme, Terminal as XTerminal } from "@xterm/xterm";
import { OWN_FONT_FACES } from "@prismshadow/penguin-kit/boot";
import { useTheme } from "@prismshadow/penguin-web/internal";

export interface TerminalChrome {
  /** Spread on the chrome's root element: scopes the kit's tokens to the terminal's mode. */
  root: { className: string; style: CSSProperties | undefined };
}

/** The kit's light values (its tokens.css `:root`) for the tokens the chrome reads. */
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
  if (terminalDark) return { root: { className: dark ? "" : "dark", style: undefined } };
  return { root: { className: "", style: dark ? LIGHT_TOKENS : undefined } };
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
 * Sets the screen's text spacing on the element xterm opens into, before it first measures. Chrome
 * halves a fullwidth mark next to another one, and xterm measures a glyph in a run of that one glyph:
 * 。：、 measured one cell and were drawn with a gap behind each.
 */
export function applyTerminalTextSpacing(element: HTMLElement): void {
  element.style.setProperty("text-spacing-trim", "space-all");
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

/** An opaque colour of any syntax as hex, by way of a canvas pixel; null for any other. */
function toHex(color: string): string | null {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  if (pen === null) return null;
  pen.fillStyle = color;
  pen.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0, alpha] = pen.getImageData(0, 0, 1, 1).data;
  if (alpha !== 255) return null;
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The surface and ink of the pane the screen sits in, as the colours xterm takes. Null while the
 * element is off the page (a pooled view between two docks) or its fill is not opaque.
 */
function screenSurface(element: HTMLElement): { background: string; foreground: string } | null {
  if (!element.isConnected) return null;
  const style = getComputedStyle(element);
  const background = toHex(style.backgroundColor);
  const foreground = toHex(style.color);
  return background !== null && foreground !== null ? { background, foreground } : null;
}

/**
 * The screen's own palette, one per appearance. Two things matter here.
 *
 * The surface colours are the app's, not a terminal's: `#0a0a0a`/`#ffffff` are the kit's
 * canvas (`--background` in packages/kit/src/styles/tokens.css, oklch 0.145 and 1) and the inks
 * are its `--foreground`. A panel docked inside the app that brought its own charcoal along read
 * as a foreign window sitting on top of it.
 *
 * The sixteen ANSI slots are NOT the app's palette and must not be: programs pick them by
 * meaning ("red = error"), so they have to stay recognisable, and legible against the
 * background they land on — which is why light mode has its own set rather than a dimmed
 * copy. These are the values editor terminals converged on; xterm's built-in defaults are
 * VGA-bright and unreadable on white.
 */
const DARK_THEME = {
  background: "#0a0a0a",
  foreground: "#fafafa",
  cursor: "#fafafa",
  cursorAccent: "#0a0a0a",
  selectionBackground: "rgba(255, 255, 255, 0.18)",
  black: "#000000",
  red: "#cd3131",
  green: "#0dbc79",
  yellow: "#e5e510",
  blue: "#2472c8",
  magenta: "#bc3fbc",
  cyan: "#11a8cd",
  white: "#e5e5e5",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#23d18b",
  brightYellow: "#f5f543",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#ffffff",
};

const LIGHT_THEME = {
  background: "#ffffff",
  foreground: "#0a0a0a",
  cursor: "#0a0a0a",
  cursorAccent: "#ffffff",
  selectionBackground: "rgba(0, 0, 0, 0.12)",
  black: "#000000",
  red: "#cd3131",
  green: "#00bc00",
  yellow: "#949800",
  blue: "#0451a5",
  magenta: "#bc05bc",
  cyan: "#0598bc",
  white: "#555555",
  brightBlack: "#666666",
  brightRed: "#cd3131",
  brightGreen: "#14ce14",
  brightYellow: "#b5ba00",
  brightBlue: "#0451a5",
  brightMagenta: "#bc05bc",
  brightCyan: "#0598bc",
  brightWhite: "#a5a5a5",
};

/** The palette for an appearance, on the pane's own fill and ink where they can be read. */
export function terminalTheme(dark: boolean, host?: HTMLElement | null): ITheme {
  const theme = dark ? DARK_THEME : LIGHT_THEME;
  const surface = host ? screenSurface(host) : null;
  if (surface === null) return theme;
  return {
    ...theme,
    background: surface.background,
    foreground: surface.foreground,
    cursor: surface.foreground,
    cursorAccent: surface.background,
  };
}

/** Paints the palette of terminalTheme, unless `term` wears it already: setting one redraws it all. */
export function applyTheme(term: XTerminal, dark: boolean, host: HTMLElement | null): void {
  const theme = terminalTheme(dark, host);
  if (JSON.stringify(theme) !== JSON.stringify(term.options.theme)) term.options.theme = theme;
}
