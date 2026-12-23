/**
 * A theme of the reader's own on the page: what its base paints, read once from the page itself,
 * and the values it changes. They are set inline on the root (`applyThemePaint`), so they win over
 * the theme's sheet in either mode, and an element that scopes a theme of its own (a tile in the
 * picker) is left as it is. The browser keeps the worked-out values (`penguin.ownThemePaint`),
 * which is all the pre-paint script needs to show the same first frame.
 */
import type { ThemePaint } from "@prismshadow/penguin-ui/boot";
import {
  ownThemeValues,
  unreadableIn,
  type BaseColors,
  type BaseLook,
  type ModeName,
  type OwnTheme,
} from "./own-theme";

const COLORS: Readonly<Record<keyof BaseColors, string>> = {
  accent: "--ui-accent",
  main: "--ui-shell-main-bg",
  sidebar: "--ui-shell-field",
  text: "--ui-fg",
  success: "--ui-tone-success-fg",
  info: "--ui-tone-info-fg",
  danger: "--ui-tone-danger-fg",
  attention: "--ui-tone-attention-fg",
};

/** `rgb(1, 2, 3)` or `color(srgb 0.1 0.2 0.3)`, as a computed colour reads; null for another form. */
export function hexOf(color: string): string | null {
  const scale = /^rgba?\(/.test(color) ? 1 : color.startsWith("color(srgb ") ? 255 : null;
  const numbers = color.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number);
  if (scale === null || numbers === undefined || numbers.length < 3) return null;
  const byte = (n: number) =>
    Math.min(255, Math.max(0, Math.round(n * scale)))
      .toString(16)
      .padStart(2, "0");
  return `#${numbers.slice(0, 3).map(byte).join("")}`;
}

/**
 * What a theme paints in both modes, or null while its stylesheet is not in. A hidden element that
 * scopes the theme resolves every value, whatever the page wears.
 */
export function readBaseLook(doc: Document, themeId: string): BaseLook | null {
  const probe = doc.createElement("div");
  probe.setAttribute("data-theme-scope", "");
  probe.setAttribute("data-theme", themeId);
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
  const ink = doc.createElement("i");
  // The page's own transitions would answer with a colour on its way.
  ink.style.transition = "none";
  probe.append(ink);
  doc.body.append(probe);
  try {
    const read = (mode: ModeName): BaseColors | null => {
      probe.classList.toggle("dark", mode === "dark");
      const colors: Partial<BaseColors> = {};
      for (const [name, token] of Object.entries(COLORS)) {
        ink.style.color = `var(${token})`;
        const hex = hexOf(getComputedStyle(ink).color);
        if (hex === null) return null;
        colors[name as keyof BaseColors] = hex;
      }
      return colors as BaseColors;
    };
    const light = read("light");
    const dark = read("dark");
    const style = getComputedStyle(probe);
    const spacing = Number.parseFloat(style.getPropertyValue("--ui-space-unit"));
    if (light === null || dark === null || !(spacing > 0)) return null;
    const round = Number.parseFloat(style.getPropertyValue("--ui-radius-control"));
    // `--ui-radius-md` is what `ownThemeValues` sets to the chosen corner.
    const corner = style.getPropertyValue("--ui-radius-md");
    const radius = Number.parseFloat(corner) * (corner.trim().endsWith("rem") ? 16 : 1) || 0;
    return { light, dark, spacing, radius, pill: round > 100 };
  } finally {
    probe.remove();
  }
}

/** What the page takes from the theme: a mode whose text can't be read keeps the base's values. */
export function readablePaint(theme: OwnTheme, base: BaseLook): ThemePaint {
  const hidden = unreadableIn(theme, base);
  const values = (mode: ModeName) =>
    hidden.includes(mode) ? {} : ownThemeValues(theme, mode, base);
  return { light: values("light"), dark: values("dark"), fonts: theme.fonts ?? {} };
}
