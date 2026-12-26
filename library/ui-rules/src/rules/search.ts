/** Selectors that make the browser search the page again with everything that is put into it. */
import { splitTop } from "../read/css.js";
import { fullSelectors } from "../read/selector.js";
import type { ClassToken } from "../read/classes.js";
import type { Rule } from "../types.js";

/** `.card:has(.menu) .title`: something below an element that is asked what it holds. */
export function asksAround(selector: string): boolean {
  let asked = false;
  let depth = 0;
  let has = 0;
  for (let i = 0; i < selector.length; i++) {
    const c = selector[i]!;
    if (c === "(" || c === "[") {
      if (has === 0 && selector.startsWith(":has(", i - 4)) {
        asked = true;
        has = depth + 1;
      }
      depth++;
    } else if (c === ")" || c === "]") {
      if (depth === has) has = 0;
      depth--;
    } else if (asked && depth === 0 && /[\s>]/.test(c)) {
      // `.a:has(.b) ~ .c` looks at what stands beside, not at what lies below.
      const sign = /^[\s>+~]*/.exec(selector.slice(i))![0];
      if (i + sign.length < selector.length && !/[+~]/.test(sign)) return true;
      i += sign.length - 1;
    }
  }
  return false;
}

/** A class's variants as the selector they make, as far as `:has()` and what lies below go. */
function selectorOf({ variants }: ClassToken): string {
  let selector = "&";
  for (const variant of variants) {
    const inside = /\[(.*)\]/.exec(variant)?.[1]?.replaceAll("_", " ") ?? "*";
    if (/^(group|in)-/.test(variant)) {
      if (/^(group|in)-(not-)?has-/.test(variant)) selector = `:has(${inside}) ${selector}`;
      else if (inside.includes(":has(")) selector = `${inside} ${selector}`;
    } else if (/^(not-)?has-/.test(variant)) selector += `:has(${inside})`;
    else if (variant === "*") selector += " > *";
    else if (variant === "**") selector += " *";
    else if (variant.startsWith("[") && inside.includes("&"))
      selector = inside.replaceAll("&", selector);
  }
  return selector;
}

export const hasAround: Rule = {
  id: "has-around",
  level: "problem",
  weight: 44,
  surfaces: ["product", "standalone"],
  says: "`:has()` on an ancestor of what is styled",
  why: "With every word that arrives the browser goes through all that the ancestor holds, and a long page stutters.",
  how: "A selector with something below an element that has `:has()`, nested rules written out, or the same made of classes: `group-has-…:`, `has-[…]:*:`, `[&:has(…)_a]:`. `:has()` on the styled element itself is left alone.",
  instead: {
    product:
      "`has-[~button]:` on the part itself where the two stand side by side; else the ancestor sets a variable with `has-[button]:` and the part reads it",
    standalone:
      "`.text:has(~ .actions)` where the two stand side by side; else `.card:has(.actions) { --room: 3rem }` and `padding: var(--room, 0px)` in the part",
  },
  bad: {
    surface: "standalone",
    path: "style.css",
    text: ".card:has(> .actions) .text {\n  padding-inline-end: 3rem;\n}\n",
  },
  good: {
    surface: "standalone",
    path: "style.css",
    text: ".text:has(~ .actions) {\n  padding-inline-end: 3rem;\n}\n",
  },
  *find(source) {
    for (const rule of source.rules) {
      if (rule.declarations.length + rule.applied.length === 0) continue;
      const found = fullSelectors(rule).find(asksAround);
      if (found === undefined) continue;
      // The line that asks, where it is this rule's own: a list or a long selector takes several.
      const own = source.text.slice(rule.at).split("{", 1)[0]!.indexOf(":has(");
      yield { at: rule.at + Math.max(own, 0), found: found.slice(0, 80) };
    }
    for (const { classes } of source.classes)
      for (const c of classes)
        if (c.token.includes("has") && splitTop(selectorOf(c), ",").some((s) => asksAround(s.text)))
          yield { at: c.at, found: c.token };
  },
};
