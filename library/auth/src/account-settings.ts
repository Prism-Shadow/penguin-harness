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

/** The custom background's display settings, as the Web App stores them. */
export interface BackgroundSettingsDto {
  /** 0–100: how much of the page colour shows through the image. */
  transparency: number;
  mode: string;
  position: string;
  /** Which picture shows: "own" (also when absent), "none", or one of the app's by name. */
  picture?: string;
}

/** A font of the user's own for one kind of text: a file the account keeps, or an installed one. */
export interface OwnFontDto {
  /** What the font is called; an installed one is found by it. */
  name: string;
  /** The file's id; absent for an installed font. */
  file?: string;
  /** The bold cut: another file's id, or the installed cut's full name. */
  bold?: string;
  /** One file with every weight. */
  variable?: boolean;
  /** 88–114: per cent of its drawn size, so its letters stand as high as the theme's. */
  scale: number;
}

/** The kinds of text a font is chosen for. */
export const OWN_FONT_KINDS = ["latin", "cjk", "mono"] as const;
export type OwnFontsDto = Partial<Record<(typeof OWN_FONT_KINDS)[number], OwnFontDto>>;

/** Preferences whose value is one token of the Web App's vocabulary. */
const TOKEN_FIELDS = [
  "themeMode",
  "themeId",
  "accent",
  "textSize",
  "fontLatin",
  "fontCjk",
  "fontMono",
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
}
