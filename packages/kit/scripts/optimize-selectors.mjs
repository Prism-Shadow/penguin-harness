/**
 * Rewrites the selectors of compiled CSS so that Chromium looks them up fast. It files each rule
 * under the last compound of its selector, by an id, a class, an attribute or a tag. Tailwind writes
 * nested recipes as `.style-penguin :is(.pk-a, .pk-b)`, whose last compound has none of these
 * outside `:is()`: such a rule is tried on every element at every recalculation of the styles.
 *
 * Every rewritten selector matches the same elements with exactly the specificity of the one it
 * stands for (`withSpecificity`); one that can't is left as it was.
 */

import { after } from "./css-scan.mjs";

const isSpace = (ch) => /[ \t\n\r\f]/.test(ch ?? "");

function splitTopLevel(s, sep) {
  const out = [];
  let from = 0;
  for (let i = 0; i < s.length; ) {
    const next = after(s, i);
    if (s[i] === sep) {
      out.push(s.slice(from, i).trim());
      from = next;
    }
    i = next;
  }
  const tail = s.slice(from).trim();
  return tail ? [...out, tail] : out;
}

/** The text of a `:name(…)`, or undefined; one that is a list of one, if `single`. */
function inside(text, name, single = false) {
  const head = `:${name}(`;
  if (!text.startsWith(head) || after(text, head.length - 1) !== text.length) return undefined;
  const inner = text.slice(head.length, -1).trim();
  return single && splitTopLevel(inner, ",").length !== 1 ? undefined : inner;
}

const LEGACY_ELEMENT = /^:(?:before|after|first-line|first-letter)$/i;

/** The top-level simple selectors and combinators of a complex selector, as `{ text, kind }`. */
function simpleSelectors(sel) {
  const out = [];
  for (let i = 0; i < sel.length; ) {
    const from = i;
    let kind = { "[": "attribute", ".": "class", "#": "id", ":": "pseudo", "*": "any", "&": "any" }[sel[i]];
    if (kind === "attribute") i = after(sel, i);
    else if (kind === "any") i++;
    else if (isSpace(sel[i]) || /[>+~]/.test(sel[i])) {
      kind = "combinator";
      while (isSpace(sel[i]) || /[>+~]/.test(sel[i] ?? "")) i++;
    } else {
      kind ??= "type";
      if (kind !== "type") i += sel.startsWith("::", i) ? 2 : 1;
      const name = i;
      while (/[A-Za-z0-9_\\-]/.test(sel[i] ?? "")) i += /^\\[0-9a-f]{1,6} ?/i.exec(sel.slice(i))?.[0].length ?? (sel[i] === "\\" ? 2 : 1);
      if (i === name) return null;
      if (kind === "pseudo" && (sel.startsWith("::", from) || LEGACY_ELEMENT.test(sel.slice(from, i)))) kind = "element";
      if (sel[i] === "(") i = after(sel, i);
    }
    // A bracket or a string that is never closed.
    if (i > sel.length) return null;
    out.push({ text: sel.slice(from, i), kind });
  }
  return out;
}

const compareSpecificity = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
export const equalSpecificity = (a, b) => a !== null && b !== null && compareSpecificity(a, b) === 0;

const PLACE = { id: 0, class: 1, attribute: 1, pseudo: 1, type: 2, element: 2 };

/**
 * The specificity `[ids, classes, types]` of one complex selector (CSS Selectors 4), or null where it
 * can't be told, so that the caller leaves the rule alone.
 */
export function selectorSpecificity(sel) {
  const parts = simpleSelectors(sel.trim());
  if (!parts?.length) return null;
  const sum = [0, 0, 0];
  for (const { text, kind } of parts) {
    if (!(kind in PLACE)) continue;
    const [, name, inner] = (kind === "pseudo" && /^:([\w-]+)\(([\s\S]*)\)$/.exec(text)) || [];
    const of = name?.toLowerCase();
    if (of === "where") continue;
    if (/^(?:host|host-context|slotted)$/.test(of)) return null;
    // `:nth-child(1 of S)` weighs one class and its heaviest S; without S, one class.
    const nth = /^nth-(?:last-)?child$/.test(of);
    const list = nth ? /\sof(?![\w-])([\s\S]*)/i.exec(inner)?.[1] : /^(?:is|not|has)$/.test(of) ? inner : undefined;
    if (list === undefined || nth) sum[PLACE[kind]]++;
    if (list === undefined) continue;
    const weights = splitTopLevel(list, ",").map(selectorSpecificity);
    if (!weights.length || weights.includes(null)) return null;
    const heaviest = weights.sort(compareSpecificity).at(-1);
    heaviest.forEach((n, at) => (sum[at] += n));
  }
  return sum;
}

/**
 * `sel` with exactly the weight `want`, matching the same elements, or null if there is no way to
 * write it. A rule may change its form here, never its weight: the rule beside it was written
 * against that weight. Too heavy: names go into `:where()`, the ones furthest from the element
 * first. Too light: `:not(._)` adds a class and `:not(_)` a type, and no element is either.
 */
export function withSpecificity(sel, want) {
  const have = selectorSpecificity(sel);
  if (have === null || want === null || have[0] !== want[0]) return null;
  if (equalSpecificity(have, want)) return sel;
  const parts = simpleSelectors(sel.trim());
  for (const [at, kinds] of [
    [1, ["class", "attribute"]],
    [2, ["type"]],
  ]) {
    for (const part of parts) {
      if (have[at] <= want[at]) break;
      if (!kinds.includes(part.kind)) continue;
      part.text = `:where(${part.text})`;
      have[at]--;
    }
    if (have[at] > want[at]) return null;
  }
  const more = (n, name) => (n > 0 ? `:not(${name.repeat(n)})` : "");
  const pad = more(want[1] - have[1], "._") + more(1, "_").repeat(want[2] - have[2]);
  if (pad) {
    // On the element itself, after its first name: a type or `*` has to stand first.
    const subject = parts.findLastIndex((part) => part.kind === "combinator") + 1;
    parts.splice(parts[subject]?.kind === "element" ? subject : subject + 1, 0, { text: pad });
  }
  const out = parts.map((part) => part.text).join("");
  return equalSpecificity(selectorSpecificity(out), want) ? out : null;
}

/** A selector cut at its last combinator: what stands before, the combinator, the last compound. */
function splitRightmost(sel) {
  const s = sel.trim();
  let found = { prefix: "", combinator: "", right: s };
  for (let i = 0; i < s.length; ) {
    if (!isSpace(s[i]) && !/[>+~]/.test(s[i])) {
      i = after(s, i);
      continue;
    }
    const from = i;
    while (isSpace(s[i]) || /[>+~]/.test(s[i])) i++;
    found = { prefix: s.slice(0, from), combinator: s.slice(from, i).trim() || " ", right: s.slice(i) };
  }
  return found;
}

const hasCombinator = (sel) => splitRightmost(sel).combinator !== "";

/** Whether Chromium files a rule with this last compound under something, and not under "every element". */
function isBucketed(sel) {
  const parts = simpleSelectors(splitRightmost(sel).right) ?? [];
  return parts.some(
    ({ text, kind }) =>
      /^(?:id|class|attribute|type)$/.test(kind) ||
      text === ":root" ||
      // `:where(.x)` and `:is(.p .x)`, a list of one, are looked up by what is in them.
      isBucketed(inside(text, "is", true) ?? inside(text, "where", true) ?? ""),
  );
}

const ACCENT =
  /^:where\(\[class\*=["']?accent["']?\]:not\(\[data-slot\],\s*\[class\*=["']?pk-["']?\],\s*\[class\*=["']?accent-foreground["']?\]\)\)$/;
const ANIMATE =
  /^:is\(\[class~=["']?animate-in["']?\],\s*\[class~=["']?animate-out["']?\],\s*\[class\*=["']:animate-in["']\],\s*\[class\*=["']:animate-out["']\]\)$/;

/** One complex selector as one or more that are filed; as it is, where there is no way. */
function rewrite(sel, classes, depth = 0) {
  const s = sel.trim();
  if (!s || depth > 4) return [s];
  // A search for a word in every element's classes: the sheet itself knows the classes that have it.
  if (classes.accent.length && ACCENT.test(s))
    return classes.accent.map((name) => `:where(${name}:not([data-slot],[class*=pk-],[class*=accent-foreground]))`);
  if (ANIMATE.test(s)) return classes.animate;
  if (isBucketed(s)) return [s];

  const { prefix, combinator, right } = splitRightmost(s);
  const list = /^:(?:is|where)\(/.exec(right)?.[0];
  if (!list) return [s];
  const close = after(right, list.length - 1);
  const inner = right.slice(list.length, close - 1).trim();
  const tail = right.slice(close);
  const branches = splitTopLevel(inner, ",");

  // `a > :where(p, h1):last-child`: one selector for each, still in its `:where()`.
  if (list === ":where(") {
    const each = branches.map((one) => `${prefix}${combinator}:where(${one})${tail}`);
    return branches.length >= 2 && branches.length <= 30 && each.every(isBucketed) ? each : [s];
  }

  if (branches.length === 1) {
    // `:is(X)` is X.
    if (!prefix && !tail) return rewrite(inner, classes, depth + 1);
    // `:is(X > *):is(Y)` is `X > Y`, and with a space the same.
    const second = tail.startsWith(":is(") ? after(tail, 3) : 0;
    const names = second ? splitTopLevel(tail.slice(4, second - 1), ",") : [];
    const around = /^([\s\S]*?)\s*(>|\s)\*$/.exec(inner);
    if (!prefix && names.length === 1 && around && isBucketed(names[0]) && !(around[2] === ">" && hasCombinator(names[0])))
      return rewrite(`${around[1]}${around[2] === ">" ? ">" : " "}${names[0]}${tail.slice(second)}`, classes, depth + 1);
    // `a > :is(.style-penguin .b)` is `a > .b:is(.style-penguin *)`.
    const own = /^\.style-penguin ([\s\S]+)$/.exec(inner)?.[1].trim();
    return prefix && own && !hasCombinator(own) && isBucketed(own)
      ? [`${prefix}${combinator}${own}:is(.style-penguin *)${tail}`]
      : [s];
  }

  // `a :is(b, c)` is `a b, a c`, if every one of them is filed then. After `>`, `+` and `~` a branch
  // with a combinator of its own would mean something else.
  if (branches.length > 100 || branches.some((one) => splitRightmost(one).right.endsWith("*"))) return [s];
  if (/[>+~]/.test(combinator) && branches.some(hasCombinator)) return [s];
  // `:is(a, .b)` weighs as much as `.b`, whichever of the two an element is.
  const weight = selectorSpecificity(s);
  const out = branches
    .flatMap((one) => rewrite(`${prefix}${combinator}${one}${tail}`, classes, depth + 1))
    .map((one) => withSpecificity(one, weight));
  return out.length <= 120 && out.every((one) => one !== null && isBucketed(one)) ? out : [s];
}

/** The sheet's classes that the two searches above find. */
function classesOf(css) {
  const accent = new Set();
  const animate = new Set([".animate-in", ".animate-out"]);
  for (const [name, raw] of css.matchAll(/\.((?:[A-Za-z0-9_-]|\\.)+)/g)) {
    const word = raw.replace(/\\(.)/g, "$1");
    // Not the utilities that read `--ui-accent-*` themselves instead of `--accent`.
    if (
      word.includes("accent") &&
      !/pk-|accent-foreground|sidebar-accent/.test(word) &&
      !/(?:^|:)(?:bg-accent-fg|bg-accent-muted|bg-accent-tint|ring-accent-line|text-accent-fg|bg-accent-hover|accent-muted)$/.test(word)
    )
      accent.add(name);
    if (/(?:^|:)animate-(?:in|out)$/.test(word)) animate.add(name);
  }
  return { accent: [...accent].sort(), animate: [...animate].sort() };
}

const NOT_RULES =
  /^@(?:(?:-webkit-)?keyframes|font-face|property|page|font-palette-values|counter-style|position-try|font-feature-values)\b/i;

export function optimizeBlinkSelectors(css) {
  const classes = classesOf(css);
  let rewrittenRules = 0;

  function selectors(prelude) {
    const branches = splitTopLevel(prelude.trim(), ",");
    const next = branches.flatMap((branch) => {
      const weight = selectorSpecificity(branch);
      const kept = rewrite(branch, classes).map((one) => (weight === null ? null : withSpecificity(one, weight)));
      return kept.includes(null) ? [branch] : kept;
    });
    if (next.join() === branches.join()) return prelude;
    rewrittenRules++;
    return [...new Set(next)].join(",");
  }

  function block(src) {
    let out = "";
    let from = 0;
    for (let i = 0; i < src.length; ) {
      if (src[i] === "/" && src[i + 1] === "*" && !src.slice(from, i).trim()) {
        i = after(src, i);
        out += src.slice(from, i);
        from = i;
      } else if (src[i] === "{") {
        const end = after(src, i);
        const lead = /^\s*/.exec(src.slice(from, i))[0];
        const prelude = src.slice(from + lead.length, i);
        const body = src.slice(i, end);
        if (!prelude.startsWith("@")) out += lead + selectors(prelude) + body;
        else out += lead + prelude + (NOT_RULES.test(prelude) ? body : `{${block(body.slice(1, -1))}}`);
        from = i = end;
      } else {
        const next = after(src, i);
        if (src[i] === ";") {
          out += src.slice(from, next);
          from = next;
        }
        i = next;
      }
    }
    return out + src.slice(from);
  }

  return { code: block(css), rewrittenRules };
}
