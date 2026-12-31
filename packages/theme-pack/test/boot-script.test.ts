/**
 * The script in packages/web/index.html that paints the first frame, before the app is there.
 *
 * It breaks unseen, and only on a reload: the first frame in one theme, the next in another. So
 * the pasted copy is held to its source, and what it paints and stores to what the app's own
 * readers make of the same stored values.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Script, createContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  BACKGROUND_STORAGE_KEYS,
  BOOT_SCRIPT,
  BOOT_WALLPAPER_PROPERTIES,
  BUILTIN_BACKGROUNDS,
  FONT_CJK_OPTIONS,
  FONT_LATIN_OPTIONS,
  OWN_FONT_KINDS,
  SIDEBAR_CLARITY_KEY,
  SIDEBAR_CLARITY_PROPERTY,
  STATIC_BOOT_SCRIPT,
  TEXT_SIZE_PX,
  THEME_STORAGE_KEYS as KEYS,
  applyThemeAttributes,
  backgroundLayerStyle,
  isFontCjk,
  isFontLatin,
  ownFontFace,
  readBackground,
  readCachedThemePack,
  readOwnFonts,
  readSidebarClarity,
  readTextSize,
  releaseBootWallpaper,
  shownBackground,
  sidebarClarityValue,
  themePackHref,
} from "../../kit/src/themes/boot.js";
import type { AccentChoice } from "../../kit/src/themes/boot.js";
import {
  ACCENT_PRESET_IDS,
  INITIAL_THEME_ID,
  THEME_ACCENT_PRESETS,
  THEME_API,
  THEME_IDS,
  isThemeId,
} from "../../kit/src/themes/tokens.js";
import type { ThemeId } from "../../kit/src/themes/tokens.js";
import { WEB_DIR } from "./helpers/paths.js";

type Stored = Record<string, string | null>;

/** The page's root as far as the script and the app write it. */
function fakeRoot() {
  const classes = new Set<string>();
  const properties = new Map<string, string>();
  const root = {
    classList: {
      add: (name: string) => void classes.add(name),
      toggle: (name: string, on: boolean) => void (on ? classes.add(name) : classes.delete(name)),
      contains: (name: string) => classes.has(name),
    },
    dataset: {} as Record<string, string | undefined>,
    style: {
      setProperty: (name: string, value: string) => void properties.set(name, value),
      removeProperty: (name: string) => void properties.delete(name),
    } as Record<string, unknown>,
  };
  return { ...root, properties, element: root as unknown as HTMLElement };
}

function fakeStorage(stored: Stored) {
  const map = new Map(Object.entries(stored).filter((e): e is [string, string] => e[1] !== null));
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
  };
}

type Page = { root: ReturnType<typeof fakeRoot>; storage: ReturnType<typeof fakeStorage> };
const painted = ({ root, storage }: Page) => ({
  dark: root.classList.contains("dark"),
  ...root.dataset,
  fontSize: root.style.fontSize,
  stored: Object.fromEntries([...storage.map].sort()),
});

const page = createContext({});
const scripts: Record<string, Script> = {
  [BOOT_SCRIPT]: new Script(BOOT_SCRIPT),
  [STATIC_BOOT_SCRIPT]: new Script(STATIC_BOOT_SCRIPT),
};

/** Runs the script as a page does: what it paints, stores and writes into the head. */
function boot(stored: Stored, { dark = false, script = BOOT_SCRIPT, broken = {} } = {}) {
  const root = fakeRoot();
  const storage = { ...fakeStorage(stored), ...broken };
  let links = "";
  let css = "";
  Object.assign(page, {
    document: {
      documentElement: root,
      write: (html: string) => void (links += html),
      createElement: () => ({ textContent: "", setAttribute: () => undefined }),
      head: { appendChild: (sheet: { textContent: string }) => void (css += sheet.textContent) },
    },
    localStorage: storage,
    matchMedia: (query: string) => ({ matches: query.includes("dark") && dark }),
  });
  scripts[script]!.runInContext(page);
  expect(Object.keys(page)).toHaveLength(3); // no global left behind
  return { root, storage, links, css };
}

/** The same stored values through the app's readers. */
function app(stored: Stored, dark = false) {
  const storage = fakeStorage(stored);
  const root = fakeRoot();
  const get = (key: string) => stored[key] ?? null;
  const [mode, themeId, accent] = [get(KEYS.mode), get(KEYS.themeId), get(KEYS.accent)];
  const [latin, cjk] = [get(KEYS.fontLatin), get(KEYS.fontCjk)];
  const pack = readCachedThemePack(storage, themeId);
  const presets: readonly string[] = [...ACCENT_PRESET_IDS, ...(pack?.presets ?? [])];
  applyThemeAttributes(root.element, {
    dark: mode === "dark" || (mode !== "light" && dark),
    themeId: (isThemeId(themeId) ? themeId : (pack?.id ?? INITIAL_THEME_ID)) as ThemeId,
    ...(pack === null ? {} : { themeBase: pack.base }),
    accent: presets.includes(accent ?? "") ? (accent as AccentChoice) : "neutral",
    textSize: readTextSize(storage),
    fontLatin: isFontLatin(latin) ? latin : "theme",
    fontCjk: isFontCjk(cjk) ? cjk : "theme",
  });
  const links =
    pack === null
      ? ""
      : `<link rel="stylesheet" data-theme-pack="${pack.id}" href="${themePackHref(pack.id, pack.v)}">`;
  return { root, storage, links };
}
const same = (stored: Stored, dark?: boolean) => {
  const [first, then] = [boot(stored, { dark }), app(stored, dark)];
  expect(painted(first), JSON.stringify(stored)).toEqual(painted(then));
  expect(first.links).toBe(then.links);
};

const PACK = {
  id: "sakura",
  names: { zh: "樱", en: "Sakura" },
  api: THEME_API,
  v: "0123abcd",
  base: "modern",
  accent: { own: { light: "#2b2521", dark: "#ece4d6" }, presets: [{ id: "petal" }] },
};

it("stands in the app's page, letter for letter, once", () => {
  const html = readFileSync(join(WEB_DIR, "index.html"), "utf8");
  const inline = [...html.matchAll(/<script(?![^>]*\b(?:src=|type=))[^>]*>([\s\S]*?)<\/script>/g)];
  const copies = inline.map((m) => m[1]!.trim()).filter((script) => script.includes(KEYS.mode));
  expect(copies, "Copy BOOT_SCRIPT (packages/kit/src/themes/boot.ts) again.").toEqual([
    BOOT_SCRIPT,
  ]);
});

describe("the first frame is the one the app will draw", () => {
  /** What may be stored under each key: every choice, nothing, and what is none. */
  const values: Record<string, readonly (string | null)[]> = {
    [KEYS.mode]: [null, "light", "dark", "sepia"],
    [KEYS.themeId]: [null, ...THEME_IDS, "retro"],
    [KEYS.accent]: [null, "neutral", ...THEME_IDS.flatMap((id) => THEME_ACCENT_PRESETS[id])],
    [KEYS.textSize]: [null, ...Object.keys(TEXT_SIZE_PX), "huge", "toString"],
    [KEYS.fontScale]: [null, "sm", "md", "lg", "xl", "hasOwnProperty"],
    [KEYS.fontLatin]: [null, ...FONT_LATIN_OPTIONS.map((option) => option.id), "comic-sans"],
    [KEYS.fontCjk]: [null, ...FONT_CJK_OPTIONS.map((option) => option.id), "valueOf"],
  };
  // Every value of a key beside every value of another.
  const keys = Object.keys(values);
  const pairs = keys.flatMap((a, i) => keys.slice(i + 1).map((b) => [a, b] as const));
  it.each(pairs)("for %s and %s", (a, b) => {
    for (const x of values[a]!)
      for (const y of values[b]!) for (const dark of [false, true]) same({ [a]: x, [b]: y }, dark);
  });

  it("for a theme somebody added, whatever the browser remembers of it", () => {
    const lists = [
      null,
      "{not json",
      "{}",
      ...[
        [PACK],
        [{ ...PACK, base: "foundation" }],
        [{ ...PACK, base: undefined }],
        [{ ...PACK, api: THEME_API + 1 }],
        [{ ...PACK, api: "1" }],
        [{ ...PACK, v: "../../x" }],
        [{ ...PACK, accent: { presets: [{ id: "Petal!" }, null, "petal"] } }],
        [{ ...PACK, accent: null }],
        [null, 3, [], { ...PACK, id: "maple" }, PACK, { ...PACK, v: "ffffffff" }],
        [{ ...PACK, id: "modern" }],
      ].map((list) => JSON.stringify(list)),
    ];
    for (const list of lists)
      for (const id of [null, "sakura", "maple", "modern", "github", "toString", 'x" onload="y'])
        for (const accent of [null, "petal", "forest", "Petal!"]) {
          const stored = { [KEYS.themePacks]: list, [KEYS.themeId]: id, [KEYS.accent]: accent };
          same(stored);
          // The static sites have no server to take a theme from.
          expect(boot(stored, { script: STATIC_BOOT_SCRIPT }).links).toBe("");
        }
    const shown = boot({ [KEYS.themePacks]: JSON.stringify([PACK]), [KEYS.themeId]: "sakura" });
    expect(shown.links).toContain('href="/api/themes/sakura/files/index.css?v=0123abcd"');
  });

  it("for fonts of the reader's own, and for none that could be anything else", () => {
    const file = "A".repeat(22);
    const fonts: unknown[] = [
      { name: "Georgia", scale: 100 },
      { name: "霞鹜文楷", file, scale: 101.5, variable: true },
      { name: "Two files", file, bold: "B".repeat(22), scale: 114 },
      { name: "Bold is no id", file, bold: "Maple Bold", scale: 100 },
      { name: 'x")}*{display:none}', scale: 100 },
      { name: "a\\", scale: 100 },
      { name: "a", file: "../../../etc", scale: 100 },
      { name: "a", scale: 200 },
      { name: "a", scale: "100%;src:url(//x)" },
      { name: "</style><script>", scale: 100 },
      { scale: 100 },
      null,
    ];
    const attributes = { latin: "fontLatin", cjk: "fontCjk", mono: "fontMono" } as const;
    for (const font of fonts)
      for (const kind of OWN_FONT_KINDS)
        for (const choice of ["own", "theme", null]) {
          const stored = {
            [KEYS[attributes[kind]]]: choice,
            [KEYS.ownFonts]: JSON.stringify({ [kind]: font }),
          };
          const read = readOwnFonts(fakeStorage(stored))[kind];
          const { root, css } = boot(stored);
          const shown = choice === "own" && read !== undefined ? "own" : undefined;
          expect(root.dataset[attributes[kind]]).toBe(shown);
          expect(css).toBe(read === undefined ? "" : ownFontFace(kind, read));
        }
  });

  it("for a picture behind the app", () => {
    const own = "data:image/png;base64,aW1hZ2U=";
    const P = BOOT_WALLPAPER_PROPERTIES;
    const settings = [
      ...[undefined, 0, 37, 100, -20, 140, "40"].map((transparency) => ({ transparency })),
      ...["cover", "contain", "tile", "original", "stretch"].map((mode) => ({ mode })),
      ...["left top", "center center", "middle"].map((position) => ({ position })),
      ...["own", "none", ...BUILTIN_BACKGROUNDS, "../secret", 7].map((picture) => ({ picture })),
    ].map((one) => JSON.stringify(one));
    const images = [
      own,
      null,
      "https://example.com/tracker.png",
      "data:image/svg+xml;base64,PHN2Zz4=",
      'data:image/png;base64,aW1h") , url("https://example.com/x.png',
    ];
    for (const stored of [null, "{not json", "[]", ...settings])
      for (const image of images) {
        const kept = {
          [BACKGROUND_STORAGE_KEYS.image]: image,
          [BACKGROUND_STORAGE_KEYS.settings]: stored,
        };
        const { root } = boot(kept);
        const read = readBackground(fakeStorage(kept));
        const shown = shownBackground(read.image, read.settings.picture);
        const at = `${stored} ${image}`;
        if (shown === null) expect(root.properties.size, at).toBe(0);
        else {
          const style = backgroundLayerStyle(shown, read.settings);
          expect(Object.fromEntries(root.properties), at).toEqual({
            [P.image]: style.backgroundImage,
            [P.size]: style.backgroundSize,
            [P.repeat]: style.backgroundRepeat,
            [P.position]: style.backgroundPosition,
            [P.opacity]: String(style.opacity),
          });
          releaseBootWallpaper(root.element);
        }
        expect(root.dataset.bootWallpaper).toBeUndefined();
        expect(root.properties.size).toBe(0);
      }
  });

  it.each([null, "0", "50", "100", "101", "-1", "5.5", "url(//x)"])(
    "for the sidebar's transparency at %s",
    (value) => {
      const stored = { [SIDEBAR_CLARITY_KEY]: value };
      const set = boot(stored).root.properties.get(SIDEBAR_CLARITY_PROPERTY);
      const read = sidebarClarityValue(readSidebarClarity(fakeStorage(stored)));
      expect(set ?? sidebarClarityValue(readSidebarClarity(fakeStorage({})))).toBe(read);
    },
  );
});

describe("a theme of the reader's own", () => {
  const paint = JSON.stringify({
    light: {
      "--ui-accent": "#1f7a4d",
      "--ui-shell-nav-vibrant": "#cfe0d273",
      "--ui-radius-md": "0.5rem",
      "--ui-fg": "url(//x)",
      background: "#ffffff",
    },
    dark: { "--ui-accent": "#7fd6a4" },
    fonts: { latin: { name: "Georgia", scale: 100 } },
  });
  const worn = { [KEYS.ownTheme]: "moss0001", [KEYS.ownThemePaint]: paint };

  it("paints its values of the shown mode, and only values", () => {
    const light = boot(worn).root;
    expect(Object.fromEntries(light.properties)).toEqual({
      "--ui-accent": "#1f7a4d",
      "--ui-shell-nav-vibrant": "#cfe0d273",
      "--ui-radius-md": "0.5rem",
    });
    expect(light.dataset.fontLatin).toBe("own");
    const dark = boot({ ...worn, [KEYS.mode]: "dark" }).root;
    expect(Object.fromEntries(dark.properties)).toEqual({ "--ui-accent": "#7fd6a4" });
  });

  it("gives way to an accent and a font chosen for every theme", () => {
    const { root } = boot({ ...worn, [KEYS.accent]: "blue", [KEYS.fontLatin]: "system" });
    expect(root.properties.has("--ui-accent")).toBe(false);
    expect(root.dataset.fontLatin).toBe("system");
  });

  it("paints nothing when none shows, or when what is kept can't be read", () => {
    expect(boot({ [KEYS.ownThemePaint]: paint }).root.properties.size).toBe(0);
    for (const broken of ["{", "null", "[]", "7"])
      expect(boot({ ...worn, [KEYS.ownThemePaint]: broken }).root.properties.size).toBe(0);
  });
});

it("moves the text size of before to its new key, once", () => {
  const moved = boot({ [KEYS.fontScale]: "md" });
  expect(moved.root.style.fontSize).toBe("18px");
  expect(Object.fromEntries(moved.storage.map)).toEqual({ [KEYS.textSize]: "l" });
});

it("leaves the page as it is when the browser refuses to store or to read", () => {
  const refuse = () => {
    throw new Error("storage is disabled");
  };
  expect(boot({}, { dark: true, broken: { getItem: refuse } }).root.dataset).toEqual({});
  const full = boot({ [KEYS.fontScale]: "md" }, { broken: { setItem: refuse } });
  expect(full.root.style.fontSize).toBe("18px");
});
