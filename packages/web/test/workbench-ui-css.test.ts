/**
 * The workbench stylesheet's vocabulary: every name a published page may read stays, every
 * workbench name follows a token of the UI package's contract, and every token it reads exists.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOKEN_NAMES, TONES } from "@prismshadow/penguin-ui";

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
      expect(css).toContain(`.wb-badge:where([data-tone="${tone}"])`);
    }
  });

  it("declares every workbench name it reads", () => {
    expect(read.filter((name) => name.startsWith("--wb-") && !declared.has(name))).toEqual([]);
  });

  it("weighs a selector as a browser does", () => {
    const weights: readonly [string, Weight][] = [
      ["button:hover:not(:disabled)", [0, 2, 1]],
      ["button:where(:hover:not(:disabled))", [0, 0, 1]],
      [":where(ul).wb-rows > :where(li:first-child)", [0, 1, 0]],
      ['.wb-badge[data-tone="done"]', [0, 2, 0]],
      ["#a :is(.b, #c) *::before", [2, 0, 1]],
    ];
    for (const [selector, weight] of weights) expect(weigh(selector), selector).toEqual(weight);
  });

  it("never outweighs one class of the page's own, which comes after it", () => {
    expect(rules.length).toBeGreaterThan(50);
    const stronger = rules.filter(({ selector }) => heavier(weigh(selector), [0, 1, 0]) > 0);
    expect(stronger.map(({ selector }) => selector)).toEqual([]);
  });

  it("gives a state a background only where the page gave the element none", () => {
    // A page that colours `button { background; color }` has chosen the two together, and the one
    // of them changed under the pointer takes the label with it.
    const states = rules.filter(
      ({ selector, body }) =>
        /:(hover|active|focus|focus-visible|disabled|checked)\b/.test(selector) &&
        /(^|;|\s)(background|color)[\w-]*\s*:/.test(body) &&
        !selector.includes(".wb-"),
    );
    expect(states.map(({ selector }) => selector)).not.toEqual([]);
    for (const { selector } of states)
      expect(heavier(weigh(selector), [0, 0, 1]), selector).toBeLessThanOrEqual(0);
  });

  it("insists only on what the reader or the page itself has asked for", () => {
    const insisting = rules.filter(({ body }) => body.includes("!important"));
    expect(insisting.map(({ selector }) => selector)).toEqual([
      "*", // the system's setting for less motion
      expect.stringMatching(/^\[hidden\]/), // an element the page has hidden
    ]);
  });
});
