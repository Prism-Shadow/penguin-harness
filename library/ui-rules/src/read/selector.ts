/** Selectors as what they ask of an element, far enough to say that two rules meet on one. */
import { splitTop, writtenOut, type CssRule } from "./css.js";
import { ancestors, attribute, HOLE, type Element } from "./markup.js";

/** One element's part of a selector: `button.primary:hover::before`. */
export interface Compound {
  /** Tag, classes, ids and attributes: `button`, `.primary`, `[disabled]`. */
  readonly marks: readonly string[];
  /** `:hover`, `:not(.off)`, `+ .on`, beside which it stands: true only at times, or of some. */
  readonly states: readonly string[];
  readonly pseudo: string;
  /** What is written after it must be its own child: `.bar > .tab`. */
  readonly direct?: true;
}

export interface Selector {
  /** The element the rule styles. */
  readonly subject: Compound;
  /** What it lies in, nearest first; what stands beside a part is one of that part's states. */
  readonly around: readonly Compound[];
  readonly weight: number;
}

/** What stands in brackets, brackets of its own included. */
const INSIDE = String.raw`(?:[^()]|\((?:[^()]|\([^()]*\))*\))*`;
/** `:where(:hover:not(.off))`, `:is(.a)`: one thing asked of the same element, only put otherwise. */
const SAME = new RegExp(String.raw`:(?:where|is)\(((?:[^()\s,>+~]|\([^()]*\))*)\)`, "g");

function compound(text: string): Compound & { readonly states: string[]; direct?: true } {
  const marks: string[] = [];
  const states: string[] = [];
  let pseudo = "";
  for (const m of text
    .replace(SAME, "$1")
    .matchAll(/::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?|[.#][\w-]+|\[[^\]]*\]|[a-zA-Z][\w-]*/g)) {
    const part = m[0];
    if (/^::|^:(before|after)$/.test(part)) pseudo = part.replace(/^:+/, "");
    else if (part === ":root") marks.push("html");
    else if (part.startsWith(":")) states.push(part);
    else marks.push(/^[a-zA-Z]/.test(part) ? part.toLowerCase() : part);
  }
  return { marks, states, pseudo };
}

export function parseSelector(text: string): Selector {
  const parts: ReturnType<typeof compound>[] = [];
  let depth = 0;
  let from = 0;
  let sibling = "";
  let last = "";
  const push = (end: number, next: string) => {
    const piece = text.slice(from, end).trim();
    if (piece !== "") {
      const part = compound(piece);
      // `.a + .b`: what stood before the sign is beside the element, not around it.
      if (sibling !== "") {
        const beside = parts.pop()!;
        part.states.push(...beside.states.filter((s) => /^[+~]/.test(s)), `${sibling}${last}`);
      }
      parts.push(part);
      last = piece;
      sibling = "";
    }
    if (/[+~]/.test(next)) sibling = next;
    else if (next === ">" && parts.length > 0) parts[parts.length - 1]!.direct = true;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    else if (depth === 0 && /[\s>+~]/.test(c)) {
      push(i, c);
      from = i + 1;
    }
  }
  push(text.length, "");
  const [subject = { marks: [], states: [], pseudo: "" }, ...around] = parts.reverse();
  return { subject, around, weight: specificity(text) };
}

/** What stands in brackets of a selector asks something of its own. */
const ASKS = new RegExp(String.raw`:(is|not|has|where|nth-[\w-]+)\((${INSIDE})\)`, "g");

/** Id, class and tag counts of a selector, as one comparable number. */
export function specificity(selector: string): number {
  let weight = 0;
  const bare = selector
    .replace(/\[[^\]]*\]/g, () => ((weight += 100), " "))
    .replace(ASKS, (_, name: string, inside: string) => {
      // `:nth-child(2n + 1 of .row)`: one for itself, and what follows `of`.
      const isNth = name.startsWith("nth-");
      const asked = isNth ? (/\bof\s([\s\S]*)$/.exec(inside)?.[1] ?? "") : inside;
      if (isNth) weight += 100;
      if (name !== "where" && asked.trim() !== "")
        weight += Math.max(...splitTop(asked, ",").map((one) => specificity(one.text)));
      return " ";
    });
  const count = (of: RegExp) => bare.match(of)?.length ?? 0;
  const tags = count(/(?<![\w.#:-])[a-z][\w-]*|::[\w-]+/gi);
  return weight + count(/#[\w-]+/g) * 10_000 + count(/\.[\w-]+|(?<!:):(?!:)[\w-]+/g) * 100 + tags;
}

/** A rule's selectors with the rules they are nested in written out. */
export function fullSelectors(rule: CssRule): string[] {
  let outer = [""];
  for (const parent of [...rule.parents, null]) {
    const own =
      parent === null ? rule.selectors : splitTop(parent, ",").flatMap((p) => writtenOut(p.text));
    outer = outer.flatMap((above) =>
      own.map((s) =>
        above === "" ? s : s.includes("&") ? s.replaceAll("&", above) : `${above} ${s}`,
      ),
    );
    // `& + &` doubles the text with every level: longer than this, nobody means it.
    if (rule.parents.length > 0) outer = outer.filter((s) => s.length < 400);
    outer = outer.slice(0, 24);
  }
  return outer;
}

const classLists = new WeakMap<Element, readonly string[]>();
/** The classes an element is written with; those it only gets from a script are not known. */
export function classesOf(element: Element): readonly string[] {
  let list = classLists.get(element);
  if (list === undefined) {
    const value = attribute(element, "class")?.value;
    list =
      typeof value === "string"
        ? value.split(/\s+/).filter((c) => c !== "" && !c.includes(HOLE))
        : [];
    classLists.set(element, list);
  }
  return list;
}

/** Whether the element, as written, is one the compound asks for. */
export function fits(element: Element, { marks }: Compound): boolean {
  return marks.every((mark) => {
    if (mark.startsWith(".")) return classesOf(element).includes(mark.slice(1));
    if (mark.startsWith("#")) return attribute(element, "id")?.value === mark.slice(1);
    if (mark.startsWith("[")) {
      const name = /^\[\s*([\w-]+)/.exec(mark)?.[1] ?? "";
      const wanted = /=\s*["']?([^"'\]]*)["']?\s*\]$/.exec(mark)?.[1];
      const have = attribute(element, name)?.value;
      return have !== undefined && (wanted === undefined || have === null || have === wanted);
    }
    return element.tag.toLowerCase() === mark;
  });
}

/** Whether the element also lies where the selector asks, each part somewhere around it in order. */
export function matches(element: Element, { subject, around }: Selector): boolean {
  if (!fits(element, subject)) return false;
  let next = 0;
  for (const up of ancestors(element)) {
    if (next === around.length) return true;
    if (fits(up, around[next]!)) next++;
  }
  // The page's own frame is not written in a fragment, so a part that asks for it holds.
  return around
    .slice(next)
    .every((c) => c.marks.every((m) => /^(html|body|main|#app|#root)$/.test(m)));
}
