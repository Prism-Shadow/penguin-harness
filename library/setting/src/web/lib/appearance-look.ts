/**
 * Everything the Appearance page changes, as one value with one way to change it: what the reader
 * sees now, a setter per thing, and the step back to how the page was when they opened it
 * (look-undo.ts). The theme and the background keep their own state (web, state/theme.tsx and
 * state/background.tsx); this adds only the memory.
 */
import { useMemo, useRef, useState } from "react";
import { useBackground, useTheme } from "@prismshadow/penguin-web/internal";
import { remember, toRestore, type Before } from "./look-undo";

type Theme = ReturnType<typeof useTheme>;
type Background = ReturnType<typeof useBackground>;

export type Look = Pick<
  Theme,
  "mode" | "themeId" | "accent" | "textSize" | "fontLatin" | "fontCjk" | "terminalMode"
> & {
  /** The reader's own picture; which one shows is the background's `picture`. */
  image: Background["own"];
  background: Background["settings"];
};

export type LookSetters = { [Key in keyof Look]: (next: Look[Key]) => void };

export function useLook(): {
  look: Look;
  set: LookSetters;
  /** Whether anything is not as it was when the page was opened. */
  changed: boolean;
  /** Puts it all back. Throws, as the background's setters do, when the browser cannot store it. */
  undo: () => void;
} {
  const theme = useTheme();
  const { own, settings, setImage, setSettings } = useBackground();
  const { mode, themeId, accent, textSize, fontLatin, fontCjk, terminalMode } = theme;
  const look: Look = {
    mode,
    themeId,
    accent,
    textSize,
    fontLatin,
    fontCjk,
    terminalMode,
    image: own,
    background: settings,
  };
  const [before, setBefore] = useState<Before<Look>>({});
  const now = useRef(look);
  now.current = look;

  const { setMode, setThemeId, setAccent, setTextSize, setFontLatin, setFontCjk, setTerminalMode } =
    theme;
  const plain: LookSetters = {
    mode: setMode,
    themeId: setThemeId,
    accent: setAccent,
    textSize: setTextSize,
    fontLatin: setFontLatin,
    fontCjk: setFontCjk,
    terminalMode: setTerminalMode,
    image: setImage,
    background: setSettings,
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
  };
}
