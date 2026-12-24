/**
 * A theme of the reader's own: a base theme and the few values that differ from it. Everything
 * else follows the base, also when the base changes. It holds colours, two sizes and fonts, never
 * a piece of a style sheet, so one that comes from somebody else can do no more than look odd.
 *
 * Four colours are chosen; `ownThemeValues` works out the rest from them (the raised and recessed
 * planes, the lines, the quiet text), each moved as little as it takes to stay readable.
 */
import type { OwnFonts } from "@prismshadow/penguin-ui/boot";
import { parseOwnFont, OWN_FONT_KINDS } from "@prismshadow/penguin-ui/boot";

export const OWN_THEME_COLORS = ["accent", "main", "sidebar", "text"] as const;
export type OwnThemeColor = (typeof OWN_THEME_COLORS)[number];
export type OwnThemeColors = Partial<Record<OwnThemeColor, string>>;
export const OWN_THEME_SPACINGS = ["compact", "roomy"] as const;
export type OwnThemeSpacing = (typeof OWN_THEME_SPACINGS)[number];
export type ModeName = "light" | "dark";
export const OWN_RADIUS_MAX = 20;
export const OWN_THEMES_MAX = 20;

export interface OwnTheme {
  id: string;
  name: string;
  /** The theme everything not said here comes from. */
  base: string;
  light: OwnThemeColors;
  dark: OwnThemeColors;
  /** 0–20 px: a card's corner, by which the others go. */
  radius?: number;
  spacing?: OwnThemeSpacing;
  fonts?: OwnFonts;
}

// ---------------------------------------------------------------------------------------------
// Reading one

const ID = /^[a-z0-9]{8}$/;
const BASE = /^[A-Za-z0-9_-]{1,64}$/;
const HEX = /^#[0-9a-f]{6}$/;
/** One line of up to 40 characters, none of them invisible. */
const NAME = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]{1,40}$/u;

export const isHex = (value: unknown): value is string =>
  typeof value === "string" && HEX.test(value);
export const isOwnThemeName = (value: unknown): value is string =>
  typeof value === "string" && NAME.test(value) && value.trim() === value;

/** `#abc`, `ABCDEF` or `#AbCdEf` as `#rrggbb`; null when it is no colour. */
export function hexOf(text: string): string | null {
  const digits = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text.trim())?.[1]?.toLowerCase();
  if (digits === undefined) return null;
  return `#${digits.length === 3 ? digits.replace(/./g, "$&$&") : digits}`;
}

/**
 * A theme as somebody else wrote it, with what is not understood left out and named in `ignored`;
 * null when it is none at all. Everything that reads one goes through here.
 */
export function readOwnTheme(raw: unknown): { theme: OwnTheme; ignored: string[] } | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const { id, name, base, light, dark, radius, spacing, fonts, ...rest } = raw as Record<
    string,
    unknown
  >;
  if (!isOwnThemeName(name) || typeof base !== "string" || !BASE.test(base)) return null;
  const ignored = Object.keys(rest);
  const theme: OwnTheme = {
    id: typeof id === "string" && ID.test(id) ? id : "",
    name,
    base,
    light: {},
    dark: {},
  };
  for (const [mode, side] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    if (typeof side !== "object" || side === null) {
      if (side !== undefined) ignored.push(mode);
      continue;
    }
    for (const [key, value] of Object.entries(side)) {
      if ((OWN_THEME_COLORS as readonly string[]).includes(key) && isHex(value)) {
        theme[mode][key as OwnThemeColor] = value;
      } else ignored.push(`${mode}.${key}`);
    }
  }
  if (Number.isInteger(radius) && (radius as number) >= 0 && (radius as number) <= OWN_RADIUS_MAX) {
    theme.radius = radius as number;
  } else if (radius !== undefined) ignored.push("radius");
  if ((OWN_THEME_SPACINGS as readonly unknown[]).includes(spacing)) {
    theme.spacing = spacing as OwnThemeSpacing;
  } else if (spacing !== undefined) ignored.push("spacing");
  if (typeof fonts === "object" && fonts !== null) {
    const read: OwnFonts = {};
    for (const [key, value] of Object.entries(fonts)) {
      const kind = OWN_FONT_KINDS.find((known) => known === key);
      const font = kind === undefined ? null : parseOwnFont(value);
      if (kind !== undefined && font !== null) read[kind] = font;
      else ignored.push(`fonts.${key}`);
    }
    if (Object.keys(read).length > 0) theme.fonts = read;
  } else if (fonts !== undefined) ignored.push("fonts");
  return { theme, ignored };
}

/** The account's list; what is not a theme in it is left out. */
export function readOwnThemes(raw: unknown): OwnTheme[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  return raw
    .slice(0, OWN_THEMES_MAX)
    .map((entry) => readOwnTheme(entry)?.theme)
    .filter((theme): theme is OwnTheme => {
      if (theme === undefined || theme.id === "" || seen.has(theme.id)) return false;
      seen.add(theme.id);
      return true;
    });
}

/** The themes with these files of the account gone: what used one shows its base's font. */
export const themesWithoutFonts = (
  themes: readonly OwnTheme[],
  files: readonly string[],
): OwnTheme[] =>
  themes.map(({ fonts, ...theme }) => {
    const kept = Object.entries(fonts ?? {}).filter(
      ([, font]) => font.file === undefined || !files.includes(font.file),
    );
    return kept.length === 0 ? theme : { ...theme, fonts: Object.fromEntries(kept) as OwnFonts };
  });

/** How many things the theme changes. */
export const changesOf = ({ light, dark, radius, spacing, fonts }: OwnTheme): number =>
  Object.keys(light).length +
  Object.keys(dark).length +
  Object.keys(fonts ?? {}).length +
  (radius === undefined ? 0 : 1) +
  (spacing === undefined ? 0 : 1);

// ---------------------------------------------------------------------------------------------
// The file one is passed on in

const FILE_KIND = "penguin-theme";

/**
 * The theme as a file: values and font names. A font's own file stays in the account, so what is
 * only true of that file is not said either.
 */
export function exportOwnTheme({ id: _id, fonts, ...theme }: OwnTheme): string {
  const named = Object.fromEntries(
    Object.entries(fonts ?? {}).map(([kind, { file, name, scale, ...installed }]) => [
      kind,
      { name, scale, ...(file === undefined ? installed : {}) },
    ]),
  );
  const { name, base, light, dark, radius, spacing } = theme;
  const body = {
    kind: FILE_KIND,
    version: 1,
    name,
    base,
    light,
    dark,
    radius,
    spacing,
    ...(fonts === undefined ? {} : { fonts: named }),
  };
  return `${JSON.stringify(body, null, 2)}\n`;
}

export const OWN_THEME_FILE_MAX = 64 * 1024;

export function importOwnTheme(text: string): { theme: OwnTheme; ignored: string[] } | null {
  try {
    const parsed: unknown = JSON.parse(text);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { kind, version, ...theme } = parsed as Record<string, unknown>;
    if (kind !== FILE_KIND || version !== 1) return null;
    // The id of a file in somebody else's account says nothing here.
    const files: string[] = [];
    const fonts = Object.entries(theme.fonts ?? {}).map(([key, font]: [string, unknown]) => {
      if (typeof font !== "object" || font === null || !("file" in font)) return [key, font];
      const { file: _file, ...named } = font;
      files.push(`fonts.${key}.file`);
      return [key, named];
    });
    const read = readOwnTheme(
      files.length > 0 ? { ...theme, fonts: Object.fromEntries(fonts) } : theme,
    );
    return read && { ...read, ignored: [...read.ignored, ...files] };
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------------------------
// Colour

type Rgb = readonly [number, number, number];
const rgb = (hex: string): Rgb =>
  [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as unknown as Rgb;

/** `b` in `a` by `share`, 0 to 1. */
export function mix(a: string, b: string, share: number): string {
  const [from, to] = [rgb(a), rgb(b)];
  return `#${from
    .map((v, i) =>
      Math.round(v + (to[i]! - v) * share)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as unknown as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG's contrast, 1 to 21. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** The lowest contrast `color` has over any of the grounds. */
const least = (color: string, grounds: readonly string[]): number =>
  Math.min(...grounds.map((ground) => contrast(color, ground)));

/**
 * The colour moved toward black or white by the least that brings it to `want` over every ground;
 * where nothing does, black or white, whichever reads better.
 */
export function readable(color: string, grounds: readonly string[], want: number): string {
  if (least(color, grounds) >= want) return color;
  for (let share = 0.02; share < 1; share += 0.02) {
    for (const end of ["#000000", "#ffffff"]) {
      const moved = mix(color, end, share);
      if (least(moved, grounds) >= want) return moved;
    }
  }
  return least("#000000", grounds) >= least("#ffffff", grounds) ? "#000000" : "#ffffff";
}

// ---------------------------------------------------------------------------------------------
// From a theme to the page's values

/** What the base theme paints in one mode, read from the page (`readBaseColors`). */
export interface BaseColors extends Record<OwnThemeColor, string> {
  success: string;
  info: string;
  danger: string;
  attention: string;
}
export type BaseLook = Record<ModeName, BaseColors> & {
  /** rem */
  spacing: number;
  /** px: a card's corner. */
  radius: number;
  /** Buttons are round-ended in it. */
  pill: boolean;
};

const other = (mode: ModeName): ModeName => (mode === "light" ? "dark" : "light");

/**
 * The four colours as they show in one mode. An accent changed in the other mode alone comes along,
 * moved until it reads here (`matched`).
 */
export function shownColors(
  theme: Pick<OwnTheme, "light" | "dark">,
  mode: ModeName,
  base: BaseColors,
): Record<OwnThemeColor, string> & { matched: boolean } {
  const { accent, main, sidebar, text } = { ...base, ...theme[mode] };
  const elsewhere = theme[other(mode)].accent;
  const matched = theme[mode].accent === undefined && elsewhere !== undefined;
  return {
    accent: matched ? readable(elsewhere, [main], 4.5) : accent,
    main,
    sidebar,
    text,
    matched,
  };
}

/** Under 4.5 it is said; under 3 the theme shows in its preview only. */
export const CONTRAST_WANTED = 4.5;
export const CONTRAST_LEAST = 3;

export interface ThemeChecks {
  /** The accent over the main area. */
  accent: number;
  /** The text over the harder of the two grounds. */
  text: number;
  /** That ground is the sidebar. */
  onSidebar: boolean;
}

export function checkColors(shown: Record<OwnThemeColor, string>): ThemeChecks {
  const [main, sidebar] = [contrast(shown.text, shown.main), contrast(shown.text, shown.sidebar)];
  return {
    accent: contrast(shown.accent, shown.main),
    text: Math.min(main, sidebar),
    onSidebar: sidebar < main,
  };
}

/** The modes in which the theme's text can hardly be read. */
export const unreadableIn = (theme: OwnTheme, base: BaseLook): ModeName[] =>
  (["light", "dark"] as const).filter(
    (mode) => checkColors(shownColors(theme, mode, base[mode])).text < CONTRAST_LEAST,
  );

/** Compact and roomy, as a share of the base's space unit. */
const SPACING: Readonly<Record<OwnThemeSpacing, number>> = { compact: 0.86, roomy: 1.14 };

/** Every token the theme sets in one mode; what it does not change stays the base's. */
export function ownThemeValues(
  theme: OwnTheme,
  mode: ModeName,
  base: BaseLook,
): Record<string, string> {
  const values: Record<string, string> = {};
  const own = theme[mode];
  const shown = shownColors(theme, mode, base[mode]);
  const { accent, main, sidebar, text } = shown;
  if (own.accent !== undefined || shown.matched) {
    values["--ui-accent"] = accent;
    values["--ui-accent-fg"] =
      contrast("#ffffff", accent) >= contrast("#111111", accent) ? "#ffffff" : "#111111";
  }
  if (own.sidebar !== undefined) values["--ui-shell-field"] = sidebar;
  if (own.main !== undefined || own.text !== undefined || own.sidebar !== undefined) {
    // A light main area is its own cards; on a dark one they stand a step lighter.
    const raised = luminance(main) < 0.18 ? mix(main, "#ffffff", 0.045) : main;
    const recessed = mix(main, text, luminance(main) < 0.18 ? 0.02 : 0.04);
    const filled = mix(raised, text, 0.07);
    const grounds = [main, sidebar, filled, recessed];
    const tone = (color: string) => readable(color, [main, recessed], CONTRAST_WANTED);
    // The base's own surfaces stay under a new text or sidebar colour alone.
    const surfaces = {
      "--ui-canvas": main,
      "--ui-shell-main-bg": main,
      "--ui-surface": raised,
      "--ui-overlay": raised,
      "--ui-surface-muted": filled,
      "--ui-fill-neutral": filled,
      "--ui-inset": recessed,
      "--ui-code-bg": recessed,
    };
    const inks = {
      "--ui-code-line": mix(main, text, 0.1),
      "--ui-line": mix(main, text, 0.11),
      "--ui-line-muted": mix(main, text, 0.07),
      "--ui-divider": mix(main, text, 0.07),
      "--ui-line-emphasis": mix(main, text, 0.22),
      "--ui-fg": text,
      "--ui-fg-subtle": mix(text, main, 0.5),
      "--ui-tone-success-fg": tone(base[mode].success),
      "--ui-tone-info-fg": tone(base[mode].info),
      "--ui-tone-danger-fg": tone(base[mode].danger),
      "--ui-tone-attention-fg": tone(base[mode].attention),
    };
    Object.assign(
      values,
      own.main === undefined ? {} : surfaces,
      own.main === undefined && own.text === undefined ? {} : inks,
      // Quiet text stands on the sidebar too.
      { "--ui-fg-muted": readable(mix(text, main, 0.38), grounds, CONTRAST_WANTED) },
    );
  }
  if (theme.radius !== undefined) {
    const rem = (share: number) => `${+((theme.radius! * share) / 16).toFixed(4)}rem`;
    values["--ui-radius-xs"] = rem(0.5);
    values["--ui-radius-sm"] = rem(0.67);
    values["--ui-radius-md"] = rem(1);
    values["--ui-radius-lg"] = rem(1.6);
    values["--ui-radius-xl"] = rem(2);
    // Round-ended buttons stay so until every corner is square; square ones round with the rest.
    if (theme.radius === 0) {
      values["--ui-radius-control"] = "0rem";
      values["--ui-radius-pill"] = "0rem";
    } else if (!base.pill) {
      values["--ui-radius-control"] = rem(1);
      values["--ui-radius-pill"] = "999rem";
    }
  }
  if (theme.spacing !== undefined) {
    values["--ui-space-unit"] = `${+(base.spacing * SPACING[theme.spacing]).toFixed(4)}rem`;
  }
  return values;
}
