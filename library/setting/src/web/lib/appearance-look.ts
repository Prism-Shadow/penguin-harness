/**
 * Everything the Appearance page changes, as one value with one way to change it: what the reader
 * sees now, a setter per thing, and the step back to how the page was when they opened it
 * (look-undo.ts). The theme, the background and the sidebar's transparency keep their own state (web,
 * state/theme.tsx, state/background.tsx and state/sidebar-clarity.ts); this adds only the memory.
 */
import { useMemo, useRef, useState } from "react";
import {
  setSidebarClarity,
  themesWithoutFonts,
  useBackground,
  useSidebarClarity,
  useTheme,
} from "@prismshadow/penguin-web/internal";
import type { OwnFonts } from "@prismshadow/penguin-kit/boot";
import { remember, toRestore, type Before } from "./look-undo";

type Theme = ReturnType<typeof useTheme>;
type Background = ReturnType<typeof useBackground>;

export type Look = Pick<
  Theme,
  | "mode"
  | "themeId"
  | "accent"
  | "ownThemes"
  | "textSize"
  | "fontLatin"
  | "fontCjk"
  | "fontMono"
  | "ownFonts"
  | "terminalMode"
> & {
  /** The id of the own theme that shows; `themeId` is its base then. */
  ownTheme: string | null;
  /** The reader's own picture; which one shows is the background's `picture`. */
  image: Background["own"];
  background: Background["settings"];
  /** The sidebar's transparency over the macOS material; this device's, not the account's. */
  sidebarClarity: number;
};

export type LookSetters = { [Key in keyof Look]: (next: Look[Key]) => void };

type FontLook = Pick<Look, "fontLatin" | "fontCjk" | "fontMono" | "ownFonts">;

/** The same look with these files of the account gone: what used one shows the theme's font. */
export function withoutFonts(look: FontLook, files: readonly string[]): FontLook {
  const kept = Object.fromEntries(
    Object.entries(look.ownFonts)
      .filter(([, font]) => font.file === undefined || !files.includes(font.file))
      .map(([kind, font]) => {
        const { bold, ...plain } = font;
        return [kind, bold !== undefined && files.includes(bold) ? plain : font];
      }),
  ) as OwnFonts;
  return {
    fontLatin: look.fontLatin === "own" && !kept.latin ? "theme" : look.fontLatin,
    fontCjk: look.fontCjk === "own" && !kept.cjk ? "theme" : look.fontCjk,
    fontMono: look.fontMono === "own" && !kept.mono ? "theme" : look.fontMono,
    ownFonts: kept,
  };
}

export function useLook(): {
  look: Look;
  set: LookSetters;
  /** Whether anything is not as it was when the page was opened. */
  changed: boolean;
  /** Puts it all back. Throws, as the background's setters do, when the browser cannot store it. */
  undo: () => void;
  /** The account no longer keeps these font files: nothing uses them, and no undo brings them back. */
  dropFonts: (files: readonly string[]) => void;
} {
  const theme = useTheme();
  const { own, settings, setImage, setSettings } = useBackground();
  const sidebarClarity = useSidebarClarity();
  const {
    mode,
    themeId,
    ownThemes,
    ownTheme,
    accent,
    textSize,
    fontLatin,
    fontCjk,
    fontMono,
    ownFonts,
    terminalMode,
  } = theme;
  const look: Look = {
    mode,
    themeId,
    ownThemes,
    ownTheme: ownTheme?.id ?? null,
    accent,
    textSize,
    fontLatin,
    fontCjk,
    fontMono,
    ownFonts,
    terminalMode,
    image: own,
    background: settings,
    sidebarClarity,
  };
  const [before, setBefore] = useState<Before<Look>>({});
  const now = useRef(look);
  now.current = look;

  const {
    setMode,
    setThemeId,
    setOwnThemes,
    setOwnTheme,
    setAccent,
    setTextSize,
    setFontLatin,
    setFontCjk,
    setFontMono,
    setOwnFonts,
    setTerminalMode,
  } = theme;
  const plain: LookSetters = {
    mode: setMode,
    themeId: setThemeId,
    ownThemes: setOwnThemes,
    ownTheme: setOwnTheme,
    accent: setAccent,
    textSize: setTextSize,
    fontLatin: setFontLatin,
    fontCjk: setFontCjk,
    fontMono: setFontMono,
    ownFonts: setOwnFonts,
    terminalMode: setTerminalMode,
    image: setImage,
    background: setSettings,
    sidebarClarity: setSidebarClarity,
  };
  const latest = useRef(plain);
  latest.current = plain;

  const set = useMemo(() => {
    const setter =
      <Key extends keyof Look>(key: Key) =>
      (next: Look[Key]) => {
        const stood = now.current;
        // First: a write the browser refuses throws, and has changed nothing.
        latest.current[key](next);
        setBefore((kept) => remember(kept, key, stood));
      };
    return Object.fromEntries(
      (Object.keys(now.current) as (keyof Look)[]).map((key) => [key, setter(key)]),
    ) as LookSetters;
  }, []);

  const back = toRestore(before, look);
  return {
    look,
    set,
    changed: Object.keys(back).length > 0,
    undo: () => {
      const put = <Key extends keyof Look>(key: Key) => latest.current[key](back[key] as Look[Key]);
      for (const key of Object.keys(back) as (keyof Look)[]) put(key);
    },
    dropFonts: (files) => {
      const next = withoutFonts(now.current, files);
      for (const key of Object.keys(next) as (keyof FontLook)[]) {
        latest.current[key](next[key] as never);
      }
      latest.current.ownThemes(themesWithoutFonts(now.current.ownThemes, files));
      setBefore((kept) => ({
        ...kept,
        ...withoutFonts({ ...now.current, ...kept }, files),
        ownThemes: themesWithoutFonts(kept.ownThemes ?? now.current.ownThemes, files),
      }));
    },
  };
}
