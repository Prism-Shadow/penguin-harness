/**
 * Does what a colour answer says, word for word, and measures what comes out: every theme pack,
 * light and dark, with the theme's own accent and each preset.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  composite,
  contrastRatio,
  parseColor,
} from "../../../packages/theme-pack/src/testing/color.js";
import {
  analyzePack,
  resolveThemeValue,
} from "../../../packages/theme-pack/src/testing/theme-tokens.js";
import { INITIAL_THEME_ID, THEME_IDS, THEME_MODES } from "../../../packages/ui/src/tokens.js";
import { readCss, splitTop } from "../src/read/css.js";
import { scan, type Finding, type ScanFile, type Surface } from "../src/index.js";

const root = resolve(import.meta.dirname, "../../..");
const declared = (path: string, selector: string) =>
  new Map(
    readCss(readFileSync(resolve(root, path), "utf8"))
      .rules.filter((rule) => rule.selector === selector && rule.atRules.length === 0)
      .flatMap((rule) => rule.declarations.map((d) => [d.property, d.value] as const)),
  );
/** What a page reads on top of the theme's own tokens. */
const OWN = {
  "app-plain": declared("packages/web/public/workbench-ui.css", ":root"),
  "app-tsx": new Map<string, string>(),
  product: declared("packages/kit/src/styles/theme-pack.css", ":root[data-theme]"),
} as const;
type Page = keyof typeof OWN;

const base = analyzePack(INITIAL_THEME_ID);
const LOOKS = THEME_IDS.flatMap((id) => {
  const pack = analyzePack(id);
  return THEME_MODES.flatMap((mode) =>
    [null, ...pack.accents.values()].map((preset) => ({
      name: `${id} ${mode}`,
      token: (name: string) => resolveThemeValue(name, mode, pack, base, preset),
    })),
  );
});

/** `value` with every variable replaced by what it is in one look; the page's own come first. */
function plain(
  value: string,
  page: Page,
  own: ReadonlyMap<string, string>,
  look: (typeof LOOKS)[number],
): string {
  let out = value;
  for (let hop = 0; hop < 40; hop++) {
    const open = out.lastIndexOf("var(");
    if (open === -1) return out;
    const close = out.indexOf(")", open);
    // The innermost one holds no other function unless its fallback does.
    let end = close;
    for (let depth = 0, i = open + 3; i < out.length; i++) {
      if (out[i] === "(") depth++;
      else if (out[i] === ")" && --depth === 0) {
        end = i;
        break;
      }
    }
    const [name, ...rest] = splitTop(out.slice(open + 4, end), ",").map((part) => part.text);
    const found = own.get(name!) ?? OWN[page].get(name!) ?? look.token(name!) ?? rest.join(", ");
    if (found === "") throw new Error(`${name} is set by nothing on a ${page} page`);
    out = out.slice(0, open) + found + out.slice(end + 1);
  }
  throw new Error(`${value} never ends`);
}

const color = (value: string) => {
  const found = parseColor(value);
  if (found === null) throw new Error(`Not a colour: ${value}`);
  return found;
};

/** The least contrast of a text on a background over every look, and the look it is in. */
export function least(
  text: string,
  background: string,
  page: Page,
  own: ReadonlyMap<string, string> = new Map(),
): { ratio: number; look: string } {
  const canvas = page === "product" ? "var(--background)" : "var(--ui-canvas)";
  let worst = { ratio: Infinity, look: "" };
  for (const look of LOOKS) {
    const under = composite(
      color(plain(background, page, own, look)),
      color(plain(canvas, page, own, look)),
    );
    const ratio = contrastRatio(color(plain(text, page, own, look)), under);
    if (ratio < worst.ratio) worst = { ratio, look: look.name };
  }
  return worst;
}

/** `background: a; color: b` as pairs, or null for an answer that is one value or a sentence. */
export function declarations(write: string): [string, string][] | null {
  const parts = write.split(/;\s*/).filter(Boolean);
  const read = parts.map((part) => /^([a-z-][\w-]*):\s*(\S.*)$/.exec(part));
  return read.length > 0 && read.every((m) => m !== null) ? read.map((m) => [m[1]!, m[2]!]) : null;
}

/** A stylesheet with each answer of `findings` written where it was found. */
export function followed(css: string, findings: readonly Finding[]): string {
  let text = css;
  for (const f of [...findings].sort((a, b) => b.at - a.at)) {
    const { rules } = readCss(css);
    const rule = rules.find((r) =>
      r.declarations.some((d) => f.at >= d.valueAt && f.at < d.valueAt + d.value.length),
    )!;
    const own = rule.declarations.find(
      (d) => f.at >= d.valueAt && f.at < d.valueAt + d.value.length,
    )!;
    const write = f.write ?? "";
    const list = declarations(write);
    if (list !== null) {
      const same = list.find(([property]) => own.property.startsWith(property));
      const extra = list.filter(
        ([property]) =>
          property !== same?.[0] && !rule.declarations.some((d) => d.property === property),
      );
      const value = [same?.[1] ?? "", ...extra.map(([p, v]) => `${p}: ${v}`)].join("; ");
      text = text.slice(0, own.valueAt) + value + text.slice(own.valueAt + own.value.length);
    } else if (/^(var|color-mix)\(/.test(write)) {
      const literal = /^(#[\da-f]+|[a-z]+\([^)]*\)|[a-z]+)/i.exec(css.slice(f.at))![0];
      text = text.slice(0, f.at) + write + text.slice(f.at + literal.length);
    } else text = text.slice(0, own.at) + text.slice(own.valueAt + own.value.length);
  }
  return text;
}

export interface Pair {
  readonly selector: string;
  readonly text: string;
  readonly background: string;
}

/** The rules of a stylesheet that set both a background and a text colour. */
export function pairs(css: string): Pair[] {
  return readCss(css).rules.flatMap((rule) => {
    const last = (pattern: RegExp) =>
      rule.declarations.findLast((d) => pattern.test(d.property))?.value;
    const text = last(/^color$/);
    const background = last(/^background(-color)?$/);
    return text === undefined || background === undefined
      ? []
      : [{ selector: rule.selector, text, background }];
  });
}

/** The least contrast of a pair over every look, with the page's own variables followed. */
export function read(css: string, { text, background }: Pair, page: Page) {
  const own = new Map(
    readCss(css).rules.flatMap((r) =>
      r.declarations
        .filter((d) => d.property.startsWith("--"))
        .map((d) => [d.property, d.value] as const),
    ),
  );
  return least(text, background, page, own);
}

/** The classes of one list with each answer written in place of what it is for. */
export function followedClasses(list: string, surface: Surface = "product"): string {
  const file: ScanFile = {
    path: "library/x/src/web/a.tsx",
    text: `const A = () => <p className="${list}">x</p>;`,
  };
  const { findings } = scan([file], { surface, rules: ["fixed-color"] });
  let classes = list.split(" ");
  for (const [found, write] of new Map(findings.map((f) => [f.found, f.write ?? `<${f.todo}>`]))) {
    const gone = new Set(found.split(" "));
    const at = classes.findIndex((c) => gone.has(c));
    classes = classes.filter((c) => !gone.has(c));
    if (at !== -1) classes.splice(at, 0, ...write.split(" "));
  }
  return classes.join(" ");
}

/** A kit colour class as a CSS colour: `bg-destructive/10`, `text-(--x)`. */
export function classColor(list: string, family: "bg" | "text"): string | null {
  const m = new RegExp(
    `(?:^| )${family}-(?:\\((--[\\w-]+)\\)|([a-z][a-z-]*?))(?:/(\\d+))?(?= |$)`,
  ).exec(list);
  if (m === null) return null;
  const token = `var(${m[1] ?? `--${m[2]}`})`;
  return m[3] === undefined ? token : `color-mix(in srgb, ${token} ${m[3]}%, transparent)`;
}
