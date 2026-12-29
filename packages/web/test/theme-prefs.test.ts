/**
 * The appearance preferences (state/theme-prefs.ts, the UI package's boot attributes, and the
 * Appearance section's font choices). The root is a small fake answering both the `dataset`
 * and the attribute API.
 *
 * - An empty store reads as the initial theme, its own accent, 16px and its own faces.
 * - The legacy three-step font scale migrates by pixels once and its key is dropped; a stored
 *   text size is kept and anything unknown reads as the default.
 * - The theme and font faces are validated against the package's lists; another theme's accent
 *   is kept as stored while the theme's own accent is the one in effect.
 * - A stored imported pack reads as itself while this browser's copy of the server's list holds it
 *   for this build's theme API, and as the initial theme otherwise, without a write; its accent
 *   presets are kept only while it is the stored theme.
 * - A chosen face is named on <html>, the theme's own face leaves no attribute, every theme is
 *   named (the one an empty store starts in like a chosen one), a pack built on Frost carries
 *   the base attribute and one on the foundation alone none, and the text size sets the root
 *   font size.
 * - The font choices put the theme's own face first, once, and word the non-names from the
 *   dictionary.
 */
import { afterEach, describe, expect, it } from "vitest";
import { INITIAL_THEME_ID } from "@prismshadow/penguin-kit/themes";
import {
  FONT_CJK_OPTIONS,
  FONT_LATIN_OPTIONS,
  TEXT_SIZES,
  THEME_STORAGE_KEYS,
  applyThemeAttributes,
} from "@prismshadow/penguin-kit/boot";
import { shownTheme } from "../src/state/theme-entries";
import { effectiveAccent, readThemePrefs } from "../src/state/theme-prefs";
import { fontChoices } from "@prismshadow/penguin-library-setting/web/appearance-fonts";
import { setActiveStrings, zh } from "../src/lib/strings";
import { en } from "../src/lib/strings-en";
import { memoryStorage } from "./helpers/storage";

afterEach(() => setActiveStrings(zh));

/** The three-step size of earlier releases, spelled out: it is on disk whatever the code calls it. */
const LEGACY_TEXT_SIZE_KEY = "penguin.fontScale";

/** An <html> stand-in: attributes behind both `dataset` and get/set/removeAttribute. */
function fakeRoot() {
  const attrs = new Map<string, string>();
  const classes = new Set<string>();
  const attrOf = (key: string) => `data-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;
  const dataset = new Proxy({} as Record<string, string>, {
    get: (_, key) => (typeof key === "string" ? attrs.get(attrOf(key)) : undefined),
    set: (_, key, value) => {
      attrs.set(attrOf(String(key)), String(value));
      return true;
    },
    deleteProperty: (_, key) => {
      attrs.delete(attrOf(String(key)));
      return true;
    },
    has: (_, key) => attrs.has(attrOf(String(key))),
  });
  const style: Record<string, unknown> = {
    fontSize: "",
    setProperty: (name: string, value: string) => void (style[name] = value),
    removeProperty: (name: string) => void delete style[name],
  };
  const root = {
    dataset,
    style,
    classList: {
      toggle: (name: string, on?: boolean) => {
        const next = on ?? !classes.has(name);
        if (next) classes.add(name);
        else classes.delete(name);
        return next;
      },
      add: (name: string) => void classes.add(name),
      remove: (name: string) => void classes.delete(name),
      contains: (name: string) => classes.has(name),
    },
    setAttribute: (name: string, value: string) => void attrs.set(name, value),
    removeAttribute: (name: string) => void attrs.delete(name),
    getAttribute: (name: string) => attrs.get(name) ?? null,
    hasAttribute: (name: string) => attrs.has(name),
  };
  return { root: root as unknown as HTMLElement, attrs, style };
}

describe("reading the stored appearance", () => {
  it("falls back to the defaults on an empty store: the initial theme, its own accent, 16px, its own faces", () => {
    expect(readThemePrefs(memoryStorage())).toEqual({
      themeId: INITIAL_THEME_ID,
      accent: "neutral",
      textSize: "m",
      fontLatin: "theme",
      fontCjk: "theme",
      fontMono: "theme",
    });
  });

  it("migrates the three-step font scale by pixels, once, and drops the old key", () => {
    for (const [legacy, size] of [
      ["sm", "m"],
      ["md", "l"],
      ["lg", "xl"],
    ] as const) {
      const storage = memoryStorage({ [LEGACY_TEXT_SIZE_KEY]: legacy });
      expect(readThemePrefs(storage).textSize).toBe(size);
      expect(storage.map.get(THEME_STORAGE_KEYS.textSize)).toBe(size);
      expect(storage.map.has(LEGACY_TEXT_SIZE_KEY)).toBe(false);
      // The second read is a plain lookup of what the first one wrote.
      expect(readThemePrefs(storage).textSize).toBe(size);
    }
  });

  it("keeps a stored text size and reads anything unknown as the default", () => {
    for (const size of TEXT_SIZES) {
      expect(readThemePrefs(memoryStorage({ [THEME_STORAGE_KEYS.textSize]: size })).textSize).toBe(
        size,
      );
    }
    expect(readThemePrefs(memoryStorage({ [THEME_STORAGE_KEYS.textSize]: "huge" })).textSize).toBe(
      "m",
    );
  });

  it("validates the theme and the font faces against the package's lists", () => {
    const storage = memoryStorage({
      [THEME_STORAGE_KEYS.themeId]: "geek",
      [THEME_STORAGE_KEYS.fontLatin]: FONT_LATIN_OPTIONS.at(-1)!.id,
      [THEME_STORAGE_KEYS.fontCjk]: "comic-sans",
    });
    const prefs = readThemePrefs(storage);
    expect(prefs.themeId).toBe("geek");
    expect(prefs.fontLatin).toBe(FONT_LATIN_OPTIONS.at(-1)!.id);
    expect(prefs.fontCjk).toBe("theme");
    expect(readThemePrefs(memoryStorage({ [THEME_STORAGE_KEYS.themeId]: "neon" })).themeId).toBe(
      INITIAL_THEME_ID,
    );
    // A stored choice of the former default is a choice like any other: it is kept.
    expect(readThemePrefs(memoryStorage({ [THEME_STORAGE_KEYS.themeId]: "github" })).themeId).toBe(
      "github",
    );
  });

  it("keeps another theme's accent as stored, and marks the theme's own in effect", () => {
    const prefs = readThemePrefs(memoryStorage({ [THEME_STORAGE_KEYS.accent]: "ocean" }));
    expect(prefs.accent).toBe("ocean");
    expect(effectiveAccent(shownTheme("modern", []), prefs.accent)).toBe("ocean");
    expect(effectiveAccent(shownTheme("github", []), prefs.accent)).toBe("neutral");
    expect(effectiveAccent(shownTheme("github", []), "blue")).toBe("blue");
  });

  it("reads a stored imported pack as itself while the browser has it cached, and its presets beside it", () => {
    const entry = (api: number) => ({
      id: "paper",
      api,
      v: "5e1f0c2a",
      base: "modern",
      accent: { presets: [{ id: "ink-blue", swatch: "#2c4f9e" }] },
    });
    const stored = (packs: unknown[] | null, accent = "ink-blue") =>
      memoryStorage({
        [THEME_STORAGE_KEYS.themeId]: "paper",
        [THEME_STORAGE_KEYS.accent]: accent,
        ...(packs === null ? {} : { [THEME_STORAGE_KEYS.themePacks]: JSON.stringify(packs) }),
      });

    expect(readThemePrefs(stored([entry(1)]))).toMatchObject({
      themeId: "paper",
      accent: "ink-blue",
    });
    // Never seen listed, or written for a newer build: the initial theme, and the stored values stay.
    for (const storage of [stored(null), stored([entry(2)])]) {
      expect(readThemePrefs(storage)).toMatchObject({
        themeId: INITIAL_THEME_ID,
        accent: "neutral",
      });
      expect(storage.map.get(THEME_STORAGE_KEYS.themeId)).toBe("paper");
      expect(storage.map.get(THEME_STORAGE_KEYS.accent)).toBe("ink-blue");
    }
    // A preset no theme lists is not kept, the pack's own neither when another theme is stored.
    expect(readThemePrefs(stored([entry(1)], "glitter")).accent).toBe("neutral");
    const elsewhere = stored([entry(1)]);
    elsewhere.setItem(THEME_STORAGE_KEYS.themeId, "geek");
    expect(readThemePrefs(elsewhere).accent).toBe("neutral");
  });
});

describe("the attributes the preferences put on <html>", () => {
  it("names a chosen face on the root and leaves the theme's own as no attribute", () => {
    const { root, attrs, style } = fakeRoot();
    const latin = FONT_LATIN_OPTIONS.find((option) => option.id !== "theme")!.id;
    const cjk = FONT_CJK_OPTIONS.find((option) => option.id !== "theme")!.id;
    applyThemeAttributes(root, {
      ...readThemePrefs(memoryStorage()),
      fontLatin: latin,
      fontCjk: cjk,
      textSize: "xl",
    });
    expect(attrs.get("data-font-latin")).toBe(latin);
    expect(attrs.get("data-font-cjk")).toBe(cjk);
    // The theme an empty store starts in is written like a chosen one, and it is the base:
    // Frost's recipes key on the base attribute.
    expect(attrs.get("data-theme")).toBe(INITIAL_THEME_ID);
    expect(attrs.get("data-theme-base")).toBe("modern");
    expect(style.fontSize).toBe("20px");

    applyThemeAttributes(root, { fontLatin: "theme", fontCjk: "theme", themeId: "github" });
    expect(attrs.has("data-font-latin")).toBe(false);
    expect(attrs.has("data-font-cjk")).toBe(false);
    // Every theme is named, Primer included; a pack on the foundation alone carries no base.
    expect(attrs.get("data-theme")).toBe("github");
    expect(attrs.has("data-theme-base")).toBe(false);
  });
});

describe("the Appearance section", () => {
  it("puts the theme's own face first, once, and words the non-names from the dictionary", () => {
    setActiveStrings(en);
    for (const options of [FONT_LATIN_OPTIONS, FONT_CJK_OPTIONS]) {
      const choices = fontChoices(options);
      expect(choices[0]).toEqual({ value: "theme", label: en.settings.fontFollowTheme });
      expect(choices.filter((choice) => choice.value === "theme")).toHaveLength(1);
      const system = choices.find((choice) => choice.value === "system");
      if (system !== undefined) expect(system.label).toBe(en.settings.fontSystem);
    }
  });
});
