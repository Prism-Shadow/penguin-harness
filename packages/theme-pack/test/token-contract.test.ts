/**
 * Every built-in theme pack against the token contract (packages/kit/src/themes/tokens.ts).
 *
 * Components read tokens by name and never ask which theme is on, so a name a pack leaves out
 * fails nowhere aloud: a surface turns transparent, a label falls back to the browser's serif.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUNDLED_FONT_FAMILIES,
  FONT_CJK_OPTIONS,
  FONT_LATIN_OPTIONS,
  SYSTEM_FONT,
  THEME_FONTS,
} from "../../kit/src/themes/boot.js";
import {
  BUILTIN_PACKS,
  INITIAL_THEME_ID,
  STREAM_REVEALS,
  THEME_API,
  THEME_ACCENT_PRESETS,
  THEME_IDS,
  THEME_MODES,
  THEME_OWN_ACCENTS,
  TOKEN_GROUPS,
  TOKEN_NAMES,
  builtinPack,
} from "../../kit/src/themes/tokens.js";
import type { ThemeId, ThemeModeName, TokenName } from "../../kit/src/themes/tokens.js";
import {
  SCOPED_ROOT,
  THEMES_DIR,
  accentProblems,
  analyzePack,
  contractProblems,
  darkRepeats,
  packFolders,
  parseColor,
  parseCssRules,
  readPackSources,
  resolveThemeValue,
  stripCssComments,
} from "../src/testing/index.js";
import { SRC_DIR, WEB_DIR } from "./helpers/paths.js";

const base = analyzePack(INITIAL_THEME_ID);
/** What a pack shows: its own value over the base's. */
const valueOf = (id: ThemeId, mode: ThemeModeName, name: string) =>
  resolveThemeValue(name as TokenName, mode, analyzePack(id), base) ?? "";
const firstFamily = (stack: string) => {
  const family = stack
    .split(",")[0]!
    .trim()
    .replace(/^["']|["']$/g, "");
  // MiSans again, declared for Latin alone, so that another Chinese face can stand behind it.
  return family === "MiSans Latin" ? "MiSans" : family;
};
/** Within one step of 255 a channel, so a hex swatch matches the `oklch()` it was made from. */
const sameColor = (a: string, b: string) => {
  const [x, y] = [parseColor(a), parseColor(b)];
  return (
    x !== null && y !== null && (["r", "g", "b"] as const).every((c) => Math.abs(x[c] - y[c]) <= 1)
  );
};

it("names each token once, every one in a group", () => {
  expect(new Set(TOKEN_NAMES).size).toBe(TOKEN_NAMES.length);
  expect(TOKEN_NAMES.filter((name) => !/^--ui-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))).toEqual([]);
  expect(TOKEN_GROUPS.flatMap((group) => group.names)).toEqual(TOKEN_NAMES);
});

it("the app's sheet imports every built-in pack once", () => {
  const sheet = stripCssComments(readFileSync(join(WEB_DIR, "src/styles.css"), "utf8"));
  const packs = sheet.matchAll(/@import\s+["'][./]+kit\/src\/themes\/([\w-]+)\/index\.css["']/g);
  expect([...packs].map((m) => m[1]).sort()).toEqual([...THEME_IDS].sort());
});

describe.each(packFolders())("the folder %s", (id) => {
  const sources = readPackSources(join(THEMES_DIR, id));

  it("serves its sheets in their layers and writes no layer itself", () => {
    const layered = id === INITIAL_THEME_ID ? "ui-base" : "ui-theme";
    for (const { file, layer, css } of sources) {
      expect(stripCssComments(css), file).not.toMatch(/@layer\b/);
      if (file !== "index.css")
        expect(layer, file).toBe(file === "accents.css" ? "ui-accent" : layered);
    }
  });

  // Settings draws a small picture of each theme on a page that wears another.
  it("sets its tokens inside an element too, not on the page's root alone", () => {
    const onRootOnly = sources.flatMap(({ file, css }) =>
      parseCssRules(css)
        .filter((rule) => rule.declarations.some(({ name }) => name.startsWith("--ui-")))
        .filter(
          ({ selector }) =>
            !selector.startsWith(SCOPED_ROOT) && !/^:root,\s*\[data-theme-scope\]$/.test(selector),
        )
        .map((rule) => `${file} line ${rule.line}: ${rule.selector}`),
    );
    expect(onRootOnly).toEqual([]);
  });
});

describe.each(BUILTIN_PACKS.map((pack) => [pack.id as ThemeId, pack] as const))(
  "%s",
  (id, pack) => {
    const analysis = analyzePack(id);

    it("sets every name of the contract, or the base does, and no other", () => {
      expect(analysis.structure).toEqual([]);
      const complete = id === INITIAL_THEME_ID || builtinPack(id).base === "foundation";
      for (const mode of THEME_MODES)
        expect(contractProblems(analysis, mode, { complete }), mode).toEqual([]);
      expect(darkRepeats(analysis)).toEqual([]);
      expect(accentProblems(analysis, pack.accent.presets, base)).toEqual([]);
    });

    it("has a manifest that says what its CSS sets", () => {
      expect(pack.api).toBe(THEME_API);
      expect(pack.id).toMatch(/^[a-z][a-z0-9-]{1,31}$/);
      expect(pack.names).toEqual({
        zh: expect.stringMatching(/./),
        en: expect.stringMatching(/./),
      });
      expect(pack.version).toMatch(/^\d+\.\d+\.\d+$/);
      expect(["modern", "foundation"]).toContain(pack.base);
      expect(pack.modes).toEqual([...THEME_MODES]);
      for (const mode of THEME_MODES) {
        const swatches = { canvas: "--ui-canvas", ink: "--ui-fg", accent: "--ui-accent" } as const;
        for (const [part, token] of Object.entries(swatches)) {
          const swatch = pack.swatches[mode][part as keyof typeof swatches];
          expect(swatch).toMatch(/^#[0-9a-f]{6}$/);
          expect(sameColor(swatch, valueOf(id, mode, token)), `${mode} ${part}`).toBe(true);
        }
        expect(pack.accent.own[mode]).toMatch(/^#[0-9a-f]{6}$/);
        expect(valueOf(id, mode, "--ui-accent")).toBe(THEME_OWN_ACCENTS[id][mode]);
      }
      for (const [role, name] of Object.entries(pack.fonts))
        expect(firstFamily(valueOf(id, "light", `--ui-font-${role}`)), role).toBe(name);
      const bundled: readonly string[] = Object.values(BUNDLED_FONT_FAMILIES);
      for (const [role, name] of Object.entries(THEME_FONTS[id])) {
        const first = firstFamily(
          valueOf(id, "light", `--ui-font-${role === "latin" ? "sans" : role}`),
        );
        if (name === SYSTEM_FONT) expect(bundled, role).not.toContain(first);
        else
          expect(first, role).toBe(
            BUNDLED_FONT_FAMILIES[name as keyof typeof BUNDLED_FONT_FAMILIES],
          );
      }
    });

    it.each(THEME_MODES)("writes what a script reads as the script reads it, in %s", (mode) => {
      const read = (name: string) => valueOf(id, mode, `--ui-${name}`);
      expect(read("chart-curve")).toMatch(/^(?:linear|smooth|step)$/);
      for (const name of ["bar-fill", "area-opacity", "bar-opacity"])
        expect(read(`chart-${name}`), name).toMatch(/^(0?\.\d+|0|1)$/);
      for (const name of ["bar-radius", "line-width", "point-radius", "bar-stroke"])
        expect(read(`chart-${name}`), name).toMatch(/^\d+(?:\.\d+)?px$/);
      expect(read("chart-bar-stroke-color")).toMatch(
        /^(?:series|#[0-9a-f]{3,8}|(?:rgb|hsl|oklch|color-mix|var)\()/i,
      );
      expect(STREAM_REVEALS as readonly string[]).toContain(read("stream-reveal"));
      expect(read("stream-rate")).toMatch(
        read("stream-reveal") === "instant" ? /^\d+(?:\.\d+)?$/ : /^(?!0+$)\d+(?:\.\d+)?$/,
      );
      // A face somebody chose reaches the text and the chrome of every theme.
      const written = (name: string) =>
        [analysis.modes[mode], analysis.modes.light, base.modes.light]
          .map((values) => values.get(name as TokenName))
          .find((value) => value !== undefined);
      expect(written("--ui-font-sans")).toContain("var(--ui-font-cjk)");
      expect(written("--ui-font-ui")).toBe("var(--ui-font-sans)");
    });
  },
);

it("gives no accent id to two themes", () => {
  const all = THEME_IDS.flatMap((id) => THEME_ACCENT_PRESETS[id]);
  expect(all.length).toBe(new Set(all).size);
});

it("has a rule for every face somebody can choose, which sets that face alone", () => {
  const rules = parseCssRules(readFileSync(join(SRC_DIR, "themes/theme.css"), "utf8")).filter(
    (rule) => /data-font-(?:latin|cjk)=/.test(rule.selector),
  );
  const chosen = [
    ...FONT_LATIN_OPTIONS.map((option) => ["latin", "--ui-font-sans", option] as const),
    ...FONT_CJK_OPTIONS.map((option) => ["cjk", "--ui-font-cjk", option] as const),
  ].filter(([, , option]) => option.id !== "theme");
  for (const [kind, token, option] of chosen) {
    const rule = rules.find((r) => r.selector === `:root[data-font-${kind}="${option.id}"]`);
    expect(
      rule?.declarations.map((d) => d.name),
      option.id,
    ).toEqual([token]);
    expect(rule!.atRules).toEqual(["@layer ui-font"]);
    if (kind === "latin") expect(rule!.declarations[0]!.value).toContain("var(--ui-font-cjk)");
    if (option.id !== "system") expect(Object.keys(BUNDLED_FONT_FAMILIES)).toContain(option.label);
  }
});
