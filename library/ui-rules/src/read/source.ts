/**
 * One file as the rules see it: elements, style declarations, classes and code, whichever
 * language each was written in. A page's inline style, a style object, a style written from a
 * script and a stylesheet all come out as declarations, so a rule about a font size is one rule.
 */
import {
  readCss,
  readInlineStyle,
  splitTop,
  type Comment,
  type CssDeclaration,
  type CssRule,
} from "./css.js";
import { classesIn, type ClassToken } from "./classes.js";
import { attribute, HOLE, readHtml, type Element, type Range } from "./markup.js";
import { readScript, type Script, type StringLiteral } from "./script.js";
import type { ScanFile } from "../types.js";

/** One property given one literal value, wherever that happened. */
export interface Declaration {
  /** The CSS property, in kebab case. */
  readonly property: string;
  readonly value: string;
  readonly at: number;
  readonly valueAt: number;
  /** The stylesheet rule it sits in. */
  readonly rule: CssRule | null;
  /** The element whose `style` it is. */
  readonly element: Element | null;
  /** A bare number in code (`fontSize: 13`), given here as `13px`. */
  readonly number: boolean;
  /** Names what is written together: one rule, one `style`, one object, one target's styles. */
  readonly block: string;
  /** The code also uses the value for something else: a sum, another property, another file. */
  readonly shared: boolean;
}

/** Classes that land on one element together. */
export interface ClassGroup {
  readonly classes: readonly ClassToken[];
  readonly element: Element | null;
  /** The component it is passed to for one of its parts, as `menuClass="…"`. */
  readonly handed?: Element;
}

export interface CodePart extends Script {
  /** Where the part starts in the file: an offset in `code` plus this is an offset in the file. */
  readonly base: number;
}

/** `import { card } from "./styles"` where a style reads `card`. */
export interface Want {
  readonly from: string;
  /** The name it has there: `default` for the default export. */
  readonly name: string;
  /** The property it was read for. */
  readonly property: string;
}

export interface Source {
  readonly path: string;
  readonly text: string;
  readonly kind: "style" | "markup" | "script";
  readonly declarations: readonly Declaration[];
  readonly rules: readonly CssRule[];
  readonly elements: readonly Element[];
  readonly classes: readonly ClassGroup[];
  readonly code: readonly CodePart[];
  readonly comments: readonly Comment[];
  /** Names it takes from other files and styles with. */
  readonly wants: readonly Want[];
  line(at: number): number;
  column(at: number): number;
}

const KINDS: Readonly<Record<string, Source["kind"]>> = {
  css: "style",
  html: "markup",
  htm: "markup",
  js: "script",
  mjs: "script",
  cjs: "script",
  jsx: "script",
  ts: "script",
  mts: "script",
  cts: "script",
  tsx: "script",
};

const extension = (path: string) => /\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? "";

/** Someone else's code, kept as it came: nobody here writes it, so no rule asks anything of it. */
const VENDORED = /(^|\/)(vendor|third[-_]party)\/|[.-]min\.\w+$/;

/** Whether the scanner reads a file of this path. */
export const readable = (path: string): boolean =>
  extension(path) in KINDS && !/(^|\/)node_modules\//.test(path);

/** UTF-16 read as UTF-8: a NUL beside every plain letter, or what stands for its first two bytes. */
const isGarbled = (text: string): boolean =>
  text.startsWith("\ufffd\ufffd") || (text.match(/\0/g)?.length ?? 0) > text.length / 4;

/** How much of a script a build squeezed onto long lines, as code and not as a table of data. */
function squeezed(text: string): boolean {
  if (text.length < 5000) return false;
  const long = text.split("\n").filter((line) => line.length > 1000);
  const length = long.reduce((sum, line) => sum + line.length, 0);
  return (
    length > text.length * 0.8 &&
    (long.join("\n").match(/\bfunction\b|=>|\breturn\b/g) ?? []).length > 20
  );
}

/** Why a file is not read, or null: it is not one a person or an Agent here writes, or no text. */
export function leftOut({ path, text }: ScanFile): "library" | "picture" | "encoding" | null {
  if (VENDORED.test(path)) return "library";
  if (isGarbled(text)) return "encoding";
  const kind = KINDS[extension(path)];
  if (kind === "script" && /[.-](umd|iife|bundle)\.\w+$/i.test(path)) return "library";
  if (kind === "script" || kind === "style") {
    const head = /^\s*\/\*[\s\S]*?\*\//.exec(text.slice(0, 3000))?.[0] ?? "";
    const named = /^\s*\/\*!|@licen[sc]e|@preserve|\b(MIT|Apache|BSD|ISC)\b/i.test(head);
    if (named && text.length > 8000 && /\d+\.\d+\.\d+/.test(head)) return "library";
  }
  if (kind === "script" && squeezed(text)) return "library";
  if (kind !== "markup") return null;
  // `html, body { width: 1200px; height: 630px }`: a card a script takes a picture of.
  const page = [...text.matchAll(/(?:^|[}\s>,])(?:html|body)\s*(?:,[^{}]*)?\{([^}]*)\}/g)].map(
    (m) => m[1]!,
  );
  const fixed = (side: string) =>
    page.some((rule) => new RegExp(`(?:^|[;\\s])${side}:\\s*\\d{3,}px`).test(rule));
  return fixed("width") && fixed("height") ? "picture" : null;
}

const kebab = (name: string) =>
  name.startsWith("--") ? name : name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

/** Properties whose bare number is a count or a factor, not pixels. */
const UNITLESS =
  /^(z-index|opacity|order|flex(-grow|-shrink)?|line-height|font-weight|zoom|scale|(row|column)-.*|grid-.*|tab-size|fill-opacity|stroke-.*)$/;

const PROPERTY =
  /^(-(webkit|moz|ms)-)?(color|(accent|caret|fill|stroke|stop|flood|lighting|scrollbar)-?color|background(-.+)?|border(-.+)?|outline(-.+)?|font(-.+)?|text-.+|box-shadow|filter|backdrop-filter|fill|stroke|width|height|(min|max)-(width|height)|inline-size|z-index|transition(-.+)?|animation(-.+)?|grid-template-columns|flex(-.+)?|position|inset|top|left|display|margin(-.+)?|padding(-.+)?|gap|opacity|transform|line-height|overflow(-.+)?|cursor)$/;
const isProperty = (name: string) => PROPERTY.test(kebab(name)) || name.startsWith("--");

/** The index of the bracket that closes the one at `open`, in blanked code. */
export function closing(code: string, open: number): number {
  let depth = 0;
  for (let i = open; i < code.length; i++) {
    const c = code[i]!;
    if (c === "(" || c === "[" || c === "{") depth++;
    else if ((c === ")" || c === "]" || c === "}") && --depth === 0) return i;
  }
  return code.length;
}

/** The index of the bracket that `at` lies in, or 0 at the top of the file; looks back 4,000 characters. */
export function opening(code: string, at: number): number {
  let depth = 0;
  for (let i = at - 1; i >= Math.max(0, at - 4000); i--) {
    const c = code[i]!;
    if (c === ")" || c === "]" || c === "}") depth++;
    else if ((c === "(" || c === "[" || c === "{") && depth-- === 0) return i;
  }
  return 0;
}

/** The end of the expression that starts at `from`: the `;`, `,` or closing bracket after it. */
export function expressionEnd(code: string, from: number): number {
  let depth = 0;
  for (let i = from; i < code.length; i++) {
    const c = code[i]!;
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") {
      if (depth-- === 0) return i;
    } else if (depth === 0) {
      if (c === ";" || c === ",") return i;
      // Without a semicolon, a line that ends an operand ends the statement.
      if (c === "\n" && /[\w)\]}"'`$]\s*$/.test(code.slice(Math.max(from, i - 40), i))) {
        if (!/^\s*[?:.+*/&|<>=,)\]}-]/.test(code.slice(i, i + 200))) return i;
      }
    }
  }
  return code.length;
}

/** The code from `from` to the end of the block it is in, positions kept from `from`. */
export function scope(part: CodePart, from: number): string {
  let depth = 0;
  for (let i = from; i < part.code.length; i++) {
    const c = part.code[i];
    if (c === "{") depth++;
    else if (c === "}" && depth-- === 0) return part.code.slice(from, i);
  }
  return part.code.slice(from);
}

/** The name of the component whose code `at` lies in, or "": the last one opened before it. */
export function componentAt(source: { readonly text: string }, at: number): string {
  return (
    /.*\b(?:function|const)\s+([A-Z]\w*)/s.exec(
      source.text.slice(Math.max(0, at - 2000), at),
    )?.[1] ?? ""
  );
}

export function stringsIn(part: CodePart, range: Range): readonly StringLiteral[] {
  const all = part.strings;
  let lo = 0;
  let hi = all.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (all[mid]!.at < range.at) lo = mid + 1;
    else hi = mid;
  }
  const found: StringLiteral[] = [];
  for (let i = lo; i < all.length && all[i]!.at < range.end; i++) found.push(all[i]!);
  return found;
}

/** A string that is a value in the expression at `from`, not something compared with, indexed by or handed to a call. */
function isOperand(part: CodePart, string: StringLiteral, from = 0): boolean {
  const before = part.code.slice(
    Math.max(from, string.at - part.base - 40),
    string.at - part.base - 1,
  );
  const after = part.code.slice(string.end - part.base + 1, string.end - part.base + 12);
  return (
    !/([=!]==?|\bcase|[\w$)\]]\s*[([]|[\w$)\]]\([^()]*,)\s*$/.test(before) &&
    !/^\s*([=!]==?|\])/.test(after)
  );
}

interface Constant {
  readonly name: string;
  readonly type: string;
  readonly range: Range;
}

/** Every `const NAME = {…}`, `[…]`, string or number, offsets in the part's code. */
function constants(part: CodePart): Constant[] {
  const found: Constant[] = [];
  const declaration =
    /\b(?:const|let|var)\s+([\w$]+)\s*(?::([^=;]{0,200}?))?=\s*(?:Object\.freeze\(\s*|[\w$.!?\[\]\s]{1,80}(?:&&|\?\?|\|\||\?)\s*)?\(?(?=[{["'`])/g;
  for (const m of part.code.matchAll(declaration)) {
    const at = m.index + m[0].length;
    const c = part.code[at]!;
    const end =
      c === "{" || c === "[" ? closing(part.code, at) + 1 : part.code.indexOf(c, at + 1) + 1;
    if (end <= at) continue;
    const tail = /^\s*(?:as\s+const\s*)?(?:satisfies|as)\s+([^;\n]+)/.exec(
      part.code.slice(end, end + 200),
    );
    found.push({ name: m[1]!, type: `${m[2] ?? ""} ${tail?.[1] ?? ""}`, range: { at, end } });
  }
  for (const m of part.code.matchAll(/\bexport\s+default\s+(?=\{)/g)) {
    const at = m.index + m[0].length;
    found.push({ name: "default", type: "", range: { at, end: closing(part.code, at) + 1 } });
  }
  return found;
}

/** Every `const NAME = 13` that is, as it stands, the value of a style's property. */
function numbers(part: CodePart, styled: ReadonlyMap<string, string>) {
  return [
    ...part.code.matchAll(
      /\bconst\s+([\w$]+)\s*(?::\s*number\s*)?=\s*(-?\d+(?:\.\d+)?)\s*(?=[;\n])/g,
    ),
  ].flatMap((m) => {
    const property = styled.get(m[1]!);
    if (property === undefined || property === "style") return [];
    const name = m[1]!.replaceAll("$", "\\$");
    const alone = new RegExp(
      `\\b${property}\\s*[:=]\\s*(${name}\\s*[,};\\n]|\`\\s*\\$\\{\\s*${name}\\s*\\}\\s*\`)`,
    );
    if (!alone.test(part.code)) return [];
    const at = m.index + m[0].lastIndexOf(m[2]!);
    return [{ name: m[1]!, property, range: { at, end: at + m[2]!.length } }];
  });
}

/** What this part takes from other files and reads in a style. */
function wanted(part: CodePart, styled: ReadonlyMap<string, string>): Want[] {
  const wants: Want[] = [];
  for (const m of part.code.matchAll(/\bimport\s+([^;"'`]*?)\s*from\s*(?=["'`])/g)) {
    const at = part.base + m.index + m[0].length;
    const from = stringsIn(part, { at, end: at + 2 })[0]?.text;
    if (from === undefined || !from.startsWith(".")) continue;
    const [, main, all, named] =
      /^(?!type\b)([\w$]+)?\s*,?\s*(?:\*\s*as\s+([\w$]+)|\{([^}]*)\})?$/.exec(m[1]!.trim()) ?? [];
    if (main !== undefined && styled.has(main))
      wants.push({ from, name: "default", property: styled.get(main)! });
    if (all !== undefined && styled.has(all))
      for (const [name, property] of styled) wants.push({ from, name, property });
    for (const one of named?.split(",") ?? []) {
      const [name, as = name] = one.trim().split(/\s+as\s+/);
      const property = as === undefined ? undefined : styled.get(as);
      if (property !== undefined) wants.push({ from, name: name!, property });
    }
  }
  return wants;
}

/**
 * Whether every use of a constant is as a style: the whole object, or one entry as the value of
 * this very property. An exported one may be read anywhere.
 */
function onlyStyles(part: CodePart, { name, range }: Constant, property: string): boolean {
  const { code } = part;
  const camel = property.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
  for (const m of code.matchAll(
    new RegExp(`(?<![\\w$.])${name.replaceAll("$", "\\$")}(?![\\w$])`, "g"),
  )) {
    const before = code.slice(Math.max(0, m.index - 60), m.index);
    const after = code.slice(m.index + name.length);
    if (/\b(const|let|var)\s+$/.test(before) && m.index < range.at) {
      if (/\bexport\s+(const|let|var)\s+$/.test(before)) return false;
      continue;
    }
    const whole = /^\s*[,}]/.test(after) && /(\bstyle=\{\s*|\.\.\.)$/.test(before);
    const entry =
      new RegExp(`(\\b${camel}\\s*[:=]\\s*)$`).test(before) &&
      /^(\[[^\][]*\]|\.[\w$]+)?\s*([,};\n]|$)/.test(after);
    if (!whole && !entry) return false;
  }
  return true;
}

/** Reads a file; `outside` holds the names other files take from it and style with. */
export function readSource(
  file: ScanFile,
  outside: ReadonlyMap<string, string> = new Map(),
): Source {
  const { path, text } = file;
  const ext = extension(path);
  const kind = KINDS[ext] ?? "script";
  const declarations: Declaration[] = [];
  const rules: CssRule[] = [];
  const elements: Element[] = [];
  const classes: ClassGroup[] = [];
  const code: CodePart[] = [];
  const comments: Comment[] = [];
  const wants: Want[] = [];

  const fromCss = (
    d: CssDeclaration,
    rule: CssRule | null,
    element: Element | null,
    block = rule === null ? `style ${element?.at}` : `rule ${rule.at}`,
  ) => declarations.push({ ...d, rule, element, number: false, block, shared: false });

  const css = (sheet: string, base: number) => {
    const read = readCss(sheet, base);
    comments.push(...read.comments);
    for (const rule of read.rules) {
      rules.push(rule);
      for (const d of rule.declarations) fromCss(d, rule, null);
      for (const list of rule.applied)
        classes.push({ classes: classesIn(list.text, list.at, HOLE, true), element: null });
    }
  };

  /** Markup, in a file or in a string of `part`, whose `${…}` may hold more strings. */
  const html = (markup: string, base: number, part?: CodePart) => {
    const read = readHtml(markup, base);
    comments.push(...read.comments);
    for (const style of read.styles) css(style.text, style.at);
    for (const element of read.elements) {
      elements.push(element);
      const style = attribute(element, "style");
      if (typeof style?.value === "string")
        for (const d of readInlineStyle(style.value, style.range.at)) {
          fromCss(d, null, element);
          if (part === undefined || !d.value.includes(HOLE)) continue;
          // `color: ${failed ? "red" : "inherit"}`: each string is a value the property can take.
          for (const string of stringsIn(part, { at: d.valueAt, end: d.valueAt + d.value.length }))
            if (isOperand(part, string))
              declarations.push({
                property: d.property,
                value: string.text,
                at: d.at,
                valueAt: string.at,
                rule: null,
                element,
                number: false,
                block: `style ${element.at}`,
                shared: false,
              });
        }
      const list = attribute(element, "class");
      if (typeof list?.value === "string")
        classes.push({ classes: classesIn(list.value, list.range.at, HOLE, true), element });
    }
    for (const body of read.scripts) script(body.text, body.at, true);
  };

  /** The literal values an expression can take, as declarations of `property`. */
  const values = (
    part: CodePart,
    property: string,
    at: number,
    range: Range,
    element: Element | null,
    block: string,
    shared = false,
  ) => {
    const name = kebab(property);
    const own = { property: name, at, rule: null, element, block, shared };
    for (const string of stringsIn(part, {
      at: range.at + part.base,
      end: range.end + part.base,
    })) {
      if (!isOperand(part, string, range.at)) continue;
      declarations.push({ ...own, value: string.text, valueAt: string.at, number: false });
    }
    if (name.startsWith("--")) return;
    const expression = part.code.slice(range.at, range.end);
    for (const m of expression.matchAll(/(^|[?:])(\s*)(-?\d+(?:\.\d+)?)(?=\s*($|:))/g)) {
      const valueAt = part.base + range.at + m.index + m[1]!.length + m[2]!.length;
      const value = UNITLESS.test(name) ? m[3]! : `${m[3]}px`;
      declarations.push({ ...own, value, valueAt, number: true });
    }
  };

  /**
   * The properties of the object literal at `open`. With `palette`, the object is a table some
   * style reads: its other entries are values of that property.
   */
  const object = (
    part: CodePart,
    open: number,
    element: Element | null,
    palette: string | null,
    shared = false,
  ) => {
    const end = closing(part.code, open);
    const block = `object ${part.base + open}`;
    let i = open + 1;
    while (i < end) {
      const next = splitProperty(part, i, end);
      i = next.end + 1;
      if (next.key === null) continue;
      const at = part.base + next.at;
      const range = { at: next.value, end: next.end };
      const nested = /^\s*\{/.exec(part.code.slice(range.at, range.end));
      if (isProperty(next.key)) values(part, next.key, at, range, element, block, shared);
      else if (nested !== null)
        object(part, range.at + nested[0].length - 1, element, palette, shared);
      else if (palette !== null) values(part, palette, at, range, element, `entry ${at}`, shared);
    }
  };

  /** A module that holds markup: a table of colours in it is a component's, not a document's. */
  const markup = /^[jt]sx$/.test(ext);

  const script = (body: string, base: number, jsx: boolean) => {
    const part: CodePart = { ...readScript(body, base, jsx), base };
    code.push(part);
    comments.push(...part.comments);
    const claimed = new Set<StringLiteral>();
    /** Names a style reads, `row.color`'s `color` included, with a property each was read for. */
    const styled = new Map<string, string>();
    const mention = (range: Range, property: string) => {
      if (/^mask|^-webkit-mask/.test(kebab(property))) return;
      for (const m of part.code.slice(range.at, range.end).matchAll(/[A-Za-z_$][\w$]*/g))
        styled.set(m[0], property);
    };
    const styles = (range: Range) => {
      const open = /^\s*\{/.exec(part.code.slice(range.at, range.end));
      if (open === null) return mention(range, "style");
      const from = range.at + open[0].length - 1;
      const end = closing(part.code, from);
      for (let i = from + 1; i < end;) {
        const next = splitProperty(part, i, end);
        mention({ at: next.value, end: next.end }, next.key ?? "style");
        i = next.end + 1;
      }
    };

    for (const element of part.elements) {
      elements.push(element);
      const tokens: ClassToken[] = [];
      for (const a of element.attributes) {
        const range = { at: a.range.at - base, end: a.range.end - base };
        if (/^(class|className)$|(ClassName|Class)$/.test(a.name)) {
          for (const string of stringsIn(part, a.range)) {
            if (claimed.has(string)) continue;
            claimed.add(string);
            if (a.name === "className" || a.name === "class")
              tokens.push(
                ...classesIn(string.text, string.at, HOLE, !a.code || isOperand(part, string)).map(
                  (c) =>
                    a.code && isChosen(part, string) ? { ...c, sometimes: true as const } : c,
                ),
              );
            // `menuClass`, `contentClassName`: worn by something the component draws inside.
            else
              classes.push({
                classes: classesIn(string.text, string.at, HOLE, true),
                element: null,
                handed: element,
              });
          }
        } else if (a.name.toLowerCase() === "srcdoc") {
          for (const string of stringsIn(part, a.range)) claimed.add(string);
        } else if (a.name === "style" && a.code) {
          const open = /^\s*\{/.exec(part.code.slice(range.at, range.end));
          if (open !== null) object(part, range.at + open[0].length - 1, element, null);
          styles(range);
        } else if (/^(fill|stroke|color|stopColor|background)$/.test(a.name)) {
          if (a.code) {
            values(part, a.name, a.at, range, element, `style ${element.at}`);
            mention(range, a.name);
          } else if (typeof a.value === "string")
            declarations.push({
              property: kebab(a.name),
              value: a.value,
              at: a.at,
              valueAt: a.range.at,
              rule: null,
              element,
              number: false,
              block: `style ${element.at}`,
              shared: false,
            });
        }
      }
      if (tokens.length > 0) classes.push({ classes: tokens, element });
    }

    // Styles written from code.
    const target = (at: number) => {
      const name = /[\w$.[\]]*$/.exec(part.code.slice(Math.max(0, at - 80), at))![0];
      return `${name} ${base + opening(part.code, at)}`;
    };
    for (const m of part.code.matchAll(/\.style\.([A-Za-z]+)\s*=(?!=)\s*/g)) {
      const at = m.index + m[0].length;
      const range = { at, end: expressionEnd(part.code, at) };
      if (m[1] === "cssText") inline(part, range, target(m.index));
      else {
        // A size a script reads back may be added to.
        const back = new RegExp(`\\.${m[1]!}\\b(?!\\s*=[^=])`).test(part.code);
        values(part, m[1]!, base + m.index, range, null, target(m.index), back);
        mention(range, m[1]!);
      }
    }
    for (const m of part.code.matchAll(/\.style\.setProperty\(\s*/g)) {
      const [name] = stringsIn(part, { at: base + m.index, end: base + m.index + m[0].length + 2 });
      if (name === undefined) continue;
      const at = part.code.indexOf(",", name.end - base) + 1;
      if (at > 0)
        values(
          part,
          name.text,
          base + m.index,
          { at, end: expressionEnd(part.code, at) },
          null,
          target(m.index),
        );
    }
    for (const m of part.code.matchAll(/\.setAttribute\(\s*(?=["'])/g)) {
      const open = m.index + m[0].length;
      const [name] = stringsIn(part, { at: base + open, end: base + open + 2 });
      const at = name === undefined ? 0 : part.code.indexOf(",", name.end - base) + 1;
      if (at === 0) continue;
      const range = { at, end: expressionEnd(part.code, at) };
      if (name!.text === "style") inline(part, range, target(m.index));
      else if (/^(fill|stroke)$/.test(name!.text))
        values(part, name!.text, base + m.index, range, null, target(m.index));
    }
    // A canvas made in the script is a picture to export, and one handed to a function may be;
    // one the file takes from the page is part of it.
    const picture =
      !/\.getContext\(/.test(part.code) ||
      part.strings.some(
        (x) =>
          x.text === "canvas" &&
          /createElement\(\s*["'`]$/.test(
            part.code.slice(Math.max(0, x.at - base - 40), x.at - base),
          ),
      );
    for (const m of picture ? [] : part.code.matchAll(/\.(fillStyle|strokeStyle)\s*=(?!=)\s*/g)) {
      const at = m.index + m[0].length;
      values(
        part,
        "canvas-paint",
        base + m.index + 1,
        { at, end: expressionEnd(part.code, at) },
        null,
        `paint ${at}`,
      );
    }
    for (const m of part.code.matchAll(/\bObject\.assign\(\s*[\w$.[\]]+\.style\s*,\s*(?=\{)/g))
      object(part, m.index + m[0].length, null, null);

    // A style object or a table of colours kept in a constant, once something styles with it.
    for (const constant of constants(part)) {
      const typed = /\bCSSProperties\b/.test(constant.type);
      const taken = outside.get(constant.name);
      const read = styled.get(constant.name) ?? taken;
      if (!typed && read === undefined) continue;
      const { range } = constant;
      const property = read === undefined || read === "style" ? "color" : read;
      const shared = taken !== undefined || !onlyStyles(part, constant, kebab(property));
      if (part.code[range.at] === "{") object(part, range.at, null, property, shared);
      else
        values(part, property, base + range.at, range, null, `constant ${base + range.at}`, shared);
    }
    for (const { name, property, range } of numbers(part, styled)) {
      const shared = !onlyStyles(part, { name, type: "", range }, kebab(property));
      const block = `constant ${base + range.at}`;
      values(part, property, base + range.at, range, null, block, shared);
    }
    wants.push(...wanted(part, styled));
    // A component's table of icons or colours, whose entries a helper builds: `page(Mail, "#3b82f6")`.
    if (markup)
      for (const { name, range } of constants(part)) {
        if (!/(icon|colou?r|tint|tone|palette|hue)s?$/i.test(name)) continue;
        for (const string of stringsIn(part, { at: base + range.at, end: base + range.end }))
          if (
            /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(string.text) &&
            !/^\s*:/.test(part.code.slice(string.end - base + 1))
          )
            declarations.push({
              property: "color",
              value: string.text,
              at: string.at,
              valueAt: string.at,
              rule: null,
              element: null,
              number: false,
              block: `entry ${string.at}`,
              shared: true,
            });
      }
    // A function that answers a style: every object literal it can return.
    for (const m of part.code.matchAll(
      /\)\s*:\s*(?:React\.)?CSSProperties\b[^{=;]*(?:=>\s*)?|<(?:React\.)?CSSProperties>\(/g,
    )) {
      const from = m.index + m[0].length;
      const end =
        m[0].endsWith("(") || part.code[from] === "{" || part.code[from] === "("
          ? closing(part.code, m[0].endsWith("(") ? from - 1 : from)
          : expressionEnd(part.code, from);
      for (const o of part.code
        .slice(from, end)
        .matchAll(/(?:\breturn|[?:]|=>\s*\(|^\()\s*(?=\{)/g))
        object(part, from + o.index + o[0].length, null, null);
    }
    // A layer in any other object is a style on its way to one.
    for (const m of part.code.matchAll(/\bzIndex\s*:\s*(?=-?\d)/g)) {
      const at = m.index + m[0].length;
      values(
        part,
        "zIndex",
        base + m.index,
        { at, end: expressionEnd(part.code, at) },
        null,
        `entry ${base + m.index}`,
      );
    }
    // `{ icon: MailIcon, color: "#3b82f6" }`: a table entry some element is coloured from.
    for (const m of part.code.matchAll(
      /\b(color|tint|iconColor|fill|background)\s*:\s*(?=["'`])/g,
    )) {
      if (styled.get(m[1]!) === undefined && !(markup && m[1] === "color")) continue;
      const at = m.index + m[0].length;
      values(
        part,
        m[1] === "background" || m[1] === "fill" ? m[1] : "color",
        base + m.index,
        { at, end: expressionEnd(part.code, at) },
        null,
        `object ${base + opening(part.code, m.index)}`,
      );
    }

    // Markup, stylesheets and classes inside strings.
    let group: { classes: ClassToken[]; end: number } | null = null;
    let apart = 0;
    for (const string of part.strings) {
      if (string.attribute || claimed.has(string) || string.at < apart) continue;
      if (DOCUMENT.test(string.text)) {
        apart = documentEnd(part, string);
        continue;
      }
      if (/<[a-z][\w-]*(\s|>|\/>|\u0000)/i.test(string.text) && /[>]/.test(string.text)) {
        html(string.text, string.at, part);
        continue;
      }
      if (looksLikeCss(string.text) && (string.quote === "`" || SHEET.test(string.text))) {
        css(string.text, string.at);
        continue;
      }
      const list = classesIn(string.text, string.at, HOLE, false);
      if (list.length === 0) continue;
      const joined =
        group !== null && /^["'`\s+,]*$/.test(part.code.slice(group.end - base, string.at - base));
      if (joined) {
        group!.classes.push(...list);
        group!.end = string.end;
      } else {
        group = { classes: list, end: string.end };
        classes.push({ classes: group.classes, element: null });
      }
    }
  };

  const inline = (part: CodePart, range: Range, block: string) => {
    for (const string of stringsIn(part, { at: range.at + part.base, end: range.end + part.base }))
      for (const d of readInlineStyle(string.text, string.at)) fromCss(d, null, null, block);
  };

  if (kind === "style") css(text, 0);
  else if (kind === "markup") html(text, 0);
  else script(text, 0, !/^[mc]?ts$/.test(ext));

  const starts = [0];
  for (let at = text.indexOf("\n"); at !== -1; at = text.indexOf("\n", at + 1)) starts.push(at + 1);
  const line = (at: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid]! <= at) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  comments.sort((a, b) => a.at - b.at);
  return {
    path,
    text,
    kind,
    declarations: distinct(declarations),
    rules,
    elements,
    classes,
    code,
    comments,
    wants,
    line,
    column: (at) => at - starts[line(at) - 1]! + 1,
  };
}

/** One side of a choice, or a key whose value decides: `on ? "a" : "b"`, `on && "a"`, `{ "a": on }`. */
function isChosen(part: CodePart, string: StringLiteral): boolean {
  const before = part.code.slice(0, string.at - part.base - 1).trimEnd();
  return (
    /[?:]$|&&$|\|\|$/.test(before) || /^["'`]\s*:/.test(part.code.slice(string.end - part.base))
  );
}

/** A value reached twice (a constant used by two elements) is one declaration. */
function distinct(all: readonly Declaration[]): Declaration[] {
  const seen = new Set<string>();
  return all
    .filter((d) => {
      const key = `${d.valueAt}:${d.property}`;
      return !seen.has(key) && seen.add(key) !== undefined;
    })
    .sort((a, b) => a.valueAt - b.valueAt);
}

/** A page of its own, to print, mail or show in a frame: the app's theme does not reach it. */
const DOCUMENT = /^\s*(<!doctype\s+html\b|<(html|body)[\s>])/i;

/** Where the expression that builds the document ends: `"<html>" + rows + "</html>"`, or a list of lines. */
function documentEnd(part: CodePart, string: StringLiteral): number {
  const from = string.at - part.base - 1;
  const open = opening(part.code, from);
  const end = part.code[open] === "[" ? closing(part.code, open) : expressionEnd(part.code, from);
  return part.base + Math.max(end, string.end - part.base);
}

/** A string in plain quotes that is CSS from its first letter to its last, not a sentence about it. */
const SHEET = /^\s*(@[a-z-]+[^{}]*|[.#:*[]?[\w-][^{}]*)\{[^]*[};]\s*$/i;

function looksLikeCss(text: string): boolean {
  if (!/\{[^{}]*:[^{}]*[;}]/.test(text)) return false;
  const found = readCss(text).rules.flatMap((rule) => rule.declarations);
  return found.length > 0 && found.filter((d) => isProperty(d.property)).length * 2 >= found.length;
}

/** One `key: value` of an object literal, starting at `from`. */
function splitProperty(
  part: CodePart,
  from: number,
  end: number,
): { key: string | null; at: number; value: number; end: number } {
  let depth = 0;
  let stop = from;
  for (; stop < end; stop++) {
    const c = part.code[stop]!;
    if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    else if (c === "," && depth === 0) break;
  }
  const code = part.code.slice(from, stop);
  const bare = /^\s*([A-Za-z_$][\w$]*)\s*:/.exec(code);
  if (bare !== null) {
    const at = from + bare[0].indexOf(bare[1]!);
    return { key: bare[1]!, at, value: from + bare[0].length, end: stop };
  }
  const quoted = /^(\s*)(["'`])\s*\2\s*:/.exec(code);
  if (quoted !== null) {
    const at = from + quoted[1]!.length;
    const [name] = stringsIn(part, { at: part.base + at, end: part.base + stop });
    return { key: name?.text ?? null, at, value: from + quoted[0].length, end: stop };
  }
  return { key: null, at: from, value: from, end: stop };
}

/** The named entries of the object literal at `open`, offsets in the part's code. */
export function propertiesOf(
  part: CodePart,
  open: number,
): { key: string; at: number; value: number; end: number }[] {
  const end = closing(part.code, open);
  const found: { key: string; at: number; value: number; end: number }[] = [];
  for (let i = open + 1; i < end;) {
    const next = splitProperty(part, i, end);
    if (next.key !== null) found.push({ ...next, key: next.key });
    i = next.end + 1;
  }
  return found;
}

export { splitTop };
