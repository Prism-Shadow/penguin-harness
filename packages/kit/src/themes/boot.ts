/**
 * Theme attributes on <html>, applied twice: before the first paint by {@link BOOT_SCRIPT} (inlined
 * into the app's index.html), and from then on by the app's theme provider. The first pass keeps a
 * reload from flashing the base theme, another text size, another font or a bare page where the
 * reader's picture will be.
 * The inline copy in index.html must equal {@link BOOT_SCRIPT} byte for byte; a test asserts it.
 */
import {
  ACCENT_PRESET_IDS,
  INITIAL_THEME_ID,
  THEME_API,
  THEME_IDS,
  builtinPack,
  isThemeId,
} from "./tokens";
import type { AccentPreset, ThemeBase, ThemeId } from "./tokens";

/**
 * localStorage keys. `penguin.theme` stores the MODE (light / dark / system). `penguin.fontScale` is
 * the retired three-step size, which {@link readTextSize} maps and removes. `penguin.themePacks` is the
 * browser's cache of the server's imported packs.
 */
export const THEME_STORAGE_KEYS = {
  mode: "penguin.theme",
  themeId: "penguin.themeId",
  accent: "penguin.accent",
  textSize: "penguin.textSize",
  fontLatin: "penguin.fontLatin",
  fontCjk: "penguin.fontCjk",
  fontMono: "penguin.fontMono",
  ownFonts: "penguin.ownFonts",
  /** The account's own themes, a JSON array, and the id of the one that shows. */
  ownThemes: "penguin.ownThemes",
  ownTheme: "penguin.ownTheme",
  /** What that one sets, worked out by the app ({@link ThemePaint}); this browser's alone. */
  ownThemePaint: "penguin.ownThemePaint",
  fontScale: "penguin.fontScale",
  themePacks: "penguin.themePacks",
} as const;

/** What the readers need of `localStorage`; a test passes a Map-backed stand-in. */
export type PreferenceStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

// ---------------------------------------------------------------------------
// Text size
// ---------------------------------------------------------------------------

/** The five text sizes, smallest first: 特小 · 小 · 中 · 大 · 特大. */
export const TEXT_SIZES = ["xs", "s", "m", "l", "xl"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];

/** Text size → root font-size. Every type and density token is rem, so this scales them all. */
export const TEXT_SIZE_PX: Readonly<Record<TextSize, string>> = {
  xs: "14px",
  s: "15px",
  m: "16px",
  l: "18px",
  xl: "20px",
};

/** 16px — what the retired scale called its small step (user decision, 2026-09-29). */
export const DEFAULT_TEXT_SIZE: TextSize = "m";

/** The retired three-step scale and, by index, the size with the same pixels: 16 / 18 / 20px. */
const LEGACY_FONT_SCALES = ["sm", "md", "lg"] as const;
const LEGACY_FONT_SCALE_SIZES: readonly TextSize[] = ["m", "l", "xl"];

export function isTextSize(value: unknown): value is TextSize {
  return (TEXT_SIZES as readonly unknown[]).includes(value);
}

/**
 * The stored text size, or the default. The retired three-step scale is mapped by its pixels and
 * written under the new key on this read. The pre-paint script does the same.
 */
export function readTextSize(storage: PreferenceStorage): TextSize {
  const stored = storage.getItem(THEME_STORAGE_KEYS.textSize);
  if (isTextSize(stored)) return stored;
  const legacy = storage.getItem(THEME_STORAGE_KEYS.fontScale);
  if (legacy === null) return DEFAULT_TEXT_SIZE;
  const size = LEGACY_FONT_SCALE_SIZES[(LEGACY_FONT_SCALES as readonly string[]).indexOf(legacy)];
  if (size !== undefined) storage.setItem(THEME_STORAGE_KEYS.textSize, size);
  storage.removeItem(THEME_STORAGE_KEYS.fontScale);
  return size ?? DEFAULT_TEXT_SIZE;
}

// ---------------------------------------------------------------------------
// Font pairing
// ---------------------------------------------------------------------------

/**
 * One face a user may pair: its id (the attribute's value, and what is stored) and its display label, a
 * proper name. `theme` and `system` are not names: a consumer words those two itself.
 */
export interface FontOption {
  readonly id: string;
  readonly label: string;
}

/** The choice of a font of the reader's own, which {@link OwnFonts} names. */
export const OWN_FONT = "own";

/**
 * A font the reader brought for one kind of text: a file their account keeps (`file`, its id), or
 * one installed on the device, found by its name. Only names, ids and numbers are stored, never a
 * piece of a style sheet; {@link ownFontFaces} writes the sheet from them.
 */
export interface OwnFont {
  name: string;
  file?: string;
  /** The bold cut: another file's id, or the installed cut's full name. */
  bold?: string;
  /** One file holds every weight. */
  variable?: boolean;
  /** 88–114: per cent of its drawn size, so its letters stand as high as the theme's. */
  scale: number;
}
export const OWN_FONT_KINDS = ["latin", "cjk", "mono"] as const;
export type OwnFontKind = (typeof OWN_FONT_KINDS)[number];
export type OwnFonts = Partial<Record<OwnFontKind, OwnFont>>;

/** The family each kind is declared under, and the characters it is asked for (`theme.css` names it). */
export const OWN_FONT_FACES: Readonly<Record<OwnFontKind, { family: string; range: string }>> = {
  latin: { family: "Penguin Own Latin", range: "U+0-2E7F,U+A640-A7FF,U+AB30-AB6F,U+FB00-FB4F" },
  cjk: {
    family: "Penguin Own CJK",
    range: "U+2E80-A4CF,U+AC00-D7AF,U+F900-FAFF,U+FE30-FE4F,U+FF00-FFEF,U+20000-3FFFF",
  },
  mono: { family: "Penguin Own Mono", range: "U+0-10FFFF" },
};

/** A name that can stand in a style sheet's string as it is. */
const FONT_NAME_PATTERN = /^[^"\\<>\x00-\x1f\x7f\u2028\u2029]{1,80}$/;
const FONT_FILE_PATTERN = /^[A-Za-z0-9_-]{22}$/;

/** One stored font as it may be used, or null. */
export function parseOwnFont(raw: unknown): OwnFont | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { name, file, bold, variable, scale } = raw as Record<string, unknown>;
  if (typeof name !== "string" || !FONT_NAME_PATTERN.test(name)) return null;
  if (typeof scale !== "number" || !(scale >= 88 && scale <= 114)) return null;
  if (file !== undefined && !(typeof file === "string" && FONT_FILE_PATTERN.test(file)))
    return null;
  const pattern = file === undefined ? FONT_NAME_PATTERN : FONT_FILE_PATTERN;
  if (bold !== undefined && !(typeof bold === "string" && pattern.test(bold))) return null;
  return {
    name,
    ...(file !== undefined ? { file } : {}),
    ...(bold !== undefined ? { bold } : {}),
    ...(variable === true ? { variable } : {}),
    scale,
  };
}

/** The reader's own fonts; whatever is not one is left out, and its kind shows the theme's. */
export function readOwnFonts(storage: Pick<Storage, "getItem">): OwnFonts {
  try {
    const raw: unknown = JSON.parse(storage.getItem(THEME_STORAGE_KEYS.ownFonts) ?? "null");
    const fonts: OwnFonts = {};
    for (const kind of OWN_FONT_KINDS) {
      const font = parseOwnFont((raw as Partial<Record<OwnFontKind, unknown>> | null)?.[kind]);
      if (font !== null) fonts[kind] = font;
    }
    return fonts;
  } catch {
    return {};
  }
}

/** The `@font-face` rules of one own font. The pre-paint script writes the same ones. */
export function ownFontFace(kind: OwnFontKind, font: OwnFont): string {
  const face = (weight: string, src: string) =>
    `@font-face{font-family:"${OWN_FONT_FACES[kind].family}";font-weight:${weight};font-display:swap;` +
    `size-adjust:${font.scale}%;unicode-range:${OWN_FONT_FACES[kind].range};src:${src}}`;
  const file = (id: string) => `url("/api/me/fonts/${id}")`;
  const regular =
    font.file !== undefined
      ? file(font.file)
      : `local("${font.name}"),local("${font.name} Regular")`;
  return (
    face(font.variable === true ? "1 1000" : "400", regular) +
    (font.bold === undefined
      ? ""
      : face("600 1000", font.file !== undefined ? file(font.bold) : `local("${font.bold}")`))
  );
}

/** What a theme of the reader's own sets on the root, by mode, and the fonts it brings. */
export interface ThemePaint {
  light: Readonly<Record<string, string>>;
  dark: Readonly<Record<string, string>>;
  fonts: OwnFonts;
}
const PAINT_NAME = /^--ui-[a-z0-9-]{1,40}$/;
/** A colour, see-through or not, or a length and nothing else: no function, no address. */
const PAINT_VALUE = /^(?:#[0-9a-f]{6}(?:[0-9a-f]{2})?|\d{1,3}(?:\.\d{1,4})?rem)$/;

/** Sets one mode's values on the root, and takes away those of the mode or the theme before. */
export function applyThemePaint(root: HTMLElement, values: Readonly<Record<string, string>>): void {
  for (const name of Array.from(root.style)) {
    if (name.startsWith("--ui-") && !(name in values)) root.style.removeProperty(name);
  }
  for (const [name, value] of Object.entries(values)) {
    if (PAINT_NAME.test(name) && PAINT_VALUE.test(value)) root.style.setProperty(name, value);
  }
}

/** Marks the `<style>` that holds them. */
export const OWN_FONTS_ATTR = "data-own-fonts";

/**
 * The Latin faces, only those the app already bundles. They replace the reading and chrome sans; a
 * theme's mono face is replaced only by a code font of the reader's own ({@link FontMono}).
 */
export const FONT_LATIN_OPTIONS = [
  { id: "theme", label: "Theme default" },
  { id: "system", label: "System" },
  { id: "mona-sans", label: "Mona Sans" },
  { id: "ibm-plex-sans", label: "IBM Plex Sans" },
  { id: "misans", label: "MiSans" },
] as const satisfies readonly FontOption[];
export type FontLatin = (typeof FONT_LATIN_OPTIONS)[number]["id"] | typeof OWN_FONT;

/** The CJK faces, likewise; they replace `--ui-font-cjk`, which every theme's stacks read. */
export const FONT_CJK_OPTIONS = [
  { id: "theme", label: "Theme default" },
  { id: "system", label: "System" },
  { id: "noto-sans-sc", label: "Noto Sans SC" },
  { id: "misans", label: "MiSans" },
] as const satisfies readonly FontOption[];
export type FontCjk = (typeof FONT_CJK_OPTIONS)[number]["id"] | typeof OWN_FONT;
/** The code face: the theme's, or the reader's own. */
export type FontMono = "theme" | typeof OWN_FONT;

const optionIds = (options: readonly FontOption[]) => options.map((option) => option.id);

export function isFontLatin(value: unknown): value is FontLatin {
  return (
    value === OWN_FONT || (optionIds(FONT_LATIN_OPTIONS) as readonly unknown[]).includes(value)
  );
}

export function isFontCjk(value: unknown): value is FontCjk {
  return value === OWN_FONT || (optionIds(FONT_CJK_OPTIONS) as readonly unknown[]).includes(value);
}

// ---------------------------------------------------------------------------
// The themes' own faces
// ---------------------------------------------------------------------------

/** The display name of every bundled family → the family its `@font-face` declares. */
export const BUNDLED_FONT_FAMILIES = {
  "Mona Sans": "Mona Sans Variable",
  "IBM Plex Sans": "IBM Plex Sans Variable",
  MiSans: "MiSans",
  "Noto Sans SC": "Noto Sans SC Variable",
  "JetBrains Mono": "JetBrains Mono Variable",
  "Shantell Sans": "Shantell Sans Variable",
  "LXGW WenKai GB Screen": "LXGW WenKai GB Screen",
} as const;
export type BundledFontName = keyof typeof BUNDLED_FONT_FAMILIES;

/** A theme that names no bundled face names the platform's own; a consumer words this. */
export const SYSTEM_FONT = "System";
export type ThemeFontName = BundledFontName | typeof SYSTEM_FONT;

export interface ThemeFonts {
  /** The reading and chrome sans (`--ui-font-sans`, which `--ui-font-ui` follows). */
  readonly latin: ThemeFontName;
  /** `--ui-font-cjk`. */
  readonly cjk: ThemeFontName;
  /** `--ui-font-mono`. */
  readonly mono: ThemeFontName;
}

/** The display name of the family a stack names first: a bundled face's, or {@link SYSTEM_FONT}. */
function fontName(family: string): ThemeFontName {
  const bundled = Object.entries(BUNDLED_FONT_FAMILIES).find(([, declared]) => declared === family);
  return bundled === undefined ? SYSTEM_FONT : (bundled[0] as BundledFontName);
}

/**
 * Each theme's own faces, as display names, read from its manifest; `System` = a stack that names no
 * bundled family.
 */
export const THEME_FONTS: Readonly<Record<ThemeId, ThemeFonts>> = /* @__PURE__ */ (() =>
  Object.fromEntries(
    THEME_IDS.map((id) => {
      const { sans, cjk, mono } = builtinPack(id).fonts;
      return [id, { latin: fontName(sans), cjk: fontName(cjk), mono: fontName(mono) }];
    }),
  ) as Record<ThemeId, ThemeFonts>)();

// ---------------------------------------------------------------------------
// The sidebar's transparency
// ---------------------------------------------------------------------------

/**
 * How much of the macOS material shows through the sidebar, 0 (none) to 100 (most). It belongs to this
 * device's screen, so it does not follow the account. On the root it is {@link
 * SIDEBAR_CLARITY_PROPERTY}, -1 to 1 with 0 the theme's own tint; the default is stored and set as
 * nothing at all.
 */
export const SIDEBAR_CLARITY_KEY = "penguin.sidebarClarity";
export const SIDEBAR_CLARITY_PROPERTY = "--sidebar-clarity";
export const DEFAULT_SIDEBAR_CLARITY = 50;
const CLARITY = /^(\d|[1-9]\d|100)$/;

/** The stored value; anything but a whole number from 0 to 100 is the default. */
export function readSidebarClarity(storage: Pick<Storage, "getItem">): number {
  const stored = storage.getItem(SIDEBAR_CLARITY_KEY);
  return stored !== null && CLARITY.test(stored) ? Number(stored) : DEFAULT_SIDEBAR_CLARITY;
}

/** The root property's value for one of 0 to 100. */
export const sidebarClarityValue = (clarity: number): string => String(clarity / 50 - 1);

// ---------------------------------------------------------------------------
// The custom background
// ---------------------------------------------------------------------------

/**
 * The keys of the custom background: the image bytes and the display settings, apart so a slider never
 * rewrites the image.
 */
export const BACKGROUND_STORAGE_KEYS = {
  image: "penguin.background.image",
  settings: "penguin.background.settings",
} as const;

export const BACKGROUND_MODES = ["cover", "contain", "tile", "original"] as const;
export const BACKGROUND_POSITIONS = [
  "left top",
  "center top",
  "right top",
  "left center",
  "center center",
  "right center",
  "left bottom",
  "center bottom",
  "right bottom",
] as const;
export type BackgroundMode = (typeof BACKGROUND_MODES)[number];

/** The app's own pictures: files the web server serves (web, scripts/paint-backgrounds.mjs). */
export const BUILTIN_BACKGROUNDS = ["ice", "sail", "dunes", "forest"] as const;
export type BuiltinBackground = (typeof BUILTIN_BACKGROUNDS)[number];
/** Which picture shows: none, one of the app's, or the reader's own, which is kept meanwhile. */
export type BackgroundPicture = "own" | "none" | BuiltinBackground;
const BACKGROUND_PICTURES: readonly BackgroundPicture[] = ["own", "none", ...BUILTIN_BACKGROUNDS];

export function builtinBackgroundUrl(name: BuiltinBackground, size: "whole" | "small"): string {
  return `/backgrounds/${name}${size === "small" ? "-small" : ""}.webp`;
}
export type BackgroundPosition = (typeof BACKGROUND_POSITIONS)[number];

export interface BackgroundSettings {
  /** 0–100: how much of the page colour shows through the image. */
  transparency: number;
  mode: BackgroundMode;
  position: BackgroundPosition;
  picture: BackgroundPicture;
}

export const DEFAULT_BACKGROUND_SETTINGS: BackgroundSettings = {
  transparency: 80,
  mode: "cover",
  position: "center center",
  picture: "own",
};

/** The picture that shows, as a CSS image's address: the reader's own only while it is chosen. */
export function shownBackground(own: string | null, picture: BackgroundPicture): string | null {
  if (picture === "own") return own;
  return picture === "none" ? null : builtinBackgroundUrl(picture, "whole");
}

/** Only locally encoded raster data is allowed into a CSS image value. */
const BACKGROUND_IMAGE_PATTERN = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

export function isBackgroundImage(value: unknown): value is string {
  return typeof value === "string" && BACKGROUND_IMAGE_PATTERN.test(value);
}

/**
 * The stored background: the reader's own image when it is a valid one, and the settings with the
 * defaults for what the store lacks or garbles. Nothing in it keeps the app from opening.
 */
export function readBackground(storage: Pick<Storage, "getItem">): {
  image: string | null;
  settings: BackgroundSettings;
} {
  let image: string | null = null;
  let settings = DEFAULT_BACKGROUND_SETTINGS;
  try {
    const storedImage = storage.getItem(BACKGROUND_STORAGE_KEYS.image);
    if (isBackgroundImage(storedImage)) image = storedImage;
    const stored: unknown = JSON.parse(storage.getItem(BACKGROUND_STORAGE_KEYS.settings) ?? "null");
    if (stored && typeof stored === "object") {
      const value = stored as Partial<BackgroundSettings>;
      settings = {
        transparency:
          typeof value.transparency === "number" && Number.isFinite(value.transparency)
            ? Math.min(100, Math.max(0, value.transparency))
            : DEFAULT_BACKGROUND_SETTINGS.transparency,
        mode:
          BACKGROUND_MODES.find((mode) => mode === value.mode) ?? DEFAULT_BACKGROUND_SETTINGS.mode,
        position:
          BACKGROUND_POSITIONS.find((position) => position === value.position) ??
          DEFAULT_BACKGROUND_SETTINGS.position,
        picture:
          BACKGROUND_PICTURES.find((picture) => picture === value.picture) ??
          DEFAULT_BACKGROUND_SETTINGS.picture,
      };
    }
  } catch {
    // Blocked storage or an incomplete settings value must not prevent the app from opening.
  }
  return { image, settings };
}

/** How the image is laid over the window: its CSS background and its opacity. */
export interface BackgroundLayerStyle {
  backgroundImage: string;
  backgroundSize: string;
  backgroundRepeat: string;
  backgroundPosition: string;
  opacity: number;
}

export function backgroundLayerStyle(
  image: string | null,
  settings: BackgroundSettings,
): BackgroundLayerStyle {
  return {
    backgroundImage: image === null ? "none" : `url("${image}")`,
    backgroundSize:
      settings.mode === "tile" || settings.mode === "original" ? "auto" : settings.mode,
    backgroundRepeat: settings.mode === "tile" ? "repeat" : "no-repeat",
    backgroundPosition: settings.position,
    opacity: 1 - settings.transparency / 100,
  };
}

/**
 * What the pre-paint script writes on `<html>` for a stored image, read by the boot layer
 * (wallpaper.css) until a screen of the app has mounted.
 */
export const BOOT_WALLPAPER_PROPERTIES = {
  image: "--boot-wallpaper-image",
  size: "--boot-wallpaper-size",
  repeat: "--boot-wallpaper-repeat",
  position: "--boot-wallpaper-position",
  opacity: "--boot-wallpaper-opacity",
} as const;

/** Ends the boot layer: called once the first screen of the app has mounted. Idempotent. */
export function releaseBootWallpaper(root: HTMLElement): void {
  delete root.dataset.bootWallpaper;
  for (const property of Object.values(BOOT_WALLPAPER_PROPERTIES)) {
    root.style.removeProperty(property);
  }
}

// ---------------------------------------------------------------------------
// Applying the attributes
// ---------------------------------------------------------------------------

/**
 * `neutral` is the stored value for "no preset": the theme's own accent, no `data-accent`. Any other
 * known id is written to the root whichever theme is active: one the theme does not list paints
 * nothing, and takes effect again under a theme that lists it.
 */
export type AccentChoice = "neutral" | AccentPreset;

export interface ThemeAttributes {
  /** The resolved mode (a `system` preference already resolved against the media query). */
  dark: boolean;
  /** A built-in pack's id ({@link ThemeId}) or an imported pack's: either is written as it is. */
  themeId: string;
  /**
   * What the pack builds on, written beside the id as `data-theme-base`. Left out, a built-in pack's
   * manifest says, and any other pack builds on Frost.
   */
  themeBase?: ThemeBase;
  accent: AccentChoice;
  textSize: TextSize;
  /** `theme` is the theme's own face and writes no attribute, like `neutral` for the accent. */
  fontLatin: FontLatin;
  fontCjk: FontCjk;
  fontMono: FontMono;
}

/**
 * The value that means "the theme's own" (no preset, the theme's face) is the ABSENCE of the attribute.
 * The theme itself is always named, the base included.
 */
function setOrDrop(root: HTMLElement, key: string, value: string, own: string): void {
  if (value === own) delete root.dataset[key];
  else root.dataset[key] = value;
}

/** The base a pack's root carries: the given one, a built-in's own, or Frost for any other. */
function baseOf(themeId: string, themeBase: ThemeBase | undefined): ThemeBase {
  return themeBase ?? (isThemeId(themeId) ? builtinPack(themeId).base : "modern");
}

/** Writes the given attributes onto `root`; an absent field is left as it is. */
export function applyThemeAttributes(root: HTMLElement, attrs: Partial<ThemeAttributes>): void {
  if (attrs.dark !== undefined) root.classList.toggle("dark", attrs.dark);
  if (attrs.themeId !== undefined) {
    root.dataset.theme = attrs.themeId;
    setOrDrop(root, "themeBase", baseOf(attrs.themeId, attrs.themeBase), "foundation");
  }
  if (attrs.accent !== undefined) setOrDrop(root, "accent", attrs.accent, "neutral");
  if (attrs.fontLatin !== undefined) setOrDrop(root, "fontLatin", attrs.fontLatin, "theme");
  if (attrs.fontCjk !== undefined) setOrDrop(root, "fontCjk", attrs.fontCjk, "theme");
  if (attrs.fontMono !== undefined) setOrDrop(root, "fontMono", attrs.fontMono, "theme");
  if (attrs.textSize !== undefined) root.style.fontSize = TEXT_SIZE_PX[attrs.textSize];
}

// ---------------------------------------------------------------------------
// An imported pack the browser has cached
// ---------------------------------------------------------------------------

/** An imported pack's id, as the manifest allows it; built-in ids are reserved (never imported). */
const PACK_ID = /^[a-z][a-z0-9-]{1,31}$/;
/** The version a pack's stylesheet is served at: a hex digest of the installed pack. */
const PACK_VERSION = /^[0-9a-f]{8,64}$/;
/** An accent preset id an imported pack may list. */
const PRESET_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** What the first frame needs of a cached imported pack. */
export interface CachedThemePack {
  readonly id: string;
  /** `foundation` when the entry says so, otherwise Frost (`modern`), a manifest's default. */
  readonly base: ThemeBase;
  /** The version its stylesheet is served at ({@link themePackHref}). */
  readonly v: string;
  /** The accent preset ids it lists, in its order. */
  readonly presets: readonly string[];
}

/** Where the server serves an installed pack's stylesheet, at one version. */
export function themePackHref(id: string, v: string): string {
  return `/api/themes/${id}/files/index.css?v=${v}`;
}

/**
 * The cached imported pack a stored theme id names, or null: one whose theme API this build implements
 * and whose version is a digest. The stylesheet's address is built from the id and the version, never
 * read from the cache, so a cache entry cannot point the page anywhere else. The pre-paint script
 * mirrors this.
 */
export function readCachedThemePack(
  storage: Pick<Storage, "getItem">,
  id: string | null,
): CachedThemePack | null {
  if (id === null || isThemeId(id) || !PACK_ID.test(id)) return null;
  let list: unknown;
  try {
    list = JSON.parse(storage.getItem(THEME_STORAGE_KEYS.themePacks) ?? "null");
  } catch {
    return null;
  }
  if (!Array.isArray(list)) return null;
  for (const entry of list as unknown[]) {
    if (entry === null || typeof entry !== "object") continue;
    const pack = entry as Record<string, unknown>;
    if (pack.id !== id || typeof pack.api !== "number" || !(pack.api <= THEME_API)) continue;
    if (typeof pack.v !== "string" || !PACK_VERSION.test(pack.v)) continue;
    const accent = pack.accent as { presets?: unknown } | null | undefined;
    const listed = accent !== null && typeof accent === "object" ? accent.presets : undefined;
    return {
      id,
      base: pack.base === "foundation" ? "foundation" : "modern",
      v: pack.v,
      presets: (Array.isArray(listed) ? (listed as unknown[]) : [])
        .map((preset) =>
          preset !== null && typeof preset === "object" ? (preset as { id?: unknown }).id : null,
        )
        .filter((preset): preset is string => typeof preset === "string" && PRESET_ID.test(preset)),
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// The pre-paint script
// ---------------------------------------------------------------------------

/** The ids that write an attribute: every option but `theme`, which is the attribute's absence. */
const chosenFaces = (options: readonly FontOption[]) =>
  optionIds(options).filter((id) => id !== "theme");
/** The built-in packs a `data-theme-base="modern"` goes beside. */
const onFrost = () => THEME_IDS.filter((id) => builtinPack(id).base === "modern");
const j = JSON.stringify;
const K = THEME_STORAGE_KEYS;
const B = BACKGROUND_STORAGE_KEYS;
const P = BOOT_WALLPAPER_PROPERTIES;

/**
 * The pre-paint script: a classic IIFE that mirrors {@link applyThemeAttributes} and {@link
 * readTextSize}. It validates every stored value as the provider does, and it swallows everything:
 * storage can throw and the page must still render. The text-size migration writes storage last, so a
 * store that refuses writes still paints the migrated size.
 * A stored id the build does not ship is looked up among the cached imported packs; its stylesheet is
 * written with `document.write`, which blocks the first paint as an appended link would not.
 */
export const BOOT_SCRIPT = /* @__PURE__ */ prePaint(servedTheme());

/**
 * {@link BOOT_SCRIPT} without the cached-pack branch, for a page no theme server stands behind: the
 * gallery's static frames.
 */
export const STATIC_BOOT_SCRIPT = /* @__PURE__ */ prePaint(staticTheme());

/** The theme and accent part for a page behind a server: built-in ids, then a cached imported pack. */
function servedTheme(): string {
  return (
    `var t=s.getItem(${j(K.themeId)}),k=null,i,x;` +
    `if(${j(THEME_IDS)}.indexOf(t)<0){if(t!==null&&${PACK_ID.toString()}.test(t)){try{var q=JSON.parse(s.getItem(${j(K.themePacks)}));` +
    `if(Array.isArray(q))for(i=0;i<q.length&&!k;i++){x=q[i];if(x&&typeof x==="object"&&x.id===t&&typeof x.api==="number"&&x.api<=${THEME_API}&&typeof x.v==="string"&&${PACK_VERSION.toString()}.test(x.v))k=x}}catch(e){}}` +
    `if(!k)t=${j(INITIAL_THEME_ID)}}` +
    `d.dataset.theme=t;if(k?k.base!=="foundation":${j(onFrost())}.indexOf(t)>=0)d.dataset.themeBase="modern";` +
    `if(k){try{document.write('<link rel="stylesheet" data-theme-pack="'+t+'" href="/api/themes/'+t+'/files/index.css?v='+k.v+'">')}catch(e){}}` +
    `var a=s.getItem(${j(K.accent)}),n=${j(ACCENT_PRESET_IDS)}.indexOf(a)>=0;` +
    `if(!n&&k&&k.accent&&typeof k.accent==="object"&&Array.isArray(k.accent.presets)&&a!==null&&${PRESET_ID.toString()}.test(a))` +
    `for(i=0;i<k.accent.presets.length;i++){x=k.accent.presets[i];if(x&&typeof x==="object"&&x.id===a)n=true}` +
    "if(n)d.dataset.accent=a;"
  );
}

/** The theme and accent part for a page with no theme server: built-in ids and presets only. */
function staticTheme(): string {
  return (
    `var t=s.getItem(${j(K.themeId)});if(${j(THEME_IDS)}.indexOf(t)<0)t=${j(INITIAL_THEME_ID)};` +
    `d.dataset.theme=t;if(${j(onFrost())}.indexOf(t)>=0)d.dataset.themeBase="modern";` +
    `var a=s.getItem(${j(K.accent)});if(${j(ACCENT_PRESET_IDS)}.indexOf(a)>=0)d.dataset.accent=a;`
  );
}

/** The reader's own fonts, as `readOwnFonts` checks them and `ownFontFace` declares them. */
function ownFonts(): string {
  const kinds = OWN_FONT_KINDS.map((kind) => {
    const attribute = `font${kind[0]!.toUpperCase()}${kind.slice(1)}` as "fontLatin";
    return [kind, K[attribute], attribute, OWN_FONT_FACES[kind].family, OWN_FONT_FACES[kind].range];
  });
  return (
    `var O=null,N=${FONT_NAME_PATTERN.toString()},I=${FONT_FILE_PATTERN.toString()},h="",L=${j(kinds)};` +
    `try{O=JSON.parse(s.getItem(${j(K.ownFonts)}))}catch(e){}` +
    `function T(p,v){return typeof v==="string"&&p.test(v)}` +
    `function U(v){return 'url("/api/me/fonts/'+v+'")'}` +
    `function A(q,f,w,v){return '@font-face{font-family:"'+q[3]+'";font-weight:'+w+';font-display:swap;size-adjust:'+f.scale+'%;unicode-range:'+q[4]+';src:'+v+'}'}` +
    `if(!O||typeof O!=="object")O={};L.forEach(function(q){var c=s.getItem(q[1]),t=(!c||c==="theme")&&V[q[0]],f=t||O[q[0]];if(!f||typeof f!=="object")return;` +
    `var x=f.file!==undefined,B=f.bold!==undefined;` +
    `if(!T(N,f.name)||typeof f.scale!=="number"||!(f.scale>=88&&f.scale<=114)||x&&!T(I,f.file)||B&&!T(x?I:N,f.bold))return;` +
    `if(t||c==="own")d.dataset[q[2]]="own";` +
    `h+=A(q,f,f.variable===true?"1 1000":"400",x?U(f.file):'local("'+f.name+'"),local("'+f.name+' Regular")');` +
    `if(B)h+=A(q,f,"600 1000",x?U(f.bold):'local("'+f.bold+'")')});` +
    `if(h){var E=document.createElement("style");E.setAttribute(${j(OWN_FONTS_ATTR)},"");E.textContent=h;document.head.appendChild(E)}`
  );
}

/** The whole script around one theme part: the mode first, then the theme, the faces, the size, the background. */
function prePaint(theme: string): string {
  return (
    "(function(){try{" +
    `var d=document.documentElement,s=localStorage,m=s.getItem(${j(K.mode)});` +
    'if(m==="dark"||(m!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches))d.classList.add("dark");' +
    theme +
    // The values of a theme of one's own in the mode just settled (applyThemePaint); an accent
    // chosen for every theme goes before its accent.
    `var V={};if(s.getItem(${j(K.ownTheme)}))try{var Y=JSON.parse(s.getItem(${j(K.ownThemePaint)})),X=Y[d.classList.contains("dark")?"dark":"light"];V=Y.fonts||V;` +
    `for(var n in X)if(${PAINT_NAME.toString()}.test(n)&&${PAINT_VALUE.toString()}.test(X[n])&&!(d.dataset.accent&&n.indexOf("--ui-accent")===0))d.style.setProperty(n,X[n])}catch(e){}` +
    `var l=s.getItem(${j(K.fontLatin)});if(${j(chosenFaces(FONT_LATIN_OPTIONS))}.indexOf(l)>=0)d.dataset.fontLatin=l;` +
    `var c=s.getItem(${j(K.fontCjk)});if(${j(chosenFaces(FONT_CJK_OPTIONS))}.indexOf(c)>=0)d.dataset.fontCjk=c;` +
    ownFonts() +
    `var z=s.getItem(${j(K.textSize)}),g=null,o=-1;` +
    `if(${j(TEXT_SIZES)}.indexOf(z)<0){g=s.getItem(${j(K.fontScale)});o=${j(LEGACY_FONT_SCALES)}.indexOf(g);z=o<0?${j(DEFAULT_TEXT_SIZE)}:${j(LEGACY_FONT_SCALE_SIZES)}[o]}` +
    `d.style.fontSize=${j(TEXT_SIZE_PX)}[z];` +
    `if(g!==null){try{if(o>=0)s.setItem(${j(K.textSize)},z);s.removeItem(${j(K.fontScale)})}catch(e){}}` +
    // The sidebar's transparency, as `readSidebarClarity` reads it.
    `var C=s.getItem(${j(SIDEBAR_CLARITY_KEY)});if(C!==null&&${CLARITY.toString()}.test(C))d.style.setProperty(${j(SIDEBAR_CLARITY_PROPERTY)},String(C/50-1));` +
    // The stored background, as `readBackground` and `backgroundLayerStyle` read it, on the boot
    // layer's properties. Settings that do not parse fall back as a whole, as the reader's do.
    `var b=null;try{b=JSON.parse(s.getItem(${j(B.settings)}))}catch(e){}if(!b||typeof b!=="object")b={};` +
    `var w=null,k=b.picture;` +
    `if(${j(BUILTIN_BACKGROUNDS)}.indexOf(k)>=0)w="/backgrounds/"+k+".webp";` +
    `else if(k!=="none"){w=s.getItem(${j(B.image)});if(typeof w!=="string"||!${BACKGROUND_IMAGE_PATTERN.toString()}.test(w))w=null}` +
    `if(w!==null){` +
    `var r=b.transparency;r=typeof r==="number"&&isFinite(r)?Math.min(100,Math.max(0,r)):${j(DEFAULT_BACKGROUND_SETTINGS.transparency)};` +
    `var u=${j(BACKGROUND_MODES)}.indexOf(b.mode)<0?${j(DEFAULT_BACKGROUND_SETTINGS.mode)}:b.mode;` +
    `var p=${j(BACKGROUND_POSITIONS)}.indexOf(b.position)<0?${j(DEFAULT_BACKGROUND_SETTINGS.position)}:b.position;` +
    `var y=d.style;y.setProperty(${j(P.image)},'url("'+w+'")');` +
    `y.setProperty(${j(P.size)},u==="tile"||u==="original"?"auto":u);` +
    `y.setProperty(${j(P.repeat)},u==="tile"?"repeat":"no-repeat");` +
    `y.setProperty(${j(P.position)},p);y.setProperty(${j(P.opacity)},String(1-r/100));` +
    'd.dataset.bootWallpaper=""}' +
    "}catch(e){}})()"
  );
}
