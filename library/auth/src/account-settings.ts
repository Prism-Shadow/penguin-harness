/**
 * The Settings pages' preferences as PUT /api/me/prefs accepts them: shape only.
 *
 * The values are the Web App's own vocabulary (a theme id, an accent preset, a font id), and the
 * Web App reads anything it does not know as that preference's default, so the server does not
 * keep a second copy of those lists to drift from the first. What it does hold the line on is the
 * shape — a short token, a boolean, the background's four fields, a font's name — so the free-form document
 * cannot be used to store something else under a known name. `null` clears a preference.
 */
import { badRequest } from "@prismshadow/penguin-library-http/errors";
import { fontName } from "./font-facts.js";
import type {
  BackgroundSettingsDto,
  OwnFontDto,
  OwnFontsDto,
  OwnThemeColorsDto,
  OwnThemeDto,
} from "./types.js";

export type { BackgroundSettingsDto, OwnFontDto, OwnFontsDto, OwnThemeColorsDto, OwnThemeDto };

/** The kinds of text a font is chosen for. */
export const OWN_FONT_KINDS = [
  "latin",
  "cjk",
  "mono",
] as const satisfies readonly (keyof OwnFontsDto)[];

/** Preferences whose value is one token of the Web App's vocabulary. */
const TOKEN_FIELDS = [
  "themeMode",
  "themeId",
  "accent",
  "textSize",
  "fontLatin",
  "fontCjk",
  "fontMono",
  "ownTheme",
  "lang",
  "currency",
  "terminalTheme",
  "activityDisplayMode",
  "steerMode",
  "sendShortcut",
  "pluginsLayout",
] as const;

/** Preferences that are a switch. */
const FLAG_FIELDS = [
  "toolAliases",
  "notifications",
  "launcherHidden",
  "uploadOriginalImages",
] as const;

const TOKEN = /^[A-Za-z0-9_-]{1,64}$/;
/** A background mode or position: lowercase words ("cover", "center top"). */
const BACKGROUND_WORDS = /^[a-z]+( [a-z]+)?$/;
const BACKGROUND_PICTURE = /^[a-z]{1,32}$/;

/** A name that can stand in a style sheet's string as it is: no quote, backslash, bracket or line end. */
const FONT_NAME = /^[^"\\<>]{1,80}$/;
const FONT_FILE = /^[A-Za-z0-9_-]{22}$/;

function parseOwnFonts(raw: unknown): OwnFontsDto {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw badRequest("ownFonts must be an object of latin, cjk and mono, or null.");
  }
  const named = (value: unknown): value is string =>
    typeof value === "string" && FONT_NAME.test(value) && fontName(value) === value;
  const fonts: OwnFontsDto = {};
  for (const kind of OWN_FONT_KINDS) {
    const value = (raw as Record<string, unknown>)[kind];
    if (value === undefined || value === null) continue;
    const { name, file, bold, variable, scale } = value as Record<string, unknown>;
    if (!named(name) || (bold !== undefined && !named(bold))) {
      throw badRequest(`ownFonts.${kind} must name a font in one line of at most 80 characters.`);
    }
    if (file !== undefined && (typeof file !== "string" || !FONT_FILE.test(file))) {
      throw badRequest(`ownFonts.${kind}.file must be the id of a font file.`);
    }
    if (typeof scale !== "number" || !(scale >= 88 && scale <= 114)) {
      throw badRequest(`ownFonts.${kind}.scale must be a number from 88 to 114.`);
    }
    fonts[kind] = {
      name,
      ...(file !== undefined ? { file } : {}),
      ...(bold !== undefined ? { bold } : {}),
      ...(variable === true ? { variable } : {}),
      scale,
    };
  }
  return fonts;
}

export const OWN_THEME_COLORS = [
  "accent",
  "main",
  "sidebar",
  "text",
] as const satisfies readonly (keyof OwnThemeColorsDto)[];
export const OWN_THEMES_MAX = 20;

const THEME_ID = /^[a-z0-9]{8}$/;
/** One line of up to 40 characters, none of them invisible. */
const THEME_NAME = /^[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]{1,40}$/u;
const HEX = /^#[0-9a-f]{6}$/;

/** The own themes as stored: those fields and no other, so nothing else travels under them. */
function parseOwnThemes(raw: unknown): OwnThemeDto[] {
  if (!Array.isArray(raw) || raw.length > OWN_THEMES_MAX) {
    throw badRequest(`ownThemes must be a list of at most ${OWN_THEMES_MAX} themes, or null.`);
  }
  const ids = new Set<string>();
  return raw.map((entry: unknown, at) => {
    const refuse = (what: string) => badRequest(`ownThemes[${at}]${what}`);
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
      throw refuse(" must be an object.");
    }
    const { id, name, base, light, dark, radius, spacing, fonts } = entry as Record<
      string,
      unknown
    >;
    if (typeof id !== "string" || !THEME_ID.test(id) || ids.has(id)) {
      throw refuse(".id must be 8 lowercase letters or digits, another one for each theme.");
    }
    ids.add(id);
    if (typeof name !== "string" || !THEME_NAME.test(name) || name.trim() !== name) {
      throw refuse(".name must be one line of at most 40 characters.");
    }
    if (typeof base !== "string" || !TOKEN.test(base)) throw refuse(".base must be a theme's id.");
    const colors = (side: "light" | "dark", value: unknown): OwnThemeColorsDto => {
      if (value === undefined) return {};
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        throw refuse(`.${side} must be an object of colors.`);
      }
      const read: OwnThemeColorsDto = {};
      for (const key of OWN_THEME_COLORS) {
        const color = (value as Record<string, unknown>)[key];
        if (color === undefined) continue;
        if (typeof color !== "string" || !HEX.test(color)) {
          throw refuse(`.${side}.${key} must be a color as #rrggbb in lowercase.`);
        }
        read[key] = color;
      }
      return read;
    };
    if (
      radius !== undefined &&
      !(Number.isInteger(radius) && (radius as number) >= 0 && (radius as number) <= 20)
    ) {
      throw refuse(".radius must be a whole number from 0 to 20.");
    }
    if (spacing !== undefined && spacing !== "compact" && spacing !== "roomy") {
      throw refuse(".spacing must be compact or roomy.");
    }
    return {
      id,
      name,
      base,
      light: colors("light", light),
      dark: colors("dark", dark),
      ...(radius !== undefined ? { radius: radius as number } : {}),
      ...(spacing !== undefined ? { spacing } : {}),
      ...(fonts !== undefined && fonts !== null ? { fonts: parseOwnFonts(fonts) } : {}),
    };
  });
}

/** The background settings as stored: those fields and no other, the transparency clamped to 0–100. */
function parseBackground(raw: unknown): BackgroundSettingsDto {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw badRequest("background must be an object of transparency, mode and position, or null.");
  }
  const { transparency, mode, position, picture } = raw as Record<string, unknown>;
  if (typeof transparency !== "number" || !Number.isFinite(transparency)) {
    throw badRequest("background.transparency must be a number from 0 to 100.");
  }
  if (typeof mode !== "string" || !BACKGROUND_WORDS.test(mode)) {
    throw badRequest("background.mode must be a lowercase word.");
  }
  if (typeof position !== "string" || !BACKGROUND_WORDS.test(position)) {
    throw badRequest("background.position must be one or two lowercase words.");
  }
  if (picture !== undefined && (typeof picture !== "string" || !BACKGROUND_PICTURE.test(picture))) {
    throw badRequest("background.picture must be a lowercase word.");
  }
  return {
    transparency: Math.min(100, Math.max(0, transparency)),
    mode,
    position,
    ...(picture !== undefined ? { picture } : {}),
  };
}

/**
 * Validates (and normalizes, in place) the Settings-page preferences a prefs write carries; every
 * other key is left to the route. Throws before anything is stored.
 */
export function validateAccountSettings(body: Record<string, unknown>): void {
  for (const field of TOKEN_FIELDS) {
    const value = body[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== "string" || !TOKEN.test(value)) {
      throw badRequest(`${field} must be a short token (letters, digits, - and _) or null.`);
    }
  }
  for (const field of FLAG_FIELDS) {
    const value = body[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== "boolean") throw badRequest(`${field} must be a boolean or null.`);
  }
  if (body.background !== undefined && body.background !== null) {
    body.background = parseBackground(body.background);
  }
  if (body.ownFonts !== undefined && body.ownFonts !== null) {
    body.ownFonts = parseOwnFonts(body.ownFonts);
  }
  if (body.ownThemes !== undefined && body.ownThemes !== null) {
    body.ownThemes = parseOwnThemes(body.ownThemes);
  }
}
