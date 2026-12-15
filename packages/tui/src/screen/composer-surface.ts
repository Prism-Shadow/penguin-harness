import { sliceByColumn, visibleWidth } from "@earendil-works/pi-tui";
import { createRowShader, detectColorDepth, detectTerminalAppearance } from "./theme.js";

/**
 * Composer surface helper for full-width neutral shading in capable terminals
 * with automatic native-border fallback on `NO_COLOR` and low-color terminals.
 */
export type ComposerSurfaceMode = "native" | "256color" | "truecolor";

// Quiet neutral surface shades tuned for both dark and light terminal palettes.
const DARK_TRUECOLOR_BG_FOCUSED = "\x1b[48;2;38;38;42m";
const DARK_TRUECOLOR_BG_UNFOCUSED = "\x1b[48;2;30;30;33m";
const LIGHT_TRUECOLOR_BG_FOCUSED = "\x1b[48;2;238;238;240m";
const LIGHT_TRUECOLOR_BG_UNFOCUSED = "\x1b[48;2;244;244;246m";
const DARK_256_BG_FOCUSED = "\x1b[48;5;236m";
const DARK_256_BG_UNFOCUSED = "\x1b[48;5;235m";
const LIGHT_256_BG_FOCUSED = "\x1b[48;5;254m";
const LIGHT_256_BG_UNFOCUSED = "\x1b[48;5;255m";

/**
 * Detect whether the current terminal supports a quiet neutral shaded composer surface
 * (`truecolor` or `256color`) or should fall back to native horizontal borders (`native`).
 */
export function detectComposerSurfaceMode(
  colorEnabled: boolean,
  env: NodeJS.ProcessEnv = process.env,
): ComposerSurfaceMode {
  const depth = detectColorDepth(colorEnabled, env);
  if (depth === "truecolor") return "truecolor";
  if (depth === "256") return "256color";
  return "native";
}

/** Detect light terminal backgrounds advertised via `COLORFGBG` (e.g. `0;15` or `0;7`). */
export function isLightTerminalPalette(env: NodeJS.ProcessEnv = process.env): boolean {
  return detectTerminalAppearance(env) === "light";
}

/** Resolve the ANSI background escape sequence for the composer surface, or `null` for native fallback. */
export function resolveComposerSurfaceBg(
  colorEnabled: boolean,
  focused: boolean,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const mode = detectComposerSurfaceMode(colorEnabled, env);
  if (mode === "native") return null;
  const light = isLightTerminalPalette(env);
  if (mode === "truecolor") {
    if (light) return focused ? LIGHT_TRUECOLOR_BG_FOCUSED : LIGHT_TRUECOLOR_BG_UNFOCUSED;
    return focused ? DARK_TRUECOLOR_BG_FOCUSED : DARK_TRUECOLOR_BG_UNFOCUSED;
  }
  if (light) return focused ? LIGHT_256_BG_FOCUSED : LIGHT_256_BG_UNFOCUSED;
  return focused ? DARK_256_BG_FOCUSED : DARK_256_BG_UNFOCUSED;
}

/**
 * Shade `line` across the full `width` with `bgAnsi`, re-applying the background after any
 * inner SGR resets while keeping `CURSOR_MARKER` and fake-cursor APC sequences intact.
 */
export function applyFullWidthBackground(line: string, width: number, bgAnsi: string): string {
  return createRowShader(true, bgAnsi)(line, width);
}

/** Render one full-width shaded top/bottom padding row, with an optional quiet scroll indicator. */
export function renderShadedPaddingRow(
  width: number,
  bgAnsi: string,
  scrollIndicator?: string,
  dimFn?: (text: string) => string,
): string {
  const safeWidth = Math.max(1, width);
  if (!scrollIndicator) {
    return applyFullWidthBackground("", safeWidth, bgAnsi);
  }
  const lead = safeWidth >= 6 ? "  " : "";
  const budget = Math.max(1, safeWidth - lead.length);
  const clipped =
    visibleWidth(scrollIndicator) <= budget
      ? scrollIndicator
      : budget === 1
        ? "…"
        : `${sliceByColumn(scrollIndicator, 0, budget - 1, true)}…`;
  const styled = dimFn ? dimFn(clipped) : clipped;
  return applyFullWidthBackground(`${lead}${styled}`, safeWidth, bgAnsi);
}
