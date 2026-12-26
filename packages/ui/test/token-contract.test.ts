/**
 * The token contract (src/tokens.ts) over every theme pack (src/themes/<id>/): the base pack,
 * Frost, and every pack on the foundation alone define every name in every mode — the base rule
 * plus that mode's own, the dark rule declaring only what dark changes — a pack built on Frost
 * declares only contract names, and nothing else is a token. Each pack's manifest is held to its
 * own CSS: it is what the tables in tokens.ts and boot.ts and every picker read.
 *
 * Components read tokens by name and never ask which theme is active, so a name the base leaves
 * out does not fail loudly anywhere — the property is simply unset, the utility that reads it
 * computes to its initial value, and a surface turns transparent or a label falls back to the
 * browser's serif. The packs are parsed here and diffed against the contract so that gap is a
 * named test failure instead of a screenshot someone has to notice.
 *
 * A pack that is still the skeleton's stub (its header says `Stub:` and it declares no `--ui-*`
 * property) is reported as a skipped, named case — never as a pass. The moment a pack declares a
 * single token, the whole contract applies to it.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BUNDLED_FONT_FAMILIES,
  FONT_CJK_OPTIONS,
  FONT_LATIN_OPTIONS,
  SYSTEM_FONT,
  THEME_FONTS,
} from "../src/boot";
import {
  BUILTIN_PACKS,
  INITIAL_THEME_ID,
  STREAM_REVEALS,
  THEME_ACCENT_PRESETS,
  THEME_API,
  THEME_IDS,
  THEME_MODES,
  THEME_OWN_ACCENTS,
  TOKEN_GROUPS,
  TOKEN_NAMES,
  builtinPack,
} from "../src/tokens";
import type { ThemeId, ThemePackManifest } from "../src/tokens";
import {
  SCOPED_ROOT,
  THEMES_DIR,
  accentProblems,
  analyzeFile,
  analyzePack,
  contractProblems,
  darkRepeats,
  matchesPolicyPath,
  modeDeclarations,
  packFolders,
  parseColor,
  parseCssRules,
  readPackSources,
  resolveThemeValue,
  scanSourceRoots,
  stripCssComments,
  unscannedRoots,
} from "../src/testing";
import type { SourceFile, ThemeFileAnalysis } from "../src/testing";
import { REPO_ROOT, SRC_DIR, WEB_DIR } from "./helpers/paths";

/**
 * The design a stack's family belongs to, which is what a manifest names and a person reads:
 * "MiSans Latin" is the files of MiSans again, declared for Latin alone, so that another Chinese
 * face can stand behind it.
 */
const designFamily = (family: string) => (family === "MiSans Latin" ? "MiSans" : family);

type ThemeState =
  | {
      id: ThemeId;
      file: string;
      status: "filled";
      /** What the pack's own rules declare. */
      analysis: ThemeFileAnalysis;
      /** What the pack resolves to per mode: its own declarations over the base's. */
      values: ThemeFileAnalysis;
    }
  | { id: ThemeId; file: string; status: "pending"; reason: string };

/**
 * A pack's values as the cascade resolves them on its root: its own rules over the base's, the
 * way `ui-theme` sits over `ui-base` — so a name the pack declares in its light rule wins in dark
 * too, over the base's dark value. For the base and a complete pack, its own analysis.
 */
function resolved(analysis: ThemeFileAnalysis, base: ThemeFileAnalysis): ThemeFileAnalysis {
  const light = new Map([...base.modes.light, ...analysis.modes.light]);
  const dark = new Map([...base.modes.dark].filter(([name]) => !analysis.modes.light.has(name)));
  for (const [name, value] of analysis.modes.dark) dark.set(name, value);
  return { ...analysis, modes: { light, dark } };
}

function themeState(id: ThemeId): ThemeState {
  const file = `src/themes/${id}/`;
  const analysis = analyzePack(id);
  if (analysis.isStub) {
    return {
      id,
      file,
      status: "pending",
      reason: "still the skeleton's stub (no --ui-* declared)",
    };
  }
  const values = complete(id) ? analysis : resolved(analysis, analyzePack(INITIAL_THEME_ID));
  return { id, file, status: "filled", analysis, values };
}

/** A pack the contract holds to every name: the base itself, or one on the foundation alone. */
const complete = (id: ThemeId) => id === INITIAL_THEME_ID || builtinPack(id).base === "foundation";
const THEMES = THEME_IDS.map(themeState);
const read = (rel: string) => readFileSync(join(SRC_DIR, rel), "utf8");
/** Every rule of a pack, across its stylesheets. */
const packRules = (id: string) =>
  readPackSources(join(THEMES_DIR, id)).flatMap((source) => parseCssRules(source.css));
const PRIMER: ThemeId = "github";
const filled = (id: ThemeId) => {
  const theme = THEMES.find((entry) => entry.id === id);
  if (theme === undefined || theme.status !== "filled") throw new Error(`${id} is filled`);
  return theme.analysis;
};

describe("the pack folders", () => {
  it("serve every stylesheet through index.css in its layer, and write no layer themselves", () => {
    // The layer is the pack's place in the cascade, and an imported pack never chooses it: the
    // server serves its files in the layers the base and the packs are served in here.
    for (const id of packFolders()) {
      const layered = id === INITIAL_THEME_ID ? "ui-base" : "ui-theme";
      const sources = readPackSources(join(THEMES_DIR, id));
      const served = Object.fromEntries(
        sources.filter((source) => source.file !== "index.css").map((s) => [s.file, s.layer]),
      );
      expect(served["tokens.css"], `${id} tokens.css`).toBe(layered);
      expect(served["accents.css"], `${id} accents.css`).toBe("ui-accent");
      if ("recipes.css" in served) expect(served["recipes.css"], `${id} recipes.css`).toBe(layered);
      for (const source of sources) {
        expect(stripCssComments(source.css), `${id}/${source.file}`).not.toMatch(/@layer\b/);
      }
    }
  });

  for (const pack of BUILTIN_PACKS) {
    it(`${pack.id}: the manifest is well formed, targets this build's theme API and names what its CSS sets`, () => {
      const problems = manifestProblems(pack);
      expect(problems, `src/themes/${pack.id}/pack.json`).toEqual([]);
    });
  }
});

/**
 * Whether two spellings name one colour: within one step of 255 per channel, so a hex swatch
 * matches the `oklch()` it was converted from.
 */
const sameColor = (a: string, b: string | null) => {
  const x = parseColor(a);
  const y = b === null ? null : parseColor(b);
  return (
    x !== null &&
    y !== null &&
    Math.abs(x.r - y.r) <= 1 &&
    Math.abs(x.g - y.g) <= 1 &&
    Math.abs(x.b - y.b) <= 1 &&
    Math.abs(x.a - y.a) <= 0.01
  );
};

/** The family a font stack names first, unquoted. */
const firstFamily = (stack: string | null | undefined) =>
  (stack ?? "")
    .split(",")[0]!
    .trim()
    .replace(/^["']|["']$/g, "");

/**
 * What a manifest says that its CSS does not: the shape the registry's type promises, the theme
 * API, the swatches and the theme's own accent against the values the pack resolves to, and the
 * faces against the family each stack names first. The presets are `accentProblems`' (below).
 */
function manifestProblems(pack: ThemePackManifest): string[] {
  const problems: string[] = [];
  if (pack.api !== THEME_API)
    problems.push(`api is ${pack.api}; this build implements ${THEME_API}`);
  if (!/^[a-z][a-z0-9-]{1,31}$/.test(pack.id)) problems.push(`id ${pack.id} is not a pack id`);
  if (!pack.names.zh || !pack.names.en) problems.push("names needs zh and en");
  if (!/^\d+\.\d+\.\d+$/.test(pack.version)) problems.push(`version ${pack.version} is not semver`);
  if (pack.base !== "modern" && pack.base !== "foundation") problems.push(`base is ${pack.base}`);
  if (pack.modes.join(",") !== THEME_MODES.join(",")) problems.push(`modes are ${pack.modes}`);
  const id = pack.id as ThemeId;
  const base = analyzePack(INITIAL_THEME_ID);
  const theme = analyzePack(id);
  for (const mode of THEME_MODES) {
    const swatch = pack.swatches[mode];
    for (const [part, token] of [
      ["canvas", "--ui-canvas"],
      ["ink", "--ui-fg"],
      ["accent", "--ui-accent"],
    ] as const) {
      const value = resolveThemeValue(token, mode, theme, base);
      if (!/^#[0-9a-f]{6}$/.test(swatch[part]) || !sameColor(swatch[part], value)) {
        problems.push(`swatches.${mode}.${part} ${swatch[part]} is not ${token} (${value})`);
      }
    }
    if (!/^#[0-9a-f]{6}$/.test(pack.accent.own[mode])) {
      problems.push(`accent.own.${mode} ${pack.accent.own[mode]} is not a hex colour`);
    }
  }
  for (const [role, token] of [
    ["sans", "--ui-font-sans"],
    ["ui", "--ui-font-ui"],
    ["mono", "--ui-font-mono"],
    ["cjk", "--ui-font-cjk"],
    ["display", "--ui-font-display"],
  ] as const) {
    const first = designFamily(firstFamily(resolveThemeValue(token, "light", theme, base)));
    if (pack.fonts[role] !== first) {
      problems.push(`fonts.${role} is ${pack.fonts[role]}; ${token} names ${first} first`);
    }
  }
  return problems;
}

describe("a theme inside an element", () => {
  // Settings draws a small picture of each theme in that theme's own values, on a page that wears
  // another: a value rule on the page's root alone would leave the picture in the page's colours.
  it.each(packFolders())("%s: every rule that sets tokens also holds in a scope", (id) => {
    const onRootOnly = readPackSources(join(THEMES_DIR, id)).flatMap(({ file, css }) =>
      parseCssRules(css)
        .filter((rule) => rule.declarations.some(({ name }) => name.startsWith("--ui-")))
        .filter((rule) => !rule.selector.startsWith(SCOPED_ROOT))
        .map((rule) => `${file} line ${rule.line}: ${rule.selector}`),
    );
    expect(onRootOnly).toEqual([]);
  });
});

describe("the contract itself", () => {
  it("lists each name once, every one a --ui-* custom property", () => {
    expect(TOKEN_NAMES.length).toBeGreaterThan(0);
    expect(new Set(TOKEN_NAMES).size).toBe(TOKEN_NAMES.length);
    expect(TOKEN_NAMES.filter((name) => !/^--ui-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name))).toEqual([]);
  });

  it("flattens its groups in order, with no empty group", () => {
    expect(TOKEN_GROUPS.flatMap((group) => group.names)).toEqual(TOKEN_NAMES);
    expect(TOKEN_GROUPS.map((group) => group.names.length).filter((n: number) => n === 0)).toEqual(
      [],
    );
    expect(new Set(TOKEN_GROUPS.map((group) => group.id)).size).toBe(TOKEN_GROUPS.length);
  });
});

describe("theme packs", () => {
  it("include the base, complete in both modes: a name it leaves out is unset in every pack", () => {
    // Skipping a stub is for themes still being written; the base is every pack's fallback, so
    // a hole in it is a hole in every pack that leaves the name to it.
    const base = filled(INITIAL_THEME_ID);
    for (const mode of THEME_MODES) {
      expect(contractProblems(base, mode), `Frost (${mode})`).toEqual([]);
    }
  });

  for (const theme of THEMES) {
    if (theme.status === "pending") {
      it.skip(`${theme.file} — PENDING, contract not checked: ${theme.reason}`, () => {});
      continue;
    }
    const { analysis } = theme;
    const whole = complete(theme.id);
    const layer = theme.id === INITIAL_THEME_ID ? "ui-base" : "ui-theme";

    describe(theme.file, () => {
      it(`declares its tokens in the two canonical rules, served in @layer ${layer}, once each`, () => {
        expect(analysis.structure).toEqual([]);
      });

      for (const mode of THEME_MODES) {
        const rules = mode === "light" ? "the base rule" : "the base rule plus the dark rule";
        const scope = whole ? "every contract name" : "contract names only";
        it(`defines ${scope} in ${mode} mode (${rules}), and nothing outside the contract`, () => {
          expect(
            contractProblems(analysis, mode, { complete: whole }),
            `${theme.file} (${mode}: ${rules}) must declare ${whole ? "exactly" : "only"} the names in tokens.ts`,
          ).toEqual([]);
        });
      }

      it("declares in its dark rule only what dark changes", () => {
        // `:root.dark` also matches the base rule, so a dark declaration equal to the base one is a
        // second copy of that value: the mode-independent groups (shape, type, density, motion,
        // icons) live once, in the base rule (user decision, 2026-09-18).
        expect(
          darkRepeats(analysis),
          `${theme.file}: the dark rule repeats these base values — drop them from it`,
        ).toEqual([]);
      });

      it("declares the accent presets its manifest lists, each setting accent names only", () => {
        // A preset is the one rule outside the canonical two that may set a token: the accent
        // names, on the theme's own root, in `@layer ui-accent`; a dark rule lifts what dark
        // changes. The ids and their order are the picker's, so the manifest and the CSS agree.
        expect(
          accentProblems(analysis, builtinPack(theme.id).accent.presets, filled(INITIAL_THEME_ID)),
        ).toEqual([]);
      });
    });
  }
});

describe("the accent presets, per theme (2026-09-19)", () => {
  // Each theme lists its own presets and values (user decision): Primer the five ids and values
  // the Web App has always had, so it moves no pixel; Frost its former forest green and warm,
  // muted hues; Console its former orange and terminal hues. A theme's rules match only its own
  // root, so a stored preset another theme lists paints nothing under it and comes back when
  // that theme returns. Each Primer preset's tint (2026-10-19) is the one mixed value: its own
  // accent into the page at its wash's 12 %, which a dark lift carries along.
  const PRIMER_PRESET_TINT = "color-mix(in srgb, var(--ui-accent) 12%, var(--ui-canvas))";
  const PRIMER_TODAY: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    blue: {
      "--ui-accent": "#2563eb",
      "--ui-accent-hover": "#1d4ed8",
      "--ui-accent-active": "#1e40af",
      "--ui-accent-fg": "#ffffff",
      "--ui-accent-muted": "rgb(37 99 235 / 0.12)",
      "--ui-accent-tint": PRIMER_PRESET_TINT,
      "--ui-accent-line": "rgb(37 99 235 / 0.5)",
    },
    green: {
      "--ui-accent": "#15803d",
      "--ui-accent-hover": "#166534",
      "--ui-accent-active": "#14532d",
      "--ui-accent-fg": "#ffffff",
      "--ui-accent-muted": "rgb(21 128 61 / 0.12)",
      "--ui-accent-tint": PRIMER_PRESET_TINT,
      "--ui-accent-line": "rgb(21 128 61 / 0.5)",
    },
    violet: {
      "--ui-accent": "#7c3aed",
      "--ui-accent-hover": "#6d28d9",
      "--ui-accent-active": "#5b21b6",
      "--ui-accent-fg": "#ffffff",
      "--ui-accent-muted": "rgb(124 58 237 / 0.12)",
      "--ui-accent-tint": PRIMER_PRESET_TINT,
      "--ui-accent-line": "rgb(124 58 237 / 0.5)",
    },
    rose: {
      "--ui-accent": "#be123c",
      "--ui-accent-hover": "#9f1239",
      "--ui-accent-active": "#881337",
      "--ui-accent-fg": "#ffffff",
      "--ui-accent-muted": "rgb(190 18 60 / 0.12)",
      "--ui-accent-tint": PRIMER_PRESET_TINT,
      "--ui-accent-line": "rgb(190 18 60 / 0.5)",
    },
    amber: {
      "--ui-accent": "#b45309",
      "--ui-accent-hover": "#92400e",
      "--ui-accent-active": "#78350f",
      "--ui-accent-fg": "#ffffff",
      "--ui-accent-muted": "rgb(180 83 9 / 0.12)",
      "--ui-accent-tint": PRIMER_PRESET_TINT,
      "--ui-accent-line": "rgb(180 83 9 / 0.5)",
    },
  };

  /**
   * The one dark lift Primer carries (2026-09-29): rose-700 was a 3:1 mark only on the old
   * pure-black dark; on the lifted surfaces dark takes rose-600, with the 700 / 800 steps as
   * hover and active and the same white label. Light stays byte for byte.
   */
  const PRIMER_DARK_LIFTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    rose: {
      "--ui-accent": "#e11d48",
      "--ui-accent-hover": "#be123c",
      "--ui-accent-active": "#9f1239",
      "--ui-accent-muted": "rgb(225 29 72 / 0.12)",
      "--ui-accent-line": "rgb(225 29 72 / 0.5)",
    },
  };

  it("keeps Primer's five ids and light values byte for byte, and lifts only rose in dark", () => {
    const primer = THEMES.find((theme) => theme.id === PRIMER);
    if (primer === undefined || primer.status !== "filled") throw new Error("Primer is filled");
    expect([...THEME_ACCENT_PRESETS.github]).toEqual(Object.keys(PRIMER_TODAY));
    for (const [id, values] of Object.entries(PRIMER_TODAY)) {
      const rules = primer.analysis.accents.get(id);
      expect(rules, id).toBeDefined();
      expect(Object.fromEntries(rules!.light), id).toEqual(values);
      expect(Object.fromEntries(rules!.dark), `${id} in dark`).toEqual(PRIMER_DARK_LIFTS[id] ?? {});
    }
  });

  it("gives every theme its own list, with no id shared between two themes", () => {
    const all = THEME_IDS.flatMap((id) => THEME_ACCENT_PRESETS[id]);
    expect(all.length).toBe(new Set(all).size);
  });

  it("spells each theme's own accent (the neutral choice) in tokens.ts as the CSS does", () => {
    for (const theme of THEMES) {
      if (theme.status !== "filled") continue;
      for (const mode of THEME_MODES) {
        expect(theme.values.modes[mode].get("--ui-accent"), `${theme.id} ${mode}`).toBe(
          THEME_OWN_ACCENTS[theme.id][mode],
        );
      }
    }
  });

  it("no longer lives in theme.css", () => {
    const presets = parseCssRules(read("theme.css")).filter((rule) =>
      /data-accent=/.test(rule.selector),
    );
    expect(presets.map((rule) => `${rule.line}: ${rule.selector}`)).toEqual([]);
  });

  it("is one value per mode in Frost and Console: the family derives from --ui-accent", () => {
    // The owner asked for less redundancy in the switching code (2026-09-29): a preset no longer
    // restates hover, active, wash and line — the theme derives them — and keeps the theme's
    // label ink for the mode. Primer's presets stay literal (the check above pins them).
    for (const theme of THEMES) {
      if (theme.status !== "filled" || theme.id === PRIMER) continue;
      for (const [id, rules] of theme.analysis.accents) {
        expect([...rules.light.keys()], `${theme.id} ${id} light`).toEqual(["--ui-accent"]);
        // A dark rule lifts the accent and nothing else; a preset that holds across modes
        // (Console's orange takes black ink in dark) has none.
        expect(["", "--ui-accent"], `${theme.id} ${id} dark`).toContain(
          [...rules.dark.keys()].join(","),
        );
      }
      for (const mode of THEME_MODES) {
        const values = theme.values.modes[mode];
        for (const name of [
          "--ui-accent-hover",
          "--ui-accent-active",
          "--ui-accent-muted",
          "--ui-accent-line",
        ]) {
          expect(values.get(name), `${theme.id} ${mode} ${name}`).toMatch(/var\(--ui-accent\)/);
        }
      }
    }
  });
});

describe("the de-slop revision of the contract (K-redesign §2.5)", () => {
  it("adds the control radius and the outer rhythm steps, and drops the glass highlight", () => {
    // 186 names in W0, less the inset glow line glass drew, plus three: 188 (the count itself is
    // held by the theme-identities revision below, which added to it).
    for (const name of ["--ui-radius-control", "--ui-stack-0", "--ui-stack-4"]) {
      expect(TOKEN_NAMES).toContain(name);
    }
    expect(TOKEN_NAMES.includes("--ui-glass-highlight" as never)).toBe(false);
  });

  it("has no second name for the neutral fill's label", () => {
    // `--ui-fg-on-emphasis` said what `--ui-tone-neutral-emphasis-fg` says (user decision,
    // 2026-09-18); a component labelling the neutral emphasis fill reads the tone token.
    expect(TOKEN_NAMES.includes("--ui-fg-on-emphasis" as never)).toBe(false);
    expect(TOKEN_NAMES).toContain("--ui-tone-neutral-emphasis-fg");
  });

  it("bridges the control radius, so a pressable control reads it as rounded-control", () => {
    // `@theme inline { … }` is a block with no selector, which the CSS reader does not file, so the
    // bridge line is matched in the comment-stripped sheet.
    const sheet = stripCssComments(readFileSync(join(SRC_DIR, "theme.css"), "utf8"));
    expect(sheet).toMatch(/@theme inline\s*\{[^}]*--radius-control:\s*var\(--ui-radius-control\);/);
  });
});

describe("the theme-identities revision of the contract (2026-09-19)", () => {
  // Nothing about size is shared between themes any more: each sets its own space unit, its own
  // rungs and its own control padding, and the chrome and reading faces are two names. The
  // presence / reveal / layout motion reads tokens of its own, and the app window has a hook with
  // tokens behind it. 188 + 1 (the space unit) + 1 (the chrome face) + 9 (the shell) + 11 (motion)
  // = 210; the structure revision below adds 5 more. The shell group is 7 since 2026-10-11, when
  // the field's two washes left with Frost's gradient sidebar: the field is one flat colour.
  it("adds the space unit, the chrome face, the shell group and the motion names", () => {
    for (const name of [
      "--ui-space-unit",
      "--ui-font-ui",
      "--ui-shell-field",
      "--ui-shell-nav-bg",
      "--ui-shell-main-bg",
      "--ui-shell-line",
      "--ui-shell-gap",
      "--ui-shell-radius",
      "--ui-shell-shadow",
      "--ui-dur-enter",
      "--ui-dur-exit",
      "--ui-ease-enter",
      "--ui-ease-exit",
      "--ui-enter-shift",
      "--ui-enter-scale",
      "--ui-enter-blur",
      "--ui-dur-reveal",
      "--ui-reveal-blur",
      "--ui-dur-layout",
      "--ui-ease-layout",
    ]) {
      expect(TOKEN_NAMES).toContain(name);
    }
    expect(TOKEN_GROUPS.find((group) => group.id === "shell")?.names.length).toBe(9);
    // 215, plus the integration round's four (the emphasis ink and the switch's three), plus
    // the chart round's nine (two more series, the reference line, six geometry names), plus
    // the bar outline's three, plus the knob's hairline edge (2026-09-30), plus the update
    // mark's fill (W1, the same day), plus the streaming pair (the same day), plus the neutral
    // fill of bubbles and chips (W6, the same day), plus the icon sets' duotone opacity and
    // nine glyph hues and Console's one-tag badge trio (ring, weight, md padding; 2026-10-01),
    // plus the badge's size and line-height (2026-10-02), less the field's two washes
    // (2026-10-11), plus the accent's tint under the person's own words (2026-10-19), plus a
    // link-style control's line at rest (2026-10-26) and the page's duration, enter and exit motion (2026-11-19),
    // plus the app tile's ink and two shadows, its palette's six two-stop tiles and the five
    // inks of a mark on a light tile (2026-12-08), less the ink, the tiles and the inks again
    // when an app icon's colours became its own rather than the theme's (2026-12-09), plus the
    // plate a site's icon stands on in the browser's start page (2026-12-11), plus the Agent
    // cursor's ink, edge and two shadows (2026-12-11), plus the Fluent 2 shadow ramp's ambient
    // and key colours (2026-12-15), plus the navigation column's fill over the desktop window's
    // own material (2026-12-21), and the muted ink while that material is on (2026-12-22).
    expect(TOKEN_NAMES.length).toBe(265);
  });

  it("adds the structure group behind the tree and field hooks (round 2)", () => {
    // A host indents a tree row by the inset and the indent per level, so a theme's connector
    // rules land on the columns the host used; a field's label column and gap are the theme's.
    // 210 + 5 = 215.
    const structure = TOKEN_GROUPS.find((group) => group.id === "structure");
    expect(structure?.names).toEqual([
      "--ui-tree-inset",
      "--ui-tree-indent",
      "--ui-tree-guide",
      "--ui-field-label-w",
      "--ui-field-gap",
    ]);
    const primer = THEMES.find((theme) => theme.id === PRIMER);
    if (primer === undefined || primer.status !== "filled") throw new Error("Primer is filled");
    // Today's file tree: a 0.5rem inset and 0.875rem per level.
    expect(primer.analysis.modes.light.get("--ui-tree-inset")).toBe("0.5rem");
    expect(primer.analysis.modes.light.get("--ui-tree-indent")).toBe("0.875rem");
  });

  it("bridges the space unit, the chrome face and the body rung to Tailwind and body", () => {
    // With `--spacing` inlined, every `h-8` / `px-2` / `gap-3` / `size-4` / `w-64` a component
    // spells computes from the theme's unit; with `--text-sm` inlined, its size and line-height are
    // the theme's body rung. The chrome face reaches everything through `body`, and a reading
    // surface opts into `font-sans`.
    const sheet = stripCssComments(readFileSync(join(SRC_DIR, "theme.css"), "utf8"));
    const bridge = /@theme inline\s*\{([^}]*)\}/.exec(sheet)?.[1] ?? "";
    expect(bridge).toMatch(/--spacing:\s*var\(--ui-space-unit\);/);
    expect(bridge).toMatch(/--font-ui:\s*var\(--ui-font-ui\);/);
    expect(bridge).toMatch(/--font-sans:\s*var\(--ui-font-sans\);/);
    expect(bridge).toMatch(/--text-sm:\s*var\(--ui-text-body-size\);/);
    expect(bridge).toMatch(/--text-sm--line-height:\s*var\(--ui-text-body-lh\);/);
    expect(bridge).toMatch(/--text-xs:\s*var\(--ui-text-small-size\);/);
    expect(sheet).toMatch(/\bbody\s*\{[^}]*font-family:\s*var\(--ui-font-ui\);/);
  });

  it("keeps Primer at today's rendering: Tailwind's stock unit and rungs, one face, a flat field", () => {
    const primer = THEMES.find((theme) => theme.id === PRIMER);
    if (primer === undefined || primer.status !== "filled") throw new Error("Primer is filled");
    const light = primer.analysis.modes.light;
    expect(light.get("--ui-space-unit")).toBe("0.25rem");
    expect(light.get("--ui-text-body-size")).toBe("0.875rem");
    expect(light.get("--ui-text-body-lh")).toBe("calc(1.25 / 0.875)");
    expect(light.get("--ui-text-small-size")).toBe("0.75rem");
    expect(light.get("--ui-text-small-lh")).toBe("calc(1 / 0.75)");
    expect(light.get("--ui-font-ui")).toBe("var(--ui-font-sans)");
    // The field is the window chrome since the Fluent 2 elevation round (2026-12-15): one flat
    // grey under the canvas, with the sidebar clear over it; darker since 2026-12-23, so that the
    // sidebar's current row lights up on it.
    expect(light.get("--ui-shell-field")).toBe("#dfe2e6");
    expect(light.get("--ui-shell-nav-bg")).toBe("transparent");
    expect(light.get("--ui-shell-gap")).toBe("0px");
    expect(light.get("--ui-shell-radius")).toBe("0px");
    expect(light.get("--ui-enter-scale")).toBe("1");
    expect(light.get("--ui-enter-blur")).toBe("0px");
  });

  it("gives the presence rules a token for every motion property they animate", () => {
    // The rules in theme.css read only tokens for what moves: a theme that wants no motion sets
    // zeros, one that wants steps sets a `steps()` easing. A rule that spelled a literal duration
    // or shift would move the same way in every theme.
    const sheet = stripCssComments(readFileSync(join(SRC_DIR, "theme.css"), "utf8"));
    const presence = /\[data-presence="enter"\]\s*\{([^}]*)\}/.exec(sheet)?.[1] ?? "";
    expect(presence).toMatch(/var\(--ui-dur-enter\)\s+var\(--ui-ease-enter\)/);
    const layout = /\[data-layout-motion\]\s*\{([^}]*)\}/.exec(sheet)?.[1] ?? "";
    expect(layout).toMatch(/transition-duration:\s*var\(--ui-dur-layout\)/);
    expect(layout).toMatch(/transition-timing-function:\s*var\(--ui-ease-layout\)/);
    const reveal = /^ *\[data-reveal\](?::not\([^{]*\))?\s*\{([^}]*)\}/m.exec(sheet)?.[1] ?? "";
    expect(reveal).toMatch(/var\(--ui-dur-reveal\)/);
    const animated = [
      "--ui-enter-shift",
      "--ui-enter-scale",
      "--ui-enter-blur",
      "--ui-reveal-blur",
    ];
    for (const name of animated) {
      expect(sheet, `${name} is read by a keyframe`).toContain(`var(${name})`);
    }
    // Everything stops under the gallery's switch and the system preference.
    expect(sheet).toMatch(
      /:root\[data-motion="reduced"\]\s*:is\(\[data-presence\],\s*\[data-backdrop\],\s*\[data-reveal\],\s*\.ui-live\)\s*\{\s*animation:\s*none;/,
    );
    expect(sheet).toMatch(/@media \(prefers-reduced-motion: reduce\)/);
  });
});

describe("the integration revision of the contract (2026-09-29)", () => {
  // The calm dark needs a second ink for headings; the switch needs its track and knobs named
  // so a knob can be held to 3:1 against its track; the user's font pairing needs every sans
  // stack to read the CJK face, and a layer of its own so a chosen face beats the theme's rules.
  it("adds the emphasis ink and the switch group", () => {
    expect(TOKEN_GROUPS.find((group) => group.id === "color-text")?.names).toContain(
      "--ui-fg-emphasis",
    );
    expect(TOKEN_GROUPS.find((group) => group.id === "controls")?.names).toEqual([
      "--ui-switch-track",
      "--ui-switch-knob",
      "--ui-switch-knob-on",
      "--ui-switch-knob-line",
    ]);
    for (const theme of THEMES) {
      if (theme.status !== "filled") continue;
      const light = theme.values.modes.light;
      // In light the emphasis ink is the body ink; the on-knob follows the accent's label.
      expect(light.get("--ui-fg-emphasis"), theme.id).toBe("var(--ui-fg)");
      expect(light.get("--ui-switch-knob-on"), theme.id).toBe("var(--ui-accent-fg)");
    }
  });

  it("keeps Primer's light ink, lines and switch on today's rungs, reads in the platform's faces, and moves only its dark", () => {
    const primer = THEMES.find((theme) => theme.id === PRIMER);
    if (primer === undefined || primer.status !== "filled") throw new Error("Primer is filled");
    const light = primer.analysis.modes.light;
    // The rungs are the ones the app always drew, on Tailwind's stock gray bridge, but for two that
    // moved with the page, now a step under white (2026-12-23): the muted surface takes the next
    // rung, to keep its step from the page, and the muted ink a trace less light, to read on it.
    const rungs: Readonly<Record<string, string>> = {
      "--ui-surface-muted": "var(--color-gray-100)",
      "--ui-fg": "var(--color-gray-900)",
      "--ui-fg-muted": "oklch(54% 0.027 264.364)",
      "--ui-fg-subtle": "var(--color-gray-400)",
      "--ui-line": "var(--color-gray-200)",
      "--ui-line-muted": "var(--color-gray-100)",
      "--ui-line-emphasis": "var(--color-gray-300)",
      "--ui-switch-track": "var(--color-gray-200)",
    };
    for (const [name, value] of Object.entries(rungs)) expect(light.get(name), name).toBe(value);
    expect(light.get("--ui-switch-knob")).toBe("#ffffff");
    // The faces are the platform's, as v0.2.13 set them (the W1a move to Mona Sans and Noto was
    // withdrawn on 2026-10-02): the sans stack reads the CJK face, and that face leads with a
    // system CJK family, not a bundled one.
    expect(light.get("--ui-font-sans")).toContain("var(--ui-font-cjk)");
    const firstCjk = (light.get("--ui-font-cjk") ?? "")
      .split(",")[0]!
      .trim()
      .replace(/^["']|["']$/g, "");
    expect(firstCjk).not.toBe("");
    expect(Object.values(BUNDLED_FONT_FAMILIES) as readonly string[]).not.toContain(firstCjk);
    // Dark lifts off pure black and calms the body ink: the ramp, not the app's #000.
    const dark = primer.analysis.modes.dark;
    expect(dark.get("--color-gray-950")).not.toBe("#000000");
    expect(dark.get("--color-gray-100")).not.toBe(light.get("--color-gray-100"));
  });

  it("resolves the font pairing in theme.css's ui-font layer, for every face the lists offer", () => {
    // Every chosen face has a rule; a Latin choice sets the reading sans (and keeps the CJK face
    // in its stack), a CJK choice sets the CJK face; no pairing rule touches the mono or the
    // chrome face directly — the chrome reaches a choice through the sans it reads.
    const rules = parseCssRules(read("theme.css")).filter((rule) =>
      /data-font-(?:latin|cjk)=/.test(rule.selector),
    );
    const byAttribute = (attr: string, id: string) =>
      rules.find((rule) => rule.selector === `:root[data-font-${attr}="${id}"]`);
    for (const option of FONT_LATIN_OPTIONS) {
      if (option.id === "theme") continue;
      const rule = byAttribute("latin", option.id);
      expect(rule, `data-font-latin="${option.id}"`).toBeDefined();
      expect(rule!.declarations.map((d) => d.name)).toEqual(["--ui-font-sans"]);
      expect(rule!.declarations[0]!.value).toContain("var(--ui-font-cjk)");
    }
    for (const option of FONT_CJK_OPTIONS) {
      if (option.id === "theme") continue;
      const rule = byAttribute("cjk", option.id);
      expect(rule, `data-font-cjk="${option.id}"`).toBeDefined();
      expect(rule!.declarations.map((d) => d.name)).toEqual(["--ui-font-cjk"]);
    }
    for (const rule of rules) {
      expect(rule.atRules, rule.selector).toEqual(["@layer ui-font"]);
      expect(rule.declarations.map((d) => d.name)).not.toContain("--ui-font-mono");
      expect(rule.declarations.map((d) => d.name)).not.toContain("--ui-font-ui");
    }
    // A chosen face reaches every theme: each sans stack reads the CJK face, and the chrome
    // face is the sans in every theme — Console's too, since it left its mono chrome
    // (2026-09-30) — so a chosen Latin face reaches the chrome as well as the reading text.
    for (const theme of THEMES) {
      if (theme.status !== "filled") continue;
      for (const mode of THEME_MODES) {
        const values = new Map([...theme.values.modes.light, ...theme.values.modes[mode]]);
        expect(values.get("--ui-font-sans"), `${theme.id} ${mode}`).toContain("var(--ui-font-cjk)");
        expect(values.get("--ui-font-ui"), `${theme.id} ${mode}`).toBe("var(--ui-font-sans)");
      }
    }
  });

  it("leaves the eyebrow rung to theme.css: a pack's eyebrow adds only its ink", () => {
    // The three eyebrow recipes were one recipe reading the h6 rung; a theme adds only its ink.
    for (const id of THEME_IDS) {
      const own = packRules(id).filter((rule) => /\.ui-eyebrow\b/.test(rule.selector));
      for (const rule of own) {
        expect(
          rule.declarations.map((d) => d.name),
          `${id}: ${rule.selector}`,
        ).toEqual(["color"]);
      }
    }
  });
});

describe("the update mark (W1, 2026-09-30)", () => {
  // The update dot says "something new down this path", which is not a tone's judgement, so it
  // has a colour of its own. It never carries the meaning alone — its anchor names what is new —
  // so no contrast floor applies: every theme and mode declares a value, and that is the check.
  it("is a group of its own, bridged to bg-mark-new", () => {
    expect(TOKEN_GROUPS.find((group) => group.id === "color-marks")?.names).toEqual([
      "--ui-mark-new",
    ]);
    const sheet = stripCssComments(readFileSync(join(SRC_DIR, "theme.css"), "utf8"));
    expect(sheet).toMatch(/@theme inline\s*\{[^}]*--color-mark-new:\s*var\(--ui-mark-new\);/);
  });

  it("is declared by every theme in both modes", () => {
    for (const theme of THEMES) {
      if (theme.status !== "filled") continue;
      for (const mode of THEME_MODES) {
        const value = modeDeclarations(theme.values, mode).get("--ui-mark-new");
        expect(value, `${theme.id} ${mode}`).toBeTruthy();
      }
    }
  });

  it("keeps Primer's pale notification red, one value in both modes", () => {
    const primer = THEMES.find((theme) => theme.id === PRIMER);
    if (primer === undefined || primer.status !== "filled") throw new Error("Primer is filled");
    expect(primer.analysis.modes.light.get("--ui-mark-new")).toBe("oklch(70.4% 0.191 22.216)");
    expect(primer.analysis.modes.dark.has("--ui-mark-new")).toBe(false);
  });
});

describe("the chart style tokens (round 7)", () => {
  // A chart draws with tokens the app reads once per theme: the palette in fixed roles, a
  // reference line, and the geometry. Primer's are today's charts; a curve is one of the three
  // keywords the app knows, and the geometry is written in the units the app parses.
  const chart = TOKEN_GROUPS.find((group) => group.id === "chart");

  it("names the eight series, the reference line and the six geometry values", () => {
    expect(chart?.names).toEqual([
      "--ui-chart-1",
      "--ui-chart-2",
      "--ui-chart-3",
      "--ui-chart-4",
      "--ui-chart-5",
      "--ui-chart-6",
      "--ui-chart-7",
      "--ui-chart-8",
      "--ui-chart-ref",
      "--ui-chart-cache-read",
      "--ui-chart-cache-write",
      "--ui-chart-output",
      "--ui-chart-grid",
      "--ui-chart-axis",
      "--ui-chart-bar-fill",
      "--ui-chart-bar-radius",
      "--ui-chart-line-width",
      "--ui-chart-point-radius",
      "--ui-chart-curve",
      "--ui-chart-area-opacity",
      "--ui-chart-bar-stroke",
      "--ui-chart-bar-stroke-color",
      "--ui-chart-bar-opacity",
    ]);
  });

  it("keeps Primer at today's geometry, and its palette at the steps that read on white", () => {
    // A Primer change of the theme work (2026-09-30): amber, sky, emerald, teal and orange
    // move from their 500 steps (2.2–2.9:1 on white) to the 600 steps the app's dark series
    // already used; violet, rose and fuchsia clear 3:1 at 500 and stay.
    const primer = THEMES.find((theme) => theme.id === PRIMER);
    if (primer === undefined || primer.status !== "filled") throw new Error("Primer is filled");
    const light = primer.analysis.modes.light;
    expect(light.get("--ui-chart-1")).toBe("oklch(60.6% 0.25 292.717)"); // violet-500
    expect(light.get("--ui-chart-2")).toBe("oklch(66.6% 0.179 58.318)"); // amber-600
    expect(light.get("--ui-chart-3")).toBe("oklch(58.8% 0.158 241.966)"); // sky-600
    expect(light.get("--ui-chart-4")).toBe("oklch(64.5% 0.246 16.439)"); // rose-500
    expect(light.get("--ui-chart-5")).toBe("oklch(59.6% 0.145 163.225)"); // emerald-600
    expect(light.get("--ui-chart-6")).toBe("oklch(66.7% 0.295 322.15)"); // fuchsia-500
    expect(light.get("--ui-chart-7")).toBe("oklch(60% 0.118 184.704)"); // teal-600
    expect(light.get("--ui-chart-8")).toBe("oklch(64.6% 0.222 41.116)"); // orange-600
    expect(light.get("--ui-chart-ref")).toBe("var(--ui-chart-2)");
    expect(light.get("--ui-chart-bar-fill")).toBe("0.6");
    expect(light.get("--ui-chart-bar-radius")).toBe("0px");
    expect(light.get("--ui-chart-line-width")).toBe("2px");
    expect(light.get("--ui-chart-point-radius")).toBe("2.5px");
    expect(light.get("--ui-chart-curve")).toBe("linear");
    expect(light.get("--ui-chart-area-opacity")).toBe("0.1");
    // No outline and a solid fill: the bar as the app has always drawn it.
    expect(light.get("--ui-chart-bar-stroke")).toBe("0px");
    expect(light.get("--ui-chart-bar-stroke-color")).toBe("series");
    expect(light.get("--ui-chart-bar-opacity")).toBe("1");
    // Dark restates only what still differs from light: the timeline's emerald-400 work phase
    // and fuchsia-600.
    const dark = primer.analysis.modes.dark;
    expect(dark.get("--ui-chart-5")).toBe("oklch(76.5% 0.177 163.223)"); // emerald-400
    expect(dark.get("--ui-chart-6")).toBe("oklch(59.1% 0.293 322.896)"); // fuchsia-600
  });

  it("writes the geometry in the units the app parses, and a curve the app knows", () => {
    for (const theme of THEMES) {
      if (theme.status !== "filled") continue;
      for (const mode of THEME_MODES) {
        const values = new Map([...theme.values.modes.light, ...theme.values.modes[mode]]);
        const at = `${theme.id} ${mode}`;
        expect(values.get("--ui-chart-curve"), at).toMatch(/^(?:linear|smooth|step)$/);
        for (const name of [
          "--ui-chart-bar-fill",
          "--ui-chart-area-opacity",
          "--ui-chart-bar-opacity",
        ]) {
          expect(Number(values.get(name)), `${at} ${name}`).toBeGreaterThanOrEqual(0);
          expect(Number(values.get(name)), `${at} ${name}`).toBeLessThanOrEqual(1);
        }
        for (const name of [
          "--ui-chart-bar-radius",
          "--ui-chart-line-width",
          "--ui-chart-point-radius",
          "--ui-chart-bar-stroke",
        ]) {
          expect(values.get(name), `${at} ${name}`).toMatch(/^\d+(?:\.\d+)?px$/);
        }
        // The outline's colour is the exact keyword for the bar's own series colour, or a
        // colour the app can use as one.
        expect(values.get("--ui-chart-bar-stroke-color"), `${at} bar-stroke-color`).toMatch(
          /^(?:series|#[0-9a-f]{3,8}|(?:rgb|hsl|oklch|color-mix|var)\()/i,
        );
      }
    }
  });

  it("differs between the base and the packs on the foundation in geometry, not only in colour", () => {
    // A pack built on Frost may keep Frost's way of drawing a chart (Doodle does); the ones that
    // draw their own each draw it differently.
    const geometry = (id: ThemeId) => {
      const theme = THEMES.find((entry) => entry.id === id);
      if (theme === undefined || theme.status !== "filled" || !complete(id)) return null;
      const light = theme.analysis.modes.light;
      return ["bar-fill", "bar-radius", "line-width", "curve"]
        .map((part) => light.get(`--ui-chart-${part}`))
        .join(" ");
    };
    const all = THEME_IDS.map(geometry).filter((value) => value !== null);
    expect(new Set(all).size).toBe(all.length);
  });
});

describe("the streaming tokens (2026-09-30)", () => {
  // A reply that is still arriving is paced by the app from two tokens it reads once per theme:
  // the reveal, one of the exact keywords it knows, and the rate in characters per second, a
  // plain number it can parse (0 only where nothing is paced). Neither varies by mode.
  const stream = TOKEN_GROUPS.find((group) => group.id === "stream");

  it("names the reveal and its rate", () => {
    expect(stream?.names).toEqual(["--ui-stream-reveal", "--ui-stream-rate"]);
    expect([...STREAM_REVEALS]).toEqual(["instant", "fade", "typewriter"]);
  });

  it("gives every theme and mode a keyword the app knows and a rate it can parse", () => {
    for (const theme of THEMES) {
      if (theme.status !== "filled") continue;
      for (const mode of THEME_MODES) {
        const values = new Map([...theme.values.modes.light, ...theme.values.modes[mode]]);
        const at = `${theme.id} ${mode}`;
        const reveal = values.get("--ui-stream-reveal");
        const rate = values.get("--ui-stream-rate") ?? "";
        expect(STREAM_REVEALS as readonly string[], `${at} --ui-stream-reveal`).toContain(reveal);
        expect(rate, `${at} --ui-stream-rate is a plain number`).toMatch(/^\d+(?:\.\d+)?$/);
        if (reveal !== "instant") {
          expect(Number(rate), `${at} a paced reveal needs a rate`).toBeGreaterThan(0);
        }
      }
      // One value for both modes: the dark rule leaves the pair to the base rule.
      expect(theme.analysis.modes.dark.has("--ui-stream-reveal"), theme.id).toBe(false);
      expect(theme.analysis.modes.dark.has("--ui-stream-rate"), theme.id).toBe(false);
    }
  });
});

describe("the themes' own faces (round 6)", () => {
  // THEME_FONTS is what the Fonts page states as a theme's defaults; it must be what the theme
  // file's stacks name first — a bundled family by its declared name, or, for `System`, a stack
  // that names no bundled family at all. The pairing options name faces by the same names.
  const bundled = new Set<string>(Object.values(BUNDLED_FONT_FAMILIES));
  const firstFamily = (stack: string | undefined) =>
    (stack ?? "")
      .split(",")[0]!
      .trim()
      .replace(/^["']|["']$/g, "");
  const STACKS = { latin: "--ui-font-sans", cjk: "--ui-font-cjk", mono: "--ui-font-mono" } as const;

  it("names, for every theme, the family each stack puts first", () => {
    for (const theme of THEMES) {
      if (theme.status !== "filled") continue;
      for (const [role, token] of Object.entries(STACKS)) {
        const name = THEME_FONTS[theme.id][role as keyof typeof STACKS];
        const first = designFamily(firstFamily(theme.values.modes.light.get(token)));
        if (name === SYSTEM_FONT) {
          expect(bundled.has(first), `${theme.id} ${role}: ${first} is a bundled face`).toBe(false);
        } else {
          expect(first, `${theme.id} ${role}`).toBe(BUNDLED_FONT_FAMILIES[name]);
        }
      }
    }
  });

  it("draws MiSans Latin from the files of MiSans, and from no others", () => {
    const faces = [...read("fonts/misans/misans.css").matchAll(/@font-face\s*\{([^}]*)\}/g)].map(
      ([, face]) => ({
        family: /font-family:\s*"([^"]+)"/.exec(face!)?.[1],
        weight: /font-weight:\s*(\d+)/.exec(face!)?.[1],
        file: /url\(([^)]+)\)/.exec(face!)?.[1],
      }),
    );
    const filesOf = (family: string) =>
      new Set(faces.filter((f) => f.family === family).map((f) => `${f.weight} ${f.file}`));
    const whole = filesOf("MiSans");
    const latin = [...filesOf("MiSans Latin")];
    expect(latin.length).toBeGreaterThan(0);
    expect(latin.filter((file) => !whole.has(file))).toEqual([]);
  });

  it("sets Console in Plex Sans, and the mono face only on code and technical marks", () => {
    // The owner's call (2026-09-30): IBM Plex Sans is Console's main face, chrome included, and
    // JetBrains Mono (in place of Commit Mono) is kept for code — `code` / `pre` in theme.css —
    // and for the marks that are technical on purpose, a widget's reading among them
    // (2026-10-04). No other Console recipe names it.
    expect(THEME_FONTS.geek).toEqual({
      latin: "IBM Plex Sans",
      cjk: "Noto Sans SC",
      mono: "JetBrains Mono",
    });
    const mono = packRules("geek")
      .filter((rule) =>
        rule.declarations.some((d) => d.name === "font-family" && /--ui-font-mono/.test(d.value)),
      )
      .map((rule) => rule.selector);
    expect(mono).toEqual([
      ':root[data-theme="geek"] .ui-activity [data-slot="label"]',
      ':root[data-theme="geek"] .ui-notice::before, :root[data-theme="geek"] .ui-notice [data-slot="lead"]::before',
      ':root[data-theme="geek"] .ui-chart text:is([data-part="axis"], [data-part="label"])',
      ':root[data-theme="geek"] .ui-widget [data-figure]',
    ]);
  });

  it("offers the pairing's faces under the same names", () => {
    for (const option of [...FONT_LATIN_OPTIONS, ...FONT_CJK_OPTIONS]) {
      if (option.id === "theme" || option.id === "system") continue;
      expect(Object.keys(BUNDLED_FONT_FAMILIES), option.id).toContain(option.label);
    }
  });
});

describe("theme import order", () => {
  // Every entry stylesheet compiles every built-in pack into its one sheet: a pack left out is a
  // theme the picker offers and nothing paints. The cascade layers, not the import order, decide
  // which pack's rules win. Nothing is fetched at run time for a built-in.
  // The app takes them from the kit's folder, the old side from its own.
  const GALLERY = join(REPO_ROOT, "packages", "ui-gallery");
  const entries: Record<string, string> = {
    web: join(WEB_DIR, "src", "styles.css"),
    published: join(SRC_DIR, "..", "scripts", "styles.entry.css"),
    ...(existsSync(GALLERY) ? { gallery: join(GALLERY, "src", "styles.css") } : {}),
  };
  const IMPORT =
    /@import\s+["'](?:@prismshadow\/penguin-ui|\.\.\/src|\.\.\/\.\.\/kit\/src)\/themes\/([\w-]+)\/index\.css["']/g;

  for (const [name, file] of Object.entries(entries)) {
    it(`${name}: imports every built-in pack once`, () => {
      const packs = [...stripCssComments(readFileSync(file, "utf8")).matchAll(IMPORT)].map(
        (m) => m[1],
      );
      expect([...packs].sort(), `${file} imports its packs as ${packs.join(", ")}`).toEqual(
        [...THEME_IDS].sort(),
      );
    });
  }
});

describe("token reads", () => {
  // A name a component or a recipe reads but no theme declares computes to nothing: a removed token
  // still read by a recipe (Frost's glass read the inset highlight) leaves the declaration invalid
  // at computed-value time, silently, in every theme. So every `--ui-*` name the source spells —
  // in stylesheets and in string literals, never in comments — must be in the contract.
  const GALLERY = join(REPO_ROOT, "packages", "ui-gallery", "src");
  const SESSION_WEB = join(REPO_ROOT, "library", "session", "src", "web");
  const roots = {
    ui: SRC_DIR,
    web: join(WEB_DIR, "src"),
    ...(existsSync(SESSION_WEB) ? { sessionWeb: SESSION_WEB } : {}),
    ...(existsSync(GALLERY) ? { gallery: GALLERY } : {}),
  };
  const scan = scanSourceRoots(roots, { repoRoot: REPO_ROOT });
  const contract = new Set<string>(TOKEN_NAMES);
  const NAME = /--ui-[a-z0-9]+(?:-[a-z0-9]+)*/g;

  /**
   * The whole names in one piece of text. A name that goes on past what the pattern reads is only a
   * prefix, built at runtime or written as a wildcard — `--ui-tone-${tone}-fg`, `--ui-h${n}-size`,
   * `--ui-chart-*` — and is not judged.
   */
  const namesIn = (text: string, openEnd: boolean) =>
    [...text.matchAll(NAME)].filter((m) => {
      const end = m.index + m[0].length;
      return text[end] !== "-" && !(openEnd && end === text.length);
    });

  const spelled = (file: SourceFile): { name: string; line: number }[] => {
    if (file.name.endsWith(".css")) {
      return stripCssComments(file.text)
        .split("\n")
        .flatMap((text, i) => namesIn(text, false).map((m) => ({ name: m[0], line: i + 1 })));
    }
    return analyzeFile(file).strings.flatMap((chunk) =>
      namesIn(chunk.text, chunk.openEnd).map((m) => ({ name: m[0], line: chunk.line })),
    );
  };

  it("scans the package, the web app and the gallery when it exists, and finds reads in each", () => {
    expect(unscannedRoots(scan)).toEqual([]);
    // A name pattern or a chunk reader that stopped matching would pass the check below over nothing.
    for (const root of Object.keys(roots)) {
      const files = scan.files.filter((file) => file.root === root);
      const reads = files.flatMap(spelled);
      if (root === "sessionWeb") {
        expect(files.length, `${root} scanned no files`).toBeGreaterThan(0);
        // How the theme reveals a reply that is being written is all it asks a theme by name.
        const others = reads.filter((read) => !/^--ui-(?:stream-|dur-reveal$)/.test(read.name));
        expect(others, `${root} has migrated off --ui-* tokens`).toEqual([]);
      } else {
        expect(reads.length, `${root} spells no --ui-* name`).toBeGreaterThan(0);
      }
    }
  });

  /**
   * Names the file spells that are not tokens. A family prefix (`startsWith("--ui-chart")`) names
   * tokens that exist; a removed or misspelt token prefixes none.
   */
  const strays = (file: SourceFile) =>
    spelled(file).filter(
      (found) =>
        !contract.has(found.name) && !TOKEN_NAMES.some((t) => t.startsWith(`${found.name}-`)),
    );

  it("reads whole names only — the check is exercised on known shapes", () => {
    const probe = (text: string) =>
      strays({
        root: "ui",
        rel: "probe.tsx",
        id: "packages/ui/src/probe.tsx",
        path: "/virtual/probe.tsx",
        name: "probe.tsx",
        text,
      }).map((found) => found.name);
    expect(
      probe(
        [
          'const a = "var(--ui-glass-highlight)";',
          'const b = "var(--ui-canvas)";',
          "const c = (t: string) => `var(--ui-tone-${t}-fg)`;",
          "const d = (n: number) => `var(--ui-h${n}-size)`;",
          'const e = "chart inks read --ui-chart-* through the bridge";',
          'const f = (name: string) => name.startsWith("--ui-chart");',
          "// --ui-comment-only is not read",
        ].join("\n"),
      ),
    ).toEqual(["--ui-glass-highlight"]);
  });

  it("name only contract tokens", () => {
    const found = scan.files
      // The test machinery spells names in its own messages.
      .filter((file) => !(file.root === "ui" && matchesPolicyPath(file.rel, ["testing/"])))
      .flatMap((file) => strays(file).map((stray) => `${file.id}:${stray.line} ${stray.name}`));
    expect(
      found,
      "Read a name tokens.ts lists, or add the name to the contract (and to every theme file).",
    ).toEqual([]);
  });
});
