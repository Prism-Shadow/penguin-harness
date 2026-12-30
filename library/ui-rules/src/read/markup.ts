/** What an element is to a rule, whichever language wrote it. */
import type { Comment, Stylesheet } from "./css.js";

/** Stands where a template's `${…}` was, one per character, so offsets hold. */
export const HOLE = "\u0000";

export interface Range {
  readonly at: number;
  readonly end: number;
}

export interface Attribute {
  readonly name: string;
  /** The literal value; `true` for a bare attribute; `null` when it is computed. */
  readonly value: string | true | null;
  readonly at: number;
  /** The value's text: inside the quotes, or inside the braces of an expression. */
  readonly range: Range;
  /** The value is code: a JSX expression or an `on…` handler. */
  readonly code: boolean;
}

export type Child =
  | { readonly kind: "element"; readonly element: Element }
  | { readonly kind: "text"; readonly at: number; readonly text: string }
  | { readonly kind: "code"; readonly range: Range };

export interface Element {
  /** `div`, `Button`, `motion.div`; empty for a fragment. */
  readonly tag: string;
  readonly language: "html" | "jsx";
  readonly attributes: readonly Attribute[];
  /** Attributes come in through a spread, so a missing one may be there. */
  readonly spread: boolean;
  readonly at: number;
  /** Where its opening tag ends. */
  readonly open: number;
  readonly parent: Element | null;
  readonly children: Child[];
}

/** The attribute as written in either language: `class` finds `className`, `onclick` finds `onClick`. */
export function attribute(element: Element, name: string): Attribute | undefined {
  const wanted = name.toLowerCase();
  return element.attributes.find((a) => {
    const have = a.name.toLowerCase();
    return have === wanted || (wanted === "class" && have === "classname");
  });
}

export function* ancestors(element: Element): Iterable<Element> {
  for (let up = element.parent; up !== null; up = up.parent) yield up;
}

const VOID = new Set("area base br col embed hr img input link meta source track wbr".split(" "));
const RAW = new Set(["script", "style", "textarea", "title"]);

export interface HtmlDocument {
  readonly elements: readonly Element[];
  readonly comments: readonly Comment[];
  readonly styles: readonly { readonly text: string; readonly at: number }[];
  readonly scripts: readonly { readonly text: string; readonly at: number }[];
}

/** Reads HTML, or the HTML in a template string whose `${…}` are {@link HOLE}s. */
export function readHtml(html: string, base = 0): HtmlDocument {
  const elements: Element[] = [];
  const comments: Comment[] = [];
  const styles: { text: string; at: number }[] = [];
  const scripts: { text: string; at: number }[] = [];
  const open: Element[] = [];
  const top = () => open[open.length - 1] ?? null;
  let i = 0;
  const text = (end: number) => {
    const piece = html.slice(i, end);
    if (piece.trim() !== "") top()?.children.push({ kind: "text", at: base + i, text: piece });
  };
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt === -1) {
      text(html.length);
      break;
    }
    if (html.startsWith("<!--", lt)) {
      text(lt);
      const close = html.indexOf("-->", lt + 4);
      const end = close === -1 ? html.length : close + 3;
      comments.push({ at: base + lt, end: base + end, text: html.slice(lt, end) });
      i = end;
      continue;
    }
    const name = /^<(\/?)([a-zA-Z][\w:-]*)/.exec(html.slice(lt, lt + 80));
    if (name === null) {
      text(lt + 1);
      i = lt + 1;
      continue;
    }
    text(lt);
    const tag = name[2]!.toLowerCase();
    let at = lt + name[0].length;
    if (name[1] === "/") {
      const from = open.map((e) => e.tag).lastIndexOf(tag);
      if (from !== -1) open.length = from;
      const gt = html.indexOf(">", at);
      i = gt === -1 ? html.length : gt + 1;
      continue;
    }
    const attributes: Attribute[] = [];
    let spread = false;
    let closed = false;
    while (at < html.length) {
      const c = html[at]!;
      if (c === ">") {
        at++;
        break;
      }
      if (c === "/" || /\s/.test(c)) {
        closed = c === "/";
        at++;
        continue;
      }
      if (c === HOLE) {
        spread = true;
        while (html[at] === HOLE) at++;
        continue;
      }
      const start = at;
      while (at < html.length && !/[\s=>/]/.test(html[at]!)) at++;
      if (at === start) {
        at++;
        continue;
      }
      const attr = html.slice(start, at);
      let next = at;
      while (/\s/.test(html[next] ?? "")) next++;
      let range = { at: base + at, end: base + at };
      let value: string | true | null = true;
      if (html[next] === "=") {
        at = next + 1;
        while (/\s/.test(html[at] ?? "")) at++;
        const quote = html[at];
        let end: number;
        if (quote === '"' || quote === "'") {
          at++;
          end = html.indexOf(quote, at);
          if (end === -1) end = html.length;
          range = { at: base + at, end: base + end };
          value = html.slice(at, end);
          at = end + 1;
        } else {
          end = at;
          while (end < html.length && !/[\s>]/.test(html[end]!)) end++;
          range = { at: base + at, end: base + end };
          value = html.slice(at, end);
          at = end;
        }
      }
      attributes.push({
        name: attr,
        value:
          typeof value === "string" && value !== "" && [...value].every((ch) => ch === HOLE)
            ? null
            : value,
        at: base + start,
        range,
        code: /^on[a-z]+$/i.test(attr),
      });
    }
    const element: Element = {
      tag,
      language: "html",
      attributes,
      spread,
      at: base + lt,
      open: base + at,
      parent: top(),
      children: [],
    };
    elements.push(element);
    top()?.children.push({ kind: "element", element });
    i = at;
    if (RAW.has(tag)) {
      const close = html.toLowerCase().indexOf(`</${tag}`, at);
      const end = close === -1 ? html.length : close;
      const body = { text: html.slice(at, end), at: base + at };
      const type = attribute(element, "type")?.value;
      if (tag === "style") styles.push(body);
      else if (
        tag === "script" &&
        (typeof type !== "string" || /^(module|(text|application)\/(java|ecma)script)$/i.test(type))
      )
        scripts.push(body);
      i = end;
    } else if (!VOID.has(tag) && !closed) open.push(element);
  }
  return { elements, comments, styles, scripts };
}

export type { Stylesheet };
