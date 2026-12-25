/**
 * Appearance context: light/dark mode (light / dark / system), theme, text size, font pairing
 * and accent.
 * - Mode: html.dark class + Tailwind dark: variant; system mode tracks prefers-color-scheme
 *   live.
 * - Theme: html[data-theme] names the theme pack that renders the app, always written, with
 *   data-theme-base beside it for a pack built on Frost. A built-in pack is in the bundled
 *   stylesheet; a pack an admin imported on this server is a stylesheet of its own, which
 *   lib/theme-pack-links.ts installs before the attributes name it, so a switch never paints half
 *   a theme. A browser that stores no choice, or one this build cannot show, starts in Frost
 *   (`INITIAL_THEME_ID`). Offered in Settings → Appearance, with the imported packs after the
 *   built-in ones (lib/account-sync/theme-packs.ts keeps the list).
 * - Text size: five steps that set the root font-size, so every rem-based type and density
 *   token scales with it.
 * - Font pairing: html[data-font-latin] / [data-font-cjk] override the reading and interface
 *   sans (Latin) and the CJK face; absent = the theme's own. The theme's mono face gives way only
 *   to a font of the reader's own (html[data-font-mono]), whose files lib/own-fonts.ts declares.
 * - Accent: html[data-accent] overrides the theme's accent tokens; "neutral" (no attribute) is
 *   the theme's own accent. Each theme lists its own presets, and a stored preset the active
 *   theme does not list paints nothing until a theme that lists it is active again.
 * - Tool short names: whether a tool-call card names the built-in tools by a short alias
 *   instead of the name the model calls them by. Display-only, default on.
 * - Terminal theme: its own light/dark/follow-the-app setting, following the app unless
 *   explicitly pinned — see TerminalThemeMode. It drives no class or variable here; the
 *   terminal reads `terminalDark` and paints itself, because Tailwind's dark: variant is
 *   anchored on html.dark and cannot express a light subtree inside a dark app.
 * - Theme colour: the meta tag follows the canvas the mode and theme paint (lib/theme-color.ts).
 * All preferences follow the account: each is cached in localStorage for the first frame and
 * written through lib/account-sync, which carries an edit to the account and, when the account's
 * copy arrives, has this provider read the cache again. Reading them back, with validation and
 * the legacy text-size migration, lives in theme-prefs.ts.
 * The pre-paint script in index.html (the package's BOOT_SCRIPT) applies mode, theme, accent,
 * text size and font pairing before the first frame; the effects here keep them in sync
 * afterwards, through the same applyThemeAttributes the package defines.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { ReactNode } from "react";
import type { ThemePackDto } from "@prismshadow/penguin-server/api";
import { DEFAULT_ACTIVITY_DISPLAY_MODE, type ActivityDisplayMode } from "@prismshadow/penguin-ui";
import { INITIAL_THEME_ID, type ThemeId } from "@prismshadow/penguin-kit/themes";
import {
  applyThemeAttributes,
  applyThemePaint,
  OWN_FONT_KINDS,
  readOwnFonts,
  THEME_STORAGE_KEYS,
} from "@prismshadow/penguin-kit/boot";
import type { AccentChoice, FontMono, OwnFonts, ThemePaint } from "@prismshadow/penguin-kit/boot";
import {
  ACTIVITY_DISPLAY_MODE_KEY,
  activityDisplayModeValue,
  CURRENCY_KEY,
  TERMINAL_THEME_KEY,
  TOOL_ALIASES_KEY,
  effectiveAccent,
  readAccent,
  readThemeId,
  readThemePrefs,
} from "./theme-prefs";
import { DEFAULT_SIDEBAR_CLARITY, setSidebarClarity } from "./sidebar-clarity";
import { shownTheme, type ThemeEntry } from "./theme-entries";
import { useResolvedLocale } from "./locale";
import { subscribeAccountApplied, writeCached } from "../lib/account-sync/cache";
import { useThemePackList } from "../lib/account-sync/theme-packs";
import { syncOwnFonts } from "../lib/own-fonts";
import { syncThemeColorAfterPaint } from "../lib/theme-color";
import { crossFadeTheme } from "../lib/theme-cross-fade";
import { createThemeSwitcher, type ThemeTarget } from "../lib/theme-pack-links";
import { windowBridge } from "../lib/window-bridge";
import type { FontCjk, FontLatin, TextSize } from "./theme-prefs";
import { onCommand } from "../lib/shortcuts/dispatcher";
import { readOwnThemes, type BaseLook, type ModeName, type OwnTheme } from "../lib/own-theme";
import { readablePaint, readBaseLook } from "../lib/own-theme-paint";

export type { FontCjk, FontLatin, FontMono, TextSize, ThemeEntry, ThemeId, ThemeTarget };
export type ThemeMode = "light" | "dark" | "system";
export type Accent = AccentChoice;
/**
 * The terminal's appearance. By default it follows the app ("app"): switching the app
 * between light and dark carries the terminal along. Pinning "light" or "dark" decouples
 * the two — for people whose prompts, colour schemes and TUIs are tuned for one screen
 * regardless of the app around it. An absent stored value reads as "app", so only an
 * explicit pin ever overrides the coupling.
 */
export type TerminalThemeMode = "light" | "dark" | "app";
/** Display currency (prices are always stored as USD/million Tokens; conversion happens only for display and input). */
export type Currency = "USD" | "CNY";
export type CurrencyPref = Currency | "language";
export { USD_TO_CNY } from "./theme-prefs";

const MODE_KEY = THEME_STORAGE_KEYS.mode;
const THEME_ID_KEY = THEME_STORAGE_KEYS.themeId;
const TEXT_SIZE_KEY = THEME_STORAGE_KEYS.textSize;
const FONT_LATIN_KEY = THEME_STORAGE_KEYS.fontLatin;
const FONT_CJK_KEY = THEME_STORAGE_KEYS.fontCjk;
const FONT_MONO_KEY = THEME_STORAGE_KEYS.fontMono;
const OWN_FONTS_KEY = THEME_STORAGE_KEYS.ownFonts;
const OWN_THEMES_KEY = THEME_STORAGE_KEYS.ownThemes;
const OWN_THEME_KEY = THEME_STORAGE_KEYS.ownTheme;
const OWN_THEME_PAINT_KEY = THEME_STORAGE_KEYS.ownThemePaint;
const ACCENT_KEY = THEME_STORAGE_KEYS.accent;

interface ThemeContextValue {
  mode: ThemeMode;
  /** Resolved effective theme (system mode already resolved against the system preference). */
  dark: boolean;
  setMode: (mode: ThemeMode) => void;
  /**
   * The chosen theme as it reads: a built-in pack's id, or an imported pack's that this browser
   * has the list entry of (theme-prefs.ts). What the picker marks.
   */
  themeId: string;
  setThemeId: (themeId: string) => void;
  /** The chosen theme's entry: its names, swatches and accent presets. */
  theme: ThemeEntry;
  /**
   * What <html> shows now. It trails `themeId` while an imported pack's stylesheet loads, and
   * stays on the theme shown before when that stylesheet fails. A new value each time the root
   * changes, so a copy of the appearance (a Workbench's frame) knows to copy again.
   */
  appliedTheme: ThemeTarget;
  /** The chosen pack, when its stylesheet failed to load; null otherwise. */
  themePackFailed: string | null;
  /** Asks for the chosen pack's stylesheet again. */
  retryThemePack: () => void;
  textSize: TextSize;
  setTextSize: (size: TextSize) => void;
  /** The Latin sans the theme's own is replaced with ("theme" = keep the theme's). */
  fontLatin: FontLatin;
  setFontLatin: (font: FontLatin) => void;
  /** The CJK face the theme's own is replaced with ("theme" = keep the theme's). */
  fontCjk: FontCjk;
  setFontCjk: (font: FontCjk) => void;
  /** The code face: the theme's, or the reader's own. */
  fontMono: FontMono;
  setFontMono: (font: FontMono) => void;
  /** The reader's own fonts, by the text they are for; each shows while its kind's choice is "own". */
  ownFonts: OwnFonts;
  setOwnFonts: (fonts: OwnFonts) => void;
  /** What the page writes in: the reader's own fonts, and where none is chosen their theme's. */
  shownFonts: OwnFonts;
  /** The reader's own themes, and the one that shows (`themeId` is its base then). */
  ownThemes: readonly OwnTheme[];
  setOwnThemes: (themes: readonly OwnTheme[]) => void;
  ownTheme: OwnTheme | null;
  setOwnTheme: (id: string | null) => void;
  /**
   * Shows one being edited, in the mode it is edited in, in place of the chosen one; `null` ends
   * it. Its values go straight to the page, so a colour can follow the hand.
   */
  editTheme: (draft: OwnTheme | null, mode?: ModeName, look?: BaseLook | null) => void;
  /** The values the reader's theme sets, for a page that is drawn from the root's. */
  themePaint: ThemePaint | null;
  /** The stored choice, which may name a preset the active theme does not list (see effectiveAccent). */
  accent: Accent;
  setAccent: (accent: Accent) => void;
  /** Display currency for prices (shared by Cost Center and Model Library; always stored as USD). */
  currency: Currency;
  currencyPref: CurrencyPref;
  setCurrency: (currency: CurrencyPref) => void;
  terminalMode: TerminalThemeMode;
  setTerminalMode: (mode: TerminalThemeMode) => void;
  /** How work groups show thinking and tool steps: Standard, Expanded or Compact. */
  activityDisplayMode: ActivityDisplayMode;
  setActivityDisplayMode: (mode: ActivityDisplayMode) => void;
  /** Whether tool-call cards name the built-in tools by their short alias. */
  toolAliases: boolean;
  setToolAliases: (on: boolean) => void;
  /** Resolved terminal appearance ("app" already resolved against the app's own). */
  terminalDark: boolean;
}

function initialOwnThemes(): readonly OwnTheme[] {
  try {
    return readOwnThemes(JSON.parse(localStorage.getItem(OWN_THEMES_KEY) ?? "null"));
  } catch {
    return [];
  }
}

function initialPaint(): ThemePaint | null {
  try {
    const paint = JSON.parse(localStorage.getItem(OWN_THEME_PAINT_KEY) ?? "null") as ThemePaint;
    return localStorage.getItem(OWN_THEME_KEY) === null ? null : paint;
  } catch {
    return null;
  }
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function initialMode(): ThemeMode {
  const stored = localStorage.getItem(MODE_KEY);
  if (stored === "light" || stored === "dark" || stored === "system") return stored;
  return "system";
}

function initialTerminalMode(): TerminalThemeMode {
  const stored = localStorage.getItem(TERMINAL_THEME_KEY);
  if (stored === "light" || stored === "dark" || stored === "app") return stored;
  return "app";
}

/** Default on, so anything but the explicit off value reads as on (an absent value included). */
function initialToolAliases(): boolean {
  return localStorage.getItem(TOOL_ALIASES_KEY) !== "0";
}

function initialActivityDisplayMode(): ActivityDisplayMode {
  return (
    activityDisplayModeValue(localStorage.getItem(ACTIVITY_DISPLAY_MODE_KEY)) ??
    DEFAULT_ACTIVITY_DISPLAY_MODE
  );
}

function initialCurrencyPref(): CurrencyPref {
  const stored = localStorage.getItem(CURRENCY_KEY);
  return stored === "USD" || stored === "CNY" ? stored : "language";
}

function systemDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

/** Nothing imported: the list before this browser has read it. One identity, so effects keep still. */
const NO_PACKS: readonly ThemePackDto[] = [];

const targetOf = (theme: ThemeEntry): ThemeTarget => ({
  id: theme.id,
  base: theme.base,
  href: theme.href,
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>(initialMode);
  const [sysDark, setSysDark] = useState(systemDark);
  // One read for the lot, which also migrates the legacy text-size key.
  const [initial] = useState(() => readThemePrefs(localStorage));
  const [themeId, setThemeIdState] = useState<string>(initial.themeId);
  const [textSize, setTextSizeState] = useState<TextSize>(initial.textSize);
  const [fontLatin, setFontLatinState] = useState<FontLatin>(initial.fontLatin);
  const [fontCjk, setFontCjkState] = useState<FontCjk>(initial.fontCjk);
  const [fontMono, setFontMonoState] = useState<FontMono>(initial.fontMono);
  const [ownFonts, setOwnFontsState] = useState(() => readOwnFonts(localStorage));
  const [accent, setAccentState] = useState<Accent>(initial.accent);
  const [ownThemes, setOwnThemesState] = useState(initialOwnThemes);
  const [ownThemeId, setOwnThemeIdState] = useState(() => localStorage.getItem(OWN_THEME_KEY));
  /** The mode a theme is being edited in, and the fonts it has by now. */
  const [editing, setEditing] = useState<{ mode: ModeName; fonts?: OwnFonts } | null>(null);
  const [themePaint, setThemePaint] = useState(initialPaint);
  const locale = useResolvedLocale();
  const [currencyPref, setCurrencyPref] = useState(initialCurrencyPref);
  const currency = currencyPref === "language" ? (locale === "zh" ? "CNY" : "USD") : currencyPref;
  const [terminalMode, setTerminalModeState] = useState<TerminalThemeMode>(initialTerminalMode);
  const [activityDisplayMode, setActivityDisplayModeState] = useState(initialActivityDisplayMode);
  const [toolAliases, setToolAliasesState] = useState<boolean>(initialToolAliases);

  // The account's preferences replaced the cached ones at sign-in:
  // read every one again. The attribute effects below then repaint from the new state.
  useEffect(
    () =>
      subscribeAccountApplied(() => {
        const next = readThemePrefs(localStorage);
        setModeState(initialMode());
        setThemeIdState(next.themeId);
        setTextSizeState(next.textSize);
        setFontLatinState(next.fontLatin);
        setFontCjkState(next.fontCjk);
        setFontMonoState(next.fontMono);
        setOwnFontsState(readOwnFonts(localStorage));
        setOwnThemesState(initialOwnThemes());
        setOwnThemeIdState(localStorage.getItem(OWN_THEME_KEY));
        setAccentState(next.accent);
        setCurrencyPref(initialCurrencyPref());
        setTerminalModeState(initialTerminalMode());
        setToolAliasesState(initialToolAliases());
        setActivityDisplayModeState(initialActivityDisplayMode());
      }),
    [],
  );

  // The server's imported packs, as this browser last read them. A list that changed may name
  // the stored pack (it arrived) or no longer name it (it was removed, which shows Frost): the
  // stored theme and accent are read again. Neither is ever rewritten for it.
  const packs = useThemePackList().value ?? NO_PACKS;
  useEffect(() => {
    setThemeIdState(readThemeId(localStorage));
    setAccentState(readAccent(localStorage));
  }, [packs]);
  const theme = useMemo(() => shownTheme(themeId, packs), [themeId, packs]);

  const darkNow = useRef(false);
  const [appliedTheme, setAppliedTheme] = useState<ThemeTarget>(() => targetOf(theme));
  const [themePackFailed, setThemePackFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [switcher] = useState(() =>
    createThemeSwitcher(document, {
      applied: (target) => {
        if (settle.current(target)) paintNow.current(darkNow.current);
        setAppliedTheme(target);
        setThemePackFailed(null);
      },
      failed: (id) => setThemePackFailed(id),
    }),
  );

  const dark =
    editing !== null ? editing.mode === "dark" : mode === "system" ? sysDark : mode === "dark";
  // For what is painted before the effect below has run.
  if (document.documentElement.classList.contains("dark") === dark) darkNow.current = dark;
  const terminalDark = terminalMode === "app" ? dark : terminalMode === "dark";

  const ownTheme = useMemo(
    () => ownThemes.find((known) => known.id === ownThemeId) ?? null,
    [ownThemes, ownThemeId],
  );
  // The values of the reader's own theme, as they are on the root; an accent chosen for every
  // theme goes before the theme's own, where the theme under it lists that accent.
  const accentOver = effectiveAccent(theme, accent) !== "neutral";
  const values = useRef<ThemePaint | null>(themePaint);
  const paintNow = useRef((_dark: boolean) => {});
  paintNow.current = (inDark) => {
    const all = Object.entries(values.current?.[inDark ? "dark" : "light"] ?? {});
    const kept = all.filter(([name]) => !accentOver || !name.startsWith("--ui-accent"));
    applyThemePaint(document.documentElement, Object.fromEntries(kept));
  };
  /** Works them out for the theme now on the root; true when they are others than before. */
  const settle = useRef((_shown: ThemeTarget): boolean => false);
  settle.current = (shown) => {
    const wears = ownTheme?.base === shown.id ? ownTheme : null;
    const look = wears === null ? null : readBaseLook(document, shown.id);
    const next = wears === null || look === null ? null : readablePaint(wears, look);
    try {
      if (next === null) localStorage.removeItem(OWN_THEME_PAINT_KEY);
      else localStorage.setItem(OWN_THEME_PAINT_KEY, JSON.stringify(next));
    } catch {
      // No room for it: the first frame of a reload shows the base, and no older values.
      localStorage.removeItem(OWN_THEME_PAINT_KEY);
    }
    if (JSON.stringify(next) === JSON.stringify(values.current)) return false;
    values.current = next;
    setThemePaint(next);
    return true;
  };
  // Another theme settles them as it lands (the switcher's `applied`), in its own cross-fade.
  const landing = theme.id !== appliedTheme.id && themePackFailed !== theme.id;
  const isEditing = editing !== null;
  useEffect(() => {
    if (isEditing || landing || !settle.current(appliedTheme)) return;
    crossFadeTheme(document, () => {
      paintNow.current(darkNow.current);
      syncThemeColorAfterPaint(document);
    });
  }, [ownTheme, appliedTheme, landing, isEditing]);
  const editTheme = useCallback(
    (draft: OwnTheme | null, mode: ModeName = "light", look: BaseLook | null = null) => {
      if (draft === null) return setEditing(null);
      values.current = look === null ? null : readablePaint(draft, look);
      paintNow.current(darkNow.current);
      setEditing((now) =>
        now !== null && now.mode === mode && now.fonts === draft.fonts
          ? now
          : { mode, ...(draft.fonts ? { fonts: draft.fonts } : {}) },
      );
    },
    [],
  );
  useEffect(() => paintNow.current(darkNow.current), [accentOver]);
  const themeFonts = editing === null ? ownTheme?.fonts : editing.fonts;
  const shownFonts = useMemo(() => {
    const chosen = { latin: fontLatin, cjk: fontCjk, mono: fontMono };
    const shown: OwnFonts = {};
    for (const kind of OWN_FONT_KINDS) {
      const font =
        chosen[kind] === "own"
          ? ownFonts[kind]
          : chosen[kind] === "theme"
            ? themeFonts?.[kind]
            : undefined;
      if (font !== undefined) shown[kind] = font;
    }
    return shown;
  }, [fontLatin, fontCjk, fontMono, ownFonts, themeFonts]);

  // One cross-fade of the whole window (lib/theme-cross-fade.ts). It begins a frame later, and
  // takes the mode as it is by then. The theme colour is asked for inside it for the same reason.
  useEffect(() => {
    darkNow.current = dark;
    if (document.documentElement.classList.contains("dark") === dark) return;
    crossFadeTheme(document, () => {
      applyThemeAttributes(document.documentElement, { dark: darkNow.current });
      paintNow.current(darkNow.current);
      syncThemeColorAfterPaint(document);
    });
  }, [dark]);

  // Every theme is named on the root; an imported pack only once its stylesheet is in.
  const { id: shownId, base: shownBase, href: shownHref } = theme;
  useEffect(() => {
    switcher.show({ id: shownId, base: shownBase, href: shownHref });
  }, [switcher, shownId, shownBase, shownHref, attempt]);

  useEffect(() => {
    applyThemeAttributes(document.documentElement, { textSize });
  }, [textSize]);

  useEffect(() => {
    // "theme" removes the attribute: the theme's own face applies.
    syncOwnFonts(document, { ...ownFonts, ...shownFonts });
    applyThemeAttributes(document.documentElement, {
      fontLatin: shownFonts.latin ? "own" : fontLatin,
      fontCjk: shownFonts.cjk ? "own" : fontCjk,
      fontMono: shownFonts.mono ? "own" : fontMono,
    });
  }, [fontLatin, fontCjk, fontMono, ownFonts, shownFonts]);

  useEffect(() => {
    // neutral leaves the theme's own accent (follows light/dark) and sets no data-accent.
    applyThemeAttributes(document.documentElement, { accent });
  }, [accent]);

  useEffect(() => {
    syncThemeColorAfterPaint(document);
  }, [appliedTheme]);

  // The desktop window takes the mode as its own appearance, so macOS draws the sidebar's
  // material in it rather than in the system's (lib/window-bridge.ts). A pinned mode pins the
  // page's prefers-color-scheme too; on the way back to "system" the query below hears the
  // change once the shell has let go, and until then still reads the mode just left.
  useEffect(() => {
    windowBridge()?.setAppearance?.(mode);
  }, [mode]);

  // Another window of the app changed the mode (New Window). The mode is the app's, not one
  // window's: the desktop shell has a single appearance, and hears it from whichever window is open.
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === MODE_KEY) setModeState(initialMode());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // system mode: track system preference changes.
  useEffect(() => {
    if (mode !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = (e: MediaQueryListEvent) => setSysDark(e.matches);
    setSysDark(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [mode]);

  const setMode = useCallback((next: ThemeMode) => {
    writeCached(MODE_KEY, next);
    setModeState(next);
  }, []);

  const setThemeId = useCallback((next: string) => {
    writeCached(THEME_ID_KEY, next);
    setThemeIdState(next);
  }, []);

  const retryThemePack = useCallback(() => setAttempt((n) => n + 1), []);

  const setTextSize = useCallback((next: TextSize) => {
    writeCached(TEXT_SIZE_KEY, next);
    setTextSizeState(next);
  }, []);

  const setFontLatin = useCallback((next: FontLatin) => {
    writeCached(FONT_LATIN_KEY, next);
    setFontLatinState(next);
  }, []);

  const setFontCjk = useCallback((next: FontCjk) => {
    writeCached(FONT_CJK_KEY, next);
    setFontCjkState(next);
  }, []);

  const setFontMono = useCallback((next: FontMono) => {
    writeCached(FONT_MONO_KEY, next);
    setFontMonoState(next);
  }, []);

  const setOwnFonts = useCallback((next: OwnFonts) => {
    writeCached(OWN_FONTS_KEY, JSON.stringify(next));
    setOwnFontsState(next);
  }, []);

  const setOwnThemes = useCallback((next: readonly OwnTheme[]) => {
    writeCached(OWN_THEMES_KEY, JSON.stringify(next));
    setOwnThemesState(next);
  }, []);

  const setOwnTheme = useCallback((next: string | null) => {
    writeCached(OWN_THEME_KEY, next);
    setOwnThemeIdState(next);
  }, []);

  const setAccent = useCallback((next: Accent) => {
    writeCached(ACCENT_KEY, next);
    setAccentState(next);
  }, []);

  // The way back when a look of one's own can't be read: nothing of it is deleted.
  useEffect(
    () =>
      onCommand("appearance.reset", () => {
        setOwnTheme(null);
        setThemeId(INITIAL_THEME_ID);
        setAccent("neutral");
        setFontLatin("theme");
        setFontCjk("theme");
        setFontMono("theme");
        setSidebarClarity(DEFAULT_SIDEBAR_CLARITY);
        setEditing(null);
      }),
    // Every one of them keeps its identity.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  const setCurrency = useCallback((next: CurrencyPref) => {
    // Clear the override so each device can follow its own resolved interface language.
    writeCached(CURRENCY_KEY, next === "language" ? null : next);
    setCurrencyPref(next);
  }, []);

  const setTerminalMode = useCallback((next: TerminalThemeMode) => {
    writeCached(TERMINAL_THEME_KEY, next);
    setTerminalModeState(next);
  }, []);

  const setActivityDisplayMode = useCallback((next: ActivityDisplayMode) => {
    writeCached(ACTIVITY_DISPLAY_MODE_KEY, next);
    setActivityDisplayModeState(next);
  }, []);

  const setToolAliases = useCallback((next: boolean) => {
    writeCached(TOOL_ALIASES_KEY, next ? "1" : "0");
    setToolAliasesState(next);
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        mode,
        dark,
        setMode,
        themeId,
        setThemeId,
        theme,
        appliedTheme,
        themePackFailed: themePackFailed === theme.id ? themePackFailed : null,
        retryThemePack,
        textSize,
        setTextSize,
        fontLatin,
        setFontLatin,
        fontCjk,
        setFontCjk,
        fontMono,
        setFontMono,
        ownFonts,
        setOwnFonts,
        shownFonts,
        ownThemes,
        setOwnThemes,
        ownTheme,
        setOwnTheme,
        editTheme,
        themePaint,
        accent,
        setAccent,
        currency,
        currencyPref,
        setCurrency,
        terminalMode,
        setTerminalMode,
        terminalDark,
        activityDisplayMode,
        setActivityDisplayMode,
        toolAliases,
        setToolAliases,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

/** Embedded read-only transcript views can render without an appearance provider. */
export function useActivityAppearance() {
  return useContext(ThemeContext);
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used within a ThemeProvider");
  return ctx;
}

/**
 * The accent swatches a theme offers: "neutral" first (the theme's own accent, the absence of a
 * choice), then the theme's own presets in its own order, painted in their light values — save
 * one: in dark, a preset that is the pack's own light ink (Doodle's `ink`) is painted in the
 * pack's dark ink, because a near-black dot on a dark row cannot be seen.
 */
export function accentSwatches(
  theme: ThemeEntry,
  dark = false,
): ReadonlyArray<{ value: Accent; color: string }> {
  // "Theme's own" paints the accent that choice resolves to — black (white in dark) in most
  // built-in themes, the ballpoint blue in Doodle — rather than a stand-in grey.
  const own = theme.accent.own;
  const ink = theme.swatches.light.ink.toLowerCase();
  const paint = (swatch: string) =>
    dark && swatch.toLowerCase() === ink ? theme.swatches.dark.ink : swatch;
  return [
    { value: "neutral", color: dark ? own.dark : own.light },
    ...theme.accent.presets.map((preset) => ({ value: preset.id, color: paint(preset.swatch) })),
  ];
}
