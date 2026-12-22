/** Text sizes and faces: the person sets them once, for every page. */
import type { Declaration, Source } from "../read/source.js";
import type { Hit, Rule, ScanContext, Surface } from "../types.js";
import { lengthsIn, rem, type Length } from "./values.js";

const APP: readonly Surface[] = ["product", "app-tsx", "app-plain"];

interface Size {
  readonly declaration: Declaration;
  readonly length: Length;
}

/** Names only a font size has; what reads the variable decides before its name does. */
const SIZE_VARIABLE =
  /^--([\w-]*-)?((font|text)-?size|fs)(-[\w-]+)?$|^--([\w-]*-)?text-(2xs|xs|sm|base|md|lg|x{1,3}l|\dxl)$/;

/** What each custom property is read by, over every file. */
interface Readers {
  readonly properties: ReadonlyMap<string, ReadonlySet<string>>;
  /** Named in a script, which may do sums with it. */
  readonly scripted: ReadonlySet<string>;
}

const readersOf = new WeakMap<ScanContext, Readers>();
function readers(context: ScanContext): Readers {
  let found = readersOf.get(context);
  if (found === undefined) {
    const properties = new Map<string, Set<string>>();
    const scripted = new Set<string>();
    for (const source of context.sources) {
      for (const d of source.declarations)
        for (const m of d.value.matchAll(/var\(\s*(--[\w-]+)/g)) {
          const reading = properties.get(m[1]!);
          if (reading === undefined) properties.set(m[1]!, new Set([d.property]));
          else reading.add(d.property);
        }
      for (const part of source.code)
        for (const string of part.strings)
          if (/^--[\w-]+$/.test(string.text)) scripted.add(string.text);
    }
    readersOf.set(context, (found = { properties, scripted }));
  }
  return found;
}

function isSizeVariable(name: string, context: ScanContext): boolean {
  if (!name.startsWith("--")) return false;
  const reading = readers(context).properties.get(name);
  return reading === undefined ? SIZE_VARIABLE.test(name) : reading.has("font-size");
}

/** Whether another unit changes nothing but the text: no sum, no other property reads the value. */
function onlyASize(d: Declaration, context: ScanContext): boolean {
  if (d.shared) return false;
  if (!d.property.startsWith("--")) return true;
  const { properties, scripted } = readers(context);
  return !scripted.has(d.property) && properties.get(d.property)?.size === 1;
}

/** The font sizes a declaration sets; a line height in a `font` shorthand is not one. */
function sizes(d: Declaration, context: ScanContext): Size[] {
  if (d.property === "font-size" || isSizeVariable(d.property, context))
    return lengthsIn(d.value).map((length) => ({ declaration: d, length }));
  if (d.property !== "font") return [];
  const shorthand = d.value.replace(/(?:"[^"]*"|'[^']*')/g, (s) => " ".repeat(s.length));
  const size = lengthsIn(shorthand).find((l) => shorthand[l.at - 1] !== "/");
  return size === undefined ? [] : [{ declaration: d, length: size }];
}

/** A size that moves with the text already: it names a font-relative unit or a variable. */
const follows = (value: string) => /\d(rem|em|%|lh|ch)\b|var\(/.test(value);

function* pixelSizes(source: Source, context: ScanContext): Iterable<Hit> {
  for (const d of source.declarations) {
    if (d.rule?.atRules.some((rule) => /^@(media print|font-face)\b/.test(rule))) continue;
    for (const { length } of sizes(d, context)) {
      if (length.unit !== "px" || length.number <= 2) continue;
      if (d.property !== "font" && follows(d.value)) continue;
      // Under 12px the size itself is wrong, and `small-text` says so with the same answer.
      const small = length.number < 12;
      const write = rem(small ? 12 : length.number);
      const at = d.valueAt + length.at;
      const edits = [
        d.number
          ? { at: d.valueAt, end: d.valueAt + String(d.value).length - 2, text: `"${write}"` }
          : { at, end: at + length.text.length, text: write },
      ];
      if (d.property === "font" && !d.number) {
        const rest = d.value.slice(length.at + length.text.length);
        const height = /^\s*\/\s*([\d.]+)px\b/.exec(rest);
        if (height !== null) {
          const from = at + length.text.length + height[0].length - height[1]!.length - 2;
          edits.push({ at: from, end: from + height[1]!.length + 2, text: rem(Number(height[1])) });
        }
      }
      yield {
        at,
        found: length.text,
        write,
        ...(!small && onlyASize(d, context) ? { edits } : {}),
      };
    }
  }
}

export const pixelText: Rule = {
  id: "px-text",
  level: "problem",
  weight: 70,
  surfaces: APP,
  says: "text sized in px ignores the text size the person chose",
  why: "Someone who enlarges text in Settings gets a page that stays small.",
  how: "A px font size in a stylesheet, an inline style, a style object or an arbitrary class. The number is divided by 16.",
  instead: {
    product: "the type scale: `text-xs` (12px), `text-sm` (14px), `text-base` (16px)",
    "app-tsx": "`font-size: 0.8125rem` for 13px (px ÷ 16)",
    "app-plain": "`font-size: 0.8125rem` for 13px (px ÷ 16)",
  },
  bad: { surface: "app-plain", path: "ui/style.css", text: ".hint {\n  font-size: 13px;\n}\n" },
  good: {
    surface: "app-plain",
    path: "ui/style.css",
    text: ".hint {\n  font-size: 0.8125rem;\n  padding: 13px;\n}\n",
  },
  *find(source, context) {
    const { surface } = context;
    yield* pixelSizes(source, context);
    for (const { classes } of source.classes)
      for (const c of classes) {
        const size = /^text-\[(?:length:)?([\d.]+)(px|rem|em)\]$/.exec(c.utility);
        // The product has a type scale, so a size of one's own is wrong in any unit.
        if (size === null || (surface !== "product" && size[2] !== "px")) continue;
        yield {
          at: c.at,
          found: c.token,
          ...(size[2] === "px" ? {} : { says: "text size outside the type scale" }),
          write:
            surface === "product"
              ? scaleClass(size[1]!, size[2]!)
              : Number(size[1]) < 12
                ? "text-xs"
                : `text-[${rem(Number(size[1]))}]`,
        };
      }
  },
};

function scaleClass(number: string, unit: string): string {
  const px = Number(number) * (unit === "px" ? 1 : 16);
  const scale: [number, string][] = [
    [13, "text-xs"],
    [15, "text-sm"],
    [17, "text-base"],
    [19, "text-lg"],
    [22, "text-xl"],
    [27, "text-2xl"],
  ];
  return scale.find(([most]) => px < most)?.[1] ?? "text-3xl";
}

export const smallText: Rule = {
  id: "small-text",
  level: "problem",
  weight: 75,
  surfaces: [...APP, "standalone"],
  says: "text smaller than 12px",
  why: "Below 12px, Chinese characters lose strokes and many people cannot read the text at all.",
  how: "A font size under 12px or 0.75rem, in any style or class; sizes in em or inside a var() fallback are not judged.",
  instead: {
    product: "`text-xs` (12px); quieten it with `text-muted-foreground`, not with size",
    "app-tsx": "`font-size: 0.75rem`; quieten it with `color: var(--ui-fg-muted)`",
    "app-plain": "`font-size: 0.75rem`; quieten it with `color: var(--wb-muted)`",
    standalone: "`font-size: 0.75rem` or larger; quieten text with its colour",
  },
  bad: {
    surface: "standalone",
    path: "index.html",
    text: '<p style="font-size: 10px">Updated today</p>\n',
  },
  good: {
    surface: "standalone",
    path: "index.html",
    text: '<p style="font-size: 0.75rem">Updated today</p>\n',
  },
  *find(source, context) {
    for (const d of source.declarations) {
      if (d.rule?.atRules.some((rule) => /^@media print\b/.test(rule))) continue;
      if (d.property !== "font" && /var\(/.test(d.value)) continue;
      // In a clamp() or min() the smallest size is the one that can be reached.
      const small = sizes(d, context).find(
        ({ length }) => length.px !== null && length.px > 2 && length.px < 12,
      );
      if (small === undefined || /^\s*max\(/.test(d.value)) continue;
      yield { at: d.valueAt + small.length.at, found: small.length.text, write: "0.75rem" };
    }
    for (const { classes } of source.classes)
      for (const c of classes) {
        const size = /^text-\[(?:length:)?([\d.]+)(px|rem)\]$/.exec(c.utility);
        if (size !== null && Number(size[1]) * (size[2] === "px" ? 1 : 16) < 12)
          yield { at: c.at, found: c.token, write: "text-xs" };
      }
  },
};

const GENERIC =
  /^(serif|sans-serif|monospace|system-ui|ui-(serif|sans-serif|monospace|rounded)|cursive|fantasy|math|emoji)$/i;
const KEYWORD = /^(inherit|initial|unset|revert|revert-layer)$/i;

export const fixedFont: Rule = {
  id: "fixed-font",
  level: "problem",
  weight: 60,
  surfaces: APP,
  says: "font named here instead of taken from the theme",
  why: "The person picks their Latin and Chinese faces in Settings; this text does not follow.",
  how: "A `font-family`, or the face of a `font` shorthand, that reads no variable.",
  instead: {
    product: "`font-sans` or `font-mono`, or no font at all",
    "app-tsx": "`font-family: var(--ui-font-ui)`, or `var(--ui-font-mono)` for code",
    "app-plain":
      "`font-family: var(--wb-font)`, or `var(--wb-mono)` for code; the page already has the first",
  },
  bad: {
    surface: "app-plain",
    path: "ui/style.css",
    text: 'body {\n  font: 1rem/1.5 "DM Sans", sans-serif;\n}\n',
  },
  good: {
    surface: "app-plain",
    path: "ui/style.css",
    text: "code {\n  font-family: var(--wb-mono);\n}\n",
  },
  *find(source, { surface }) {
    for (const d of source.declarations) {
      if (d.rule?.atRules.some((rule) => /^@(font-face|media print)\b/.test(rule))) continue;
      let face = d.value;
      let from = 0;
      if (d.property === "font") {
        // The face is what follows the size (and its line height).
        const size =
          /(?:^|\s)(?:[\d.]+(?:px|rem|em|%|pt)|(?:x{1,2}-)?(?:small|large)|medium|smaller|larger|(?:calc|clamp|min|max|var)\((?:[^()]|\([^()]*\))*\))(?:\s*\/\s*(?:[\w.%]+|(?:calc|var)\((?:[^()]|\([^()]*\))*\)))?\s+/.exec(
            d.value,
          );
        if (size === null) continue;
        from = size.index + size[0].length;
        face = d.value.slice(from);
      } else if (d.property !== "font-family") continue;
      const first = face
        .split(",")[0]!
        .trim()
        .replace(/^["']|["']$/g, "");
      if (first === "" || /var\(/.test(face) || KEYWORD.test(first)) continue;
      const code = /mono|courier|consolas|menlo/i.test(face);
      yield {
        at: d.valueAt + from,
        found: GENERIC.test(first) ? first : `"${first}"`,
        write:
          surface === "app-plain"
            ? `var(--wb-${code ? "mono" : "font"})`
            : surface === "app-tsx"
              ? `var(--ui-font-${code ? "mono" : "ui"})`
              : `var(--font-${code ? "mono" : "sans"})`,
      };
    }
    for (const { classes } of source.classes)
      for (const c of classes)
        if (
          /^font-\[(?:family-name:)?(?!inherit\b)["'A-Za-z]/.test(c.utility) &&
          !/var\(/.test(c.utility)
        )
          yield { at: c.at, found: c.token };
  },
};
