/**
 * Post-processes compiled Tailwind CSS v4 / LightningCSS output to move universal-bucket
 * `:is(...)` / `:where(...)` / substring `[class*=...]` selectors into Blink's O(1)
 * class/tag/attribute RuleSet buckets without changing CSS matching semantics or cascade order.
 *
 * Why: Blink buckets every rule by its rightmost compound selector. Nested `.style-penguin { ... }`
 * rules compiled by Tailwind v4 produce `.style-penguin :is(.pk-a, .pk-b, ...)`,
 * `:where([data-slot=...]) :is(.style-penguin .pk-foo)`, `:is(.style-penguin .pk-foo > *):is(svg)`,
 * and `.style-penguin .pk-typography :where(p)`. Because the rightmost compound has no top-level
 * class/tag/attribute/id outside `:is(...)`/`:where(...)`, Chromium places all of them in
 * `universal_rules_` and evaluates every rule against every DOM element on every style recalc.
 *
 * Every rewritten selector keeps the exact specificity of the one it stands for
 * (`withSpecificity`); one that can't is left as it was.
 */

function isSpace(ch) {
  return ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f";
}

function splitTopLevel(str, sep) {
  const out = [];
  let cur = "";
  let paren = 0;
  let bracket = 0;
  let quote = "";
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && i + 1 < str.length) cur += str[++i];
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < str.length) {
      cur += ch + str[++i];
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
    if (ch === sep && paren === 0 && bracket === 0) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  const tail = cur.trim();
  if (tail) out.push(tail);
  return out;
}

/** Find index of matching ')' for '(' at `openIdx`, respecting quotes/escapes. */
function findMatchingParen(str, openIdx) {
  let depth = 0;
  let quote = "";
  for (let i = openIdx; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === "\\" && i + 1 < str.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < str.length) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Find index of matching `]` for `[` at `openIdx`, respecting quotes/escapes. */
function findMatchingBracket(str, openIdx) {
  let quote = "";
  for (let i = openIdx + 1; i < str.length; i++) {
    const ch = str[i];
    if (ch === "\\") i++;
    else if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "]") return i;
  }
  return -1;
}

function compareSpecificity(a, b) {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

export function equalSpecificity(a, b) {
  return a !== null && b !== null && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
}

const LEGACY_PSEUDO_ELEMENTS = new Set(["before", "after", "first-line", "first-letter"]);

/**
 * Compute CSS Selectors Level 4 specificity `[ids, classes, types]` for a single complex selector,
 * or return `null` when a construct's specificity cannot be proven so callers bail out safely.
 */
export function selectorSpecificity(sel) {
  const s = sel.trim();
  if (!s) return null;
  let ids = 0;
  let classes = 0;
  let types = 0;
  let i = 0;
  const n = s.length;
  const skipIdent = () => {
    const start = i;
    while (i < n) {
      const c = s[i];
      if (c === "\\" && i + 1 < n) {
        const hex = s.slice(i + 1).match(/^[0-9a-fA-F]{1,6} ?/);
        if (hex) {
          i += 1 + hex[0].length;
          continue;
        }
        i += 2;
        continue;
      }
      if (/[A-Za-z0-9_-]/.test(c)) {
        i++;
        continue;
      }
      break;
    }
    return s.slice(start, i);
  };
  while (i < n) {
    const ch = s[i];
    if (/\s/.test(ch) || ch === ">" || ch === "+" || ch === "~" || ch === "*" || ch === "&") {
      i++;
      continue;
    }
    if (ch === "#") {
      i++;
      if (!skipIdent()) return null;
      ids++;
      continue;
    }
    if (ch === ".") {
      i++;
      if (!skipIdent()) return null;
      classes++;
      continue;
    }
    if (ch === "[") {
      const end = findMatchingBracket(s, i);
      if (end < 0) return null;
      classes++;
      i = end + 1;
      continue;
    }
    if (ch === ":") {
      const doubleColon = s[i + 1] === ":";
      i += doubleColon ? 2 : 1;
      const name = skipIdent().toLowerCase();
      if (!name) return null;
      if (s[i] === "(") {
        const end = findMatchingParen(s, i);
        if (end < 0) return null;
        const inner = s.slice(i + 1, end);
        i = end + 1;
        if (doubleColon) {
          types++;
        } else if (name === "where") {
          // :where(...) always contributes (0, 0, 0)
        } else if (/^(?:is|not|has|nth-child|nth-last-child)$/.test(name)) {
          // `:nth-child(1 of S)` weighs one class and its heaviest S; without S, one class.
          const nth = name.startsWith("nth-");
          const of = nth ? /\sof(?![\w-])/i.exec(inner) : null;
          if (nth) classes++;
          if (nth && of === null) continue;
          const args = splitTopLevel(of ? inner.slice(of.index + of[0].length) : inner, ",");
          if (args.length === 0) return null;
          let max = [0, 0, 0];
          for (const arg of args) {
            const sp = selectorSpecificity(arg);
            if (sp === null) return null;
            if (compareSpecificity(sp, max) > 0) max = sp;
          }
          ids += max[0];
          classes += max[1];
          types += max[2];
        } else if (name === "host" || name === "host-context" || name === "slotted") {
          return null;
        } else {
          classes++;
        }
      } else if (doubleColon || LEGACY_PSEUDO_ELEMENTS.has(name)) {
        types++;
      } else {
        classes++;
      }
      continue;
    }
    if (/[A-Za-z_\\-]/.test(ch)) {
      const ident = skipIdent();
      if (!ident) return null;
      if (s[i] === "|") {
        i++;
        if (s[i] === "*") i++;
        else if (skipIdent()) types++;
        else return null;
      } else {
        types++;
      }
      continue;
    }
    return null;
  }
  return [ids, classes, types];
}

/** The top-level simple selectors and combinators of a complex selector, as `{ text, kind }`. */
function simpleSelectors(sel) {
  const out = [];
  let i = 0;
  while (i < sel.length) {
    const start = i;
    const ch = sel[i];
    let kind = "combinator";
    if (ch === "[") {
      i = findMatchingBracket(sel, i) + 1;
      kind = "class";
    } else if (/[.#:A-Za-z_\\-]/.test(ch)) {
      const pseudo = ch === ":";
      const element = pseudo && (sel[i + 1] === ":" || /^:(?:before|after|first-line|first-letter)\b/.test(sel.slice(i)));
      kind = pseudo ? (element ? "element" : "pseudo") : ch === "." ? "class" : ch === "#" ? "id" : "type";
      i += pseudo && sel[i + 1] === ":" ? 2 : /[.#:]/.test(ch) ? 1 : 0;
      while (i < sel.length && /[A-Za-z0-9_\\-]/.test(sel[i])) i += sel[i] === "\\" ? 2 : 1;
      if (pseudo && sel[i] === "(") i = findMatchingParen(sel, i) + 1;
    } else {
      i++;
      if (ch === "*") kind = "any";
    }
    if (i <= start) return null;
    out.push({ text: sel.slice(start, i), kind });
  }
  return out;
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
  if (parts === null) return null;
  for (const [at, kind] of [
    [1, "class"],
    [2, "type"],
  ]) {
    for (const part of parts) {
      if (have[at] <= want[at]) break;
      if (part.kind !== kind) continue;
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

/**
 * Split a complex selector into `{ prefix, combinator, right }` at the LAST top-level combinator.
 * `prefix` does not include the combinator; `combinator` is `" "`, `">"`, `"+"`, `"~"`, or `""`.
 */
function splitRightmost(sel) {
  const s = sel.trim();
  let paren = 0;
  let bracket = 0;
  let quote = "";
  let lastCombStart = -1;
  let lastCombEnd = -1;
  let lastCombChar = "";

  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === "\\" && i + 1 < s.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < s.length) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") {
      paren++;
      continue;
    }
    if (ch === ")") {
      paren--;
      continue;
    }
    if (ch === "[") {
      bracket++;
      continue;
    }
    if (ch === "]") {
      bracket--;
      continue;
    }
    if (paren !== 0 || bracket !== 0) continue;

    if (ch === ">" || ch === "+" || ch === "~") {
      let start = i;
      while (start > 0 && isSpace(s[start - 1])) start--;
      let end = i + 1;
      while (end < s.length && isSpace(s[end])) end++;
      lastCombStart = start;
      lastCombEnd = end;
      lastCombChar = ch;
      i = end - 1;
    } else if (isSpace(ch)) {
      const start = i;
      let end = i + 1;
      while (end < s.length && isSpace(s[end])) end++;
      if (end < s.length && (s[end] === ">" || s[end] === "+" || s[end] === "~")) {
        const comb = s[end];
        end++;
        while (end < s.length && isSpace(s[end])) end++;
        lastCombStart = start;
        lastCombEnd = end;
        lastCombChar = comb;
      } else if (end < s.length) {
        lastCombStart = start;
        lastCombEnd = end;
        lastCombChar = " ";
      }
      i = end - 1;
    }
  }

  if (lastCombStart === -1) {
    return { prefix: "", combinator: "", right: s };
  }
  return {
    prefix: s.slice(0, lastCombStart),
    combinator: lastCombChar,
    right: s.slice(lastCombEnd),
  };
}

/** True if selector has any top-level combinator (` `, `>`, `+`, `~`). */
function hasCombinator(sel) {
  return splitRightmost(sel).combinator !== "";
}

/**
 * Classify which Blink RuleSet bucket a compound selector lands in.
 * Returns `"id" | "class" | "attr" | "tag" | "root" | "UNIVERSAL"`.
 */
function bucketOfCompound(compound) {
  let top = "";
  let paren = 0;
  let bracket = 0;
  let quote = "";
  for (let i = 0; i < compound.length; i++) {
    const ch = compound[i];
    if (quote) {
      if (ch === "\\" && i + 1 < compound.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < compound.length) {
      if (paren === 0 && bracket === 0) top += ch + compound[i + 1];
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") {
      if (paren === 0 && bracket === 0) top += "(";
      paren++;
      continue;
    }
    if (ch === ")") {
      paren--;
      if (paren === 0 && bracket === 0) top += ")";
      continue;
    }
    if (paren > 0) continue;
    if (ch === "[") {
      if (bracket === 0) top += "[";
      bracket++;
      continue;
    }
    if (ch === "]") {
      bracket--;
      if (bracket === 0) top += "]";
      continue;
    }
    if (bracket > 0) continue;
    top += ch;
  }

  // Strip pseudo-elements at the end (e.g. ::before, :after) when inspecting element-level tokens,
  // except remember rules ending ONLY in a pseudo-element have no element bucket.
  if (/#[A-Za-z0-9_\\-]/.test(top)) return "id";
  if (/\.[A-Za-z0-9_\\-]/.test(top)) return "class";
  if (/\[/.test(top)) return "attr";
  if (/^[A-Za-z]/.test(top)) return "tag";
  if (top.includes(":root")) return "root";
  // `:where(.x)` and `:is(.p .x)`, a list of one, are looked up by what is in them (Chromium 149:
  // 1 match attempt for `:where(.x)`, one per element of the page for `:where(.x, .y)`).
  for (const { text } of simpleSelectors(compound) ?? []) {
    const inner = /^:(?:is|where)\(([\s\S]*)\)$/.exec(text)?.[1];
    if (!inner || splitTopLevel(inner, ",").length !== 1) continue;
    const bucket = bucketOfCompound(splitRightmost(inner).right);
    if (bucket !== "UNIVERSAL") return bucket;
  }
  return "UNIVERSAL";
}

function isBucketed(sel) {
  return bucketOfCompound(splitRightmost(sel).right) !== "UNIVERSAL";
}

/**
 * Rewrite one single complex selector into 1 or more Blink-bucketed selectors.
 * Only modifies selectors whose rightmost compound currently lands in `UNIVERSAL`.
 */
function rewriteSingleSelector(sel, context, depth = 0) {
  const s = sel.trim();
  if (!s || depth > 4) return [s];

  // Special case 1: `:where([class*=accent]:not([data-slot],[class*=pk-],[class*=accent-foreground]))`
  // Replace substring scan on every DOM node with explicit class-bucketed selectors collected
  // from the stylesheet itself.
  if (
    context.accentClasses &&
    context.accentClasses.length > 0 &&
    /^:where\(\[class\*=["']?accent["']?\]:not\(\[data-slot\],\s*\[class\*=["']?pk-["']?\],\s*\[class\*=["']?accent-foreground["']?\]\)\)$/.test(
      s,
    )
  ) {
    return context.accentClasses.map(
      (cls) => `:where(${cls}:not([data-slot],[class*=pk-],[class*=accent-foreground]))`,
    );
  }

  // Special case 2: tw-animate-css `:is([class~=animate-in],[class~=animate-out],[class*=":animate-in"],[class*=":animate-out"])`
  if (
    context.animateClasses &&
    context.animateClasses.length > 0 &&
    /^:is\(\[class~=["']?animate-in["']?\],\s*\[class~=["']?animate-out["']?\],\s*\[class\*=["']:animate-in["']\],\s*\[class\*=["']:animate-out["']\]\)$/.test(
      s,
    )
  ) {
    return context.animateClasses;
  }

  const { prefix, combinator, right } = splitRightmost(s);
  if (bucketOfCompound(right) !== "UNIVERSAL") {
    return [s];
  }

  // Pattern A: `:is(X>*):is(Y)<tail>` or `:is(X *):is(Y)<tail>` (Tailwind `*:[svg]:...`, `**:[...]:...`)
  // and Pattern E: single-argument top-level `:is(X)` (e.g. `:is(.style-penguin .pk-alert>*)`)
  // -> `X` so Blink's ancestor Bloom filter can fast-reject on `.pk-alert` without entering `:is(...)`.
  if (!prefix && right.startsWith(":is(")) {
    const close1 = findMatchingParen(right, 3);
    if (close1 === right.length - 1 && close1 > 4) {
      const inner1 = right.slice(4, close1).trim();
      if (splitTopLevel(inner1, ",").length === 1) {
        return rewriteSingleSelector(inner1, context, depth + 1);
      }
    }
    if (close1 > 4 && right.slice(close1 + 1).startsWith(":is(")) {
      const inner1 = right.slice(4, close1).trim();
      const open2 = close1 + 4;
      const close2 = findMatchingParen(right, open2);
      if (close2 > open2) {
        const inner2 = right.slice(open2 + 1, close2).trim();
        const tail = right.slice(close2 + 1);
        const branches1 = splitTopLevel(inner1, ",");
        const branches2 = splitTopLevel(inner2, ",");
        if (branches1.length === 1 && branches2.length === 1) {
          const b1 = branches1[0];
          const b2 = branches2[0];
          if (b1.endsWith(">*") && !hasCombinator(b2) && isBucketed(b2)) {
            const rewritten = `${b1.slice(0, -2).trim()}>${b2}${tail}`;
            return rewriteSingleSelector(rewritten, context, depth + 1);
          }
          if (/\s\*$/.test(b1) && isBucketed(b2)) {
            const rewritten = `${b1.slice(0, -1).trim()} ${b2}${tail}`;
            return rewriteSingleSelector(rewritten, context, depth + 1);
          }
        }
      }
    }
  }

  // Pattern B: `<prefix><comb>:is(.style-penguin <compound>)<tail>`
  // Exact equivalence: `<prefix><comb><compound>:is(.style-penguin *)<tail>`
  // Works for ALL combinators (` `, `>`, `+`, `~`) and preserves exact specificity & DOM order.
  if (prefix && right.startsWith(":is(")) {
    const close = findMatchingParen(right, 3);
    if (close > 4) {
      const inner = right.slice(4, close).trim();
      const tail = right.slice(close + 1);
      if (splitTopLevel(inner, ",").length === 1 && inner.startsWith(".style-penguin ")) {
        const restInner = inner.slice(".style-penguin ".length).trim();
        if (restInner && !hasCombinator(restInner) && bucketOfCompound(restInner) !== "UNIVERSAL") {
          const rewritten = `${prefix}${combinator}${restInner}:is(.style-penguin *)${tail}`;
          return [rewritten];
        }
      }
    }
  }

  // Pattern C: `[<prefix><comb>]:is(b1, b2, ...)<tail>` -> flat list of bucketed selectors
  if (right.startsWith(":is(")) {
    const close = findMatchingParen(right, 3);
    if (close > 4) {
      const inner = right.slice(4, close).trim();
      const tail = right.slice(close + 1);
      const branches = splitTopLevel(inner, ",");
      if (branches.length >= 2 && branches.length <= 100) {
        // When prefix ends with `>`, `+`, `~`, every branch must be a single compound selector
        // (no combinators inside) so `<prefix><comb><branch>` has identical semantics.
        const nonDescendantComb = combinator && combinator !== " ";
        const safeCombinators = !nonDescendantComb || branches.every((b) => !hasCombinator(b));
        // Only expand if every branch can be bucketed (or recursively expanded to bucketed)
        // and no branch is `*` or ends in `*`.
        const noStarTail = branches.every((b) => {
          const r = splitRightmost(b).right;
          return r !== "*" && !r.endsWith("*");
        });
        if (safeCombinators && noStarTail) {
          const weight = selectorSpecificity(s);
          const expanded = [];
          let allBucketed = true;
          for (const b of branches) {
            const candidate = prefix ? `${prefix}${combinator}${b}${tail}` : `${b}${tail}`;
            const sub = rewriteSingleSelector(candidate, context, depth + 1);
            for (const item of sub) {
              // `:is(a, .b)` weighs as much as `.b`, whichever of the two an element is.
              const kept = withSpecificity(item, weight);
              if (kept === null || !isBucketed(kept)) {
                allBucketed = false;
                break;
              }
              expanded.push(kept);
            }
            if (!allBucketed || expanded.length > 120) break;
          }
          if (allBucketed && expanded.length > 0 && expanded.length <= 120) {
            return expanded;
          }
        }
      }
    }
  }

  // Pattern D: `[<prefix><comb>]:where(b1, b2, ...)<tail>` -> one selector for each, still in its
  // `:where()`: a list of one is looked up fast and weighs what the list weighed.
  // e.g. `.style-penguin .pk-markdown>:where(p,h1):last-child` -> `...>:where(p):last-child, ...`
  if (right.startsWith(":where(")) {
    const close = findMatchingParen(right, 6);
    const branches = splitTopLevel(right.slice(7, close), ",");
    if (branches.length >= 2 && branches.length <= 30) {
      const expanded = branches.map(
        (b) => `${prefix}${combinator}:where(${b})${right.slice(close + 1)}`,
      );
      if (expanded.every(isBucketed)) return expanded;
    }
  }

  return [s];
}

/**
 * Scan compiled CSS to collect all class names matching a predicate, for replacing
 * universal substring `[class*=...]` selectors with exact O(1) class-bucketed rules.
 */
function collectMatchingClasses(css) {
  const accentSet = new Set();
  const animateSet = new Set([".animate-in", ".animate-out"]);
  // Match CSS class tokens like `.bg-accent`, `.bg-accent\/10`, `.hover\:bg-accent`, etc.
  const re = /\.((?:[A-Za-z0-9_-]|\\.)+)/g;
  let m;
  while ((m = re.exec(css)) !== null) {
    const raw = m[1];
    const unescaped = raw.replace(/\\(.)/g, "$1");
    if (
      unescaped.includes("accent") &&
      !unescaped.includes("pk-") &&
      !unescaped.includes("accent-foreground") &&
      !unescaped.includes("sidebar-accent") &&
      // Skip theme-unrelated utility families that read --ui-accent-* directly instead of --accent
      !/(?:^|:)(?:bg-accent-fg|bg-accent-muted|bg-accent-tint|ring-accent-line|text-accent-fg|bg-accent-hover|accent-muted)$/.test(
        unescaped,
      )
    ) {
      accentSet.add(`.${raw}`);
    }
    if (/(?:^|:)animate-(?:in|out)$/.test(unescaped)) {
      animateSet.add(`.${raw}`);
    }
  }
  return {
    accentClasses: [...accentSet].sort(),
    animateClasses: [...animateSet].sort(),
  };
}

const SKIP_BLOCK_ATRULES = new Set([
  "keyframes",
  "-webkit-keyframes",
  "font-face",
  "property",
  "page",
  "font-palette-values",
  "counter-style",
  "position-try",
  "font-feature-values",
]);

/**
 * Rewrite a compiled CSS string, moving universal-bucket selectors into Blink's O(1)
 * class/tag/attribute buckets.
 */
export function optimizeBlinkSelectors(css) {
  const { accentClasses, animateClasses } = collectMatchingClasses(css);
  let rewrittenRules = 0;

  function transformBlock(src, start, end, currentLayer) {
    let out = "";
    let i = start;
    while (i < end) {
      // Preserve whitespace & comments verbatim
      const wsStart = i;
      while (i < end) {
        if (isSpace(src[i])) {
          i++;
        } else if (src[i] === "/" && src[i + 1] === "*") {
          const close = src.indexOf("*/", i + 2);
          i = close < 0 || close + 2 > end ? end : close + 2;
        } else {
          break;
        }
      }
      if (i > wsStart) out += src.slice(wsStart, i);
      if (i >= end) break;

      // Read prelude up to `{` or `;`
      const preludeStart = i;
      let paren = 0;
      let bracket = 0;
      let quote = "";
      while (i < end) {
        const ch = src[i];
        if (quote) {
          if (ch === "\\" && i + 1 < end) i += 2;
          else {
            if (ch === quote) quote = "";
            i++;
          }
          continue;
        }
        if (ch === "\\" && i + 1 < end) {
          i += 2;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          i++;
          continue;
        }
        if (ch === "/" && src[i + 1] === "*") {
          const close = src.indexOf("*/", i + 2);
          i = close < 0 || close + 2 > end ? end : close + 2;
          continue;
        }
        if (ch === "(") paren++;
        else if (ch === ")") paren--;
        else if (ch === "[") bracket++;
        else if (ch === "]") bracket--;
        if (paren === 0 && bracket === 0 && (ch === "{" || ch === ";" || ch === "}")) {
          break;
        }
        i++;
      }

      if (i >= end) {
        out += src.slice(preludeStart, end);
        break;
      }

      const delim = src[i];
      if (delim === ";" || delim === "}") {
        out += src.slice(preludeStart, i + 1);
        i++;
        continue;
      }

      // delim === '{': find matching '}'
      const prelude = src.slice(preludeStart, i);
      const bodyStart = i + 1;
      let depth = 1;
      i++;
      quote = "";
      while (i < end && depth > 0) {
        const ch = src[i];
        if (quote) {
          if (ch === "\\" && i + 1 < end) i += 2;
          else {
            if (ch === quote) quote = "";
            i++;
          }
          continue;
        }
        if (ch === "\\" && i + 1 < end) {
          i += 2;
          continue;
        }
        if (ch === '"' || ch === "'") {
          quote = ch;
          i++;
          continue;
        }
        if (ch === "/" && src[i + 1] === "*") {
          const close = src.indexOf("*/", i + 2);
          i = close < 0 || close + 2 > end ? end : close + 2;
          continue;
        }
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
        i++;
      }
      const bodyEnd = i - 1;

      const trimmedPrelude = prelude.trim();
      if (trimmedPrelude.startsWith("@")) {
        const atMatch = trimmedPrelude.match(/^@([A-Za-z0-9_-]+)/);
        const atName = atMatch ? atMatch[1].toLowerCase() : "";
        if (SKIP_BLOCK_ATRULES.has(atName)) {
          out += src.slice(preludeStart, i);
        } else {
          let nextLayer = currentLayer;
          if (atName === "layer") {
            nextLayer = trimmedPrelude.slice("@layer".length).trim();
          }
          out += prelude + "{" + transformBlock(src, bodyStart, bodyEnd, nextLayer) + "}";
        }
      } else {
        // Style rule: optimize its selector list
        const context = { layer: currentLayer, accentClasses, animateClasses };
        const originalBranches = splitTopLevel(trimmedPrelude, ",");
        let changed = false;
        const nextBranches = [];
        for (const branch of originalBranches) {
          const weight = selectorSpecificity(branch.trim());
          const kept = rewriteSingleSelector(branch, context).map((r) =>
            weight === null ? null : withSpecificity(r, weight),
          );
          const rewritten = kept.includes(null) ? [branch] : kept;
          if (rewritten.length !== 1 || rewritten[0] !== branch) {
            changed = true;
          }
          for (const r of rewritten) nextBranches.push(r);
        }
        if (changed) {
          rewrittenRules++;
          const deduped = [...new Set(nextBranches)];
          out += deduped.join(",") + src.slice(bodyStart - 1, i);
        } else {
          out += src.slice(preludeStart, i);
        }
      }
    }
    return out;
  }

  const code = transformBlock(css, 0, css.length, "");
  return { code, rewrittenRules };
}
