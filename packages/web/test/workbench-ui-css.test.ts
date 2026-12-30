/**
 * The workbench stylesheet's vocabulary: every name a published page may read stays, every
 * workbench name follows a token of the UI package's contract, and every token it reads exists.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  INITIAL_THEME_ID,
  THEME_IDS,
  THEME_MODES,
  TOKEN_NAMES,
  TONES,
} from "@prismshadow/penguin-kit/themes";
import { contrastRatio, parseColor } from "../../theme-pack/src/testing/color";
import { analyzePack, resolveThemeValue } from "../../theme-pack/src/testing/theme-tokens";

const css = readFileSync(new URL("../public/workbench-ui.css", import.meta.url), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/**
 * What pages could rely on before the stylesheet followed the token contract. Workbenches are
 * published and installed, so this list only ever grows: a name dropped from the stylesheet
 * breaks a page nobody here can see.
 */
const PUBLISHED_VARS = [
  "--wb-bg",
  "--wb-surface",
  "--wb-fg",
  "--wb-muted",
  "--wb-border",
  "--wb-hover",
  "--wb-accent",
  "--wb-accent-fg",
  "--wb-radius",
  "--wb-font",
  "--wb-mono",
  "--wb-canvas",
];
const PUBLISHED_CLASSES = ["wb-muted", "wb-rows", "wb-primary", "wb-card", "wb-row"];

const TONE_PARTS = ["fg", "bg", "line"] as const;

type Weight = readonly [ids: number, classes: number, types: number];
const heavier = (a: Weight, b: Weight) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

/** `text` cut at each `separator` outside brackets. */
function cut(text: string, separator: string): string[] {
  const parts = [""];
  let depth = 0;
  for (const ch of text) {
    if ("([".includes(ch)) depth++;
    if (")]".includes(ch)) depth--;
    if (ch === separator && depth === 0) parts.push("");
    else parts[parts.length - 1] += ch;
  }
  return parts.map((part) => part.trim());
}

/** What a selector weighs in the cascade (Selectors 4): `:where()` nothing, `:not()` its heaviest. */
function weigh(selector: string): Weight {
  let [ids, classes, types] = [0, 0, 0];
  let rest = selector;
  while (rest !== "") {
    const part = /^(::[\w-]+|:[\w-]+|\[|[#.]?[\w-]+|[\s>+~*]+)/.exec(rest)?.[0];
    if (part === undefined) throw new Error(`cannot weigh ${selector}`);
    let length = part.length;
    if (part === "[" || rest[length] === "(") {
      // To the end of the brackets, their own brackets included.
      let depth = 0;
      for (length = part === "[" ? 0 : part.length; length < rest.length; length++) {
        if ("([".includes(rest[length]!)) depth++;
        if (")]".includes(rest[length]!) && --depth === 0) break;
      }
      length++;
    }
    const inside = rest.slice(part.length + 1, length - 1);
    if (/^:(not|is|has)$/.test(part)) {
      const most = cut(inside, ",").map(weigh).sort(heavier).at(-1)!;
      [ids, classes, types] = [ids + most[0], classes + most[1], types + most[2]];
    } else if (part.startsWith("::") || /^[\w-]/.test(part)) types++;
    else if (part.startsWith("#")) ids++;
    else if (/^[.[:]/.test(part) && part !== ":where") classes++;
    rest = rest.slice(length);
  }
  return [ids, classes, types];
}

/** Every rule of the stylesheet, one per selector of a list, those inside `@media` too. */
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, body]) =>
  cut(selectors!, ",").map((selector) => ({ selector, body: body!.trim() })),
);

/** `--wb-*` name → its value, from the `:root` rule that maps them. */
const rootMapping = new Map(
  css
    .slice(css.indexOf(":root {") + ":root {".length, css.indexOf("}", css.indexOf(":root {")))
    .split(";")
    .map((declaration) => declaration.trim().match(/^(--wb-[\w-]+)\s*:\s*([\s\S]*)$/))
    .filter((match): match is RegExpMatchArray => match !== null)
    .map((match) => [match[1]!, match[2]!.replace(/\s+/g, " ")] as const),
);

const declared = new Set([...css.matchAll(/(--wb-[\w-]+)\s*:/g)].map((m) => m[1]!));
const read = [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((m) => m[1]!);
const tokenNames = new Set<string>(TOKEN_NAMES);

describe("workbench-ui.css", () => {
  it("reads only tokens the contract defines", () => {
    const unknown = read.filter((name) => name.startsWith("--ui-") && !tokenNames.has(name));
    expect(unknown).toEqual([]);
  });

  it("keeps every published name and class", () => {
    expect(PUBLISHED_VARS.filter((name) => !rootMapping.has(name))).toEqual([]);
    const missing = PUBLISHED_CLASSES.filter(
      (name) => !new RegExp(`\\.${name}(?![\\w-])`).test(css),
    );
    expect(missing).toEqual([]);
  });

  it("maps every workbench name onto a token", () => {
    const unmapped = [...rootMapping].filter(([, value]) => !/^var\(\s*--ui-/.test(value));
    expect(unmapped).toEqual([]);
  });

  it("gives every tone its three names, each on its own token, and a badge", () => {
    for (const tone of TONES) {
      for (const part of TONE_PARTS) {
        const value = rootMapping.get(`--wb-tone-${tone}-${part}`);
        expect(value, `--wb-tone-${tone}-${part}`).toMatch(
          new RegExp(`^var\\(\\s*--ui-tone-${tone}-${part}\\s*,`),
        );
      }
      expect(css).toContain(`.wb-badge[data-tone="${tone}"]`);
    }
  });

  it("declares every workbench name it reads", () => {
    expect(read.filter((name) => name.startsWith("--wb-") && !declared.has(name))).toEqual([]);
  });

  it("ends an animation at once for people who turned motion off, instead of dropping it", () => {
    // `animation: none` would leave a page's fade-in at opacity 0 for good.
    const still = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(css)![1]!;
    expect(still).toMatch(/animation-duration: 0\.01ms !important/);
    expect(still).not.toMatch(/animation(-name)?: none/);
  });

  /** The keyboard's ring, by the element it is for. */
  const ring = new Map(
    rules.flatMap(({ selector, body }) => {
      if (!/:focus-visible$/.test(selector) || !body.includes("outline")) return [];
      const tags = /^(?::where\()?([a-z, ]+)\)?:/.exec(selector)![1]!;
      return tags.split(", ").map((tag) => [tag, { weight: weigh(selector), body }] as const);
    }),
  );

  it("leaves a ring where a page writes `outline: none` for a control at rest", () => {
    expect([...ring.keys()]).toEqual(["input", "select", "textarea", "button", "a", "summary"]);
    for (const [tag, { weight, body }] of ring) {
      expect(body).toMatch(/outline: 2px solid /);
      const link = tag === "a" || tag === "summary";
      for (const off of ["*", tag, ...(link ? [] : [".field", ":focus", ":focus-visible"])])
        expect(heavier(weight, weigh(off)), `${tag} over ${off}`).toBeGreaterThan(0);
      // A ring the page draws itself comes later and is kept.
      for (const own of [
        `${tag}:focus-visible`,
        ".field:focus",
        ...(link ? [":focus-visible"] : []),
      ])
        expect(heavier(weight, weigh(own)), `${own} over ${tag}`).toBeLessThanOrEqual(0);
    }
  });

  it("draws the ring in two colours, one of which stands out from any fill, in every look", () => {
    // Nine to one apart, one of the two is at three to one from whatever colour is beside them.
    const { body } = ring.get("button")!;
    const line = /outline: 2px solid var\((--wb-[\w-]+)\)/.exec(body)![1]!;
    const inner = rules.find(
      (rule) => /:focus-visible$/.test(rule.selector) && /shadow/.test(rule.body),
    )!;
    const band = /box-shadow: 0 0 0 2px var\((--wb-[\w-]+)\)/.exec(inner.body)![1]!;
    // A shadow the page draws, a selected tab's line or a floating button's, is kept.
    expect(heavier(weigh(inner.selector), weigh(".tab"))).toBeLessThanOrEqual(0);
    expect(body).toContain("outline-offset: 2px");
    const token = (name: string) => /^var\(\s*(--ui-[\w-]+)/.exec(rootMapping.get(name)!)![1]!;
    const base = analyzePack(INITIAL_THEME_ID);
    for (const id of THEME_IDS) {
      const pack = analyzePack(id);
      for (const mode of THEME_MODES)
        for (const preset of [null, ...pack.accents.values()]) {
          const colour = (name: string) =>
            parseColor(resolveThemeValue(token(name), mode, pack, base, preset)!)!;
          expect(contrastRatio(colour(line), colour(band)), `${id} ${mode}`).toBeGreaterThan(9);
        }
    }
  });
});
