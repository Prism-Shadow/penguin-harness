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
 * terminal-view.tsx.
 */
import type { CSSProperties } from "react";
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
  "--accent": "oklch(0.97 0 0)",
  "--accent-foreground": "oklch(0.205 0 0)",
  "--border": "oklch(0.922 0 0)",
  "--input": "oklch(0.922 0 0)",
  "--input-fill": "oklch(0.922 0 0)",
  "--ring": "oklch(0.6 0.14 248)",
  "--destructive": "oklch(0.53 0.205 25)",
  "--success": "oklch(0.52 0.12 162)",
  "--warning": "oklch(0.66 0.16 52)",
} as CSSProperties;

export function useTerminalChrome(): TerminalChrome {
  const { dark, terminalDark } = useTheme();
  if (terminalDark)
    return { dark: true, root: { className: dark ? "" : "dark", style: undefined } };
  return { dark: false, root: { className: "", style: dark ? LIGHT_TOKENS : undefined } };
}
