/**
 * A theme of the reader's own on the page: what its base paints, read once from the page itself,
 * and the values it changes. They are set inline on the root (`applyThemePaint`), so they win over
 * the theme's sheet in either mode, and an element that scopes a theme of its own (a tile in the
 * picker) is left as it is. The browser keeps the worked-out values (`penguin.ownThemePaint`),
 * which is all the pre-paint script needs to show the same first frame.
 */
import type { ThemePaint } from "@prismshadow/penguin-ui/boot";
import { THEME_PACK_ATTR } from "./theme-pack-links";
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

/** Any colour CSS can name as `#rrggbb`: a theme may write oklch, which computes to no `rgb()`. */
function colorReader(doc: Document): (color: string) => string | null {
  const canvas = doc.createElement("canvas");
  canvas.width = canvas.height = 1;
  const pen = canvas.getContext("2d", { willReadFrequently: true });
  return (color) => {
    if (pen === null || color === "") return null;
    pen.fillStyle = color;
    pen.fillRect(0, 0, 1, 1);
    const [r = 0, g = 0, b = 0] = pen.getImageData(0, 0, 1, 1).data;
    return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  };
}

const PROBE_ATTR = "data-theme-probe";

/**
 * What an imported pack's stylesheet sets on the page's root, written for an element that carries
 * `data-theme-probe`: a pack styles the root alone. "" for a built-in theme, null while the pack's
 * sheet is not in.
 */
function packRules(doc: Document, themeId: string): string | null {
  const link = doc.querySelector<HTMLLinkElement>(
    `link[${THEME_PACK_ATTR}="${CSS.escape(themeId)}"]`,
  );
  if (link === null) return "";
  if (link.sheet === null) return null;
  const root = `:root[data-theme="${themeId}"]`;
  const found: string[] = [];
  const visit = (rules: CSSRuleList) => {
    for (const rule of rules) {
      if (rule instanceof CSSLayerBlockRule) visit(rule.cssRules);
      else if (rule instanceof CSSStyleRule && [root, `${root}.dark`].includes(rule.selectorText))
        found.push(rule.cssText.replace(root, `[${PROBE_ATTR}]`));
    }
  };
  visit(link.sheet.cssRules);
  return found.join("\n");
}

/**
 * What a theme paints in both modes, or null while its stylesheet is not in. A hidden element that
 * scopes the theme resolves every value, whatever the page wears; one for a pack takes the pack's
 * values as its own, over those of the theme it starts from.
 */
export function readBaseLook(doc: Document, themeId: string): BaseLook | null {
  const pack = packRules(doc, themeId);
  if (pack === null) return null;
  const rules = doc.createElement("style");
  rules.textContent = pack;
  const probe = doc.createElement("div");
  probe.setAttribute("data-theme-scope", "");
  probe.setAttribute(
    "data-theme",
    pack === "" ? themeId : (doc.documentElement.dataset.themeBase ?? ""),
  );
  probe.setAttribute(PROBE_ATTR, "");
  probe.style.cssText = "position:absolute;visibility:hidden;pointer-events:none";
  const ink = doc.createElement("i");
  // The page's own transitions would answer with a colour on its way.
  ink.style.transition = "none";
  probe.append(ink);
  if (pack !== "") doc.head.append(rules);
  doc.body.append(probe);
  const hexOf = colorReader(doc);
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
    rules.remove();
  }
}

/** What the page takes from the theme: a mode whose text can't be read keeps the base's values. */
export function readablePaint(theme: OwnTheme, base: BaseLook): ThemePaint {
  const hidden = unreadableIn(theme, base);
  const values = (mode: ModeName) =>
    hidden.includes(mode) ? {} : ownThemeValues(theme, mode, base);
  return { light: values("light"), dark: values("dark"), fonts: theme.fonts ?? {} };
}
