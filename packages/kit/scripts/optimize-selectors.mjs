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
  return "UNIVERSAL";
}

function isBucketed(sel) {
  return bucketOfCompound(splitRightmost(sel).right) !== "UNIVERSAL";
}

/**
 * Extract leading simple bucketable token (tag, .class, or [attr]) from a compound selector,
 * returning `{ lead, rest }` where `rest` is everything after that token (pseudo-classes, etc.).
 * Returns null if the compound does not start with a tag/class/attr.
 */
function splitLeadingBucket(compound) {
  let i = 0;
  const n = compound.length;
  if (n === 0) return null;
  const first = compound[0];
  if (first === "[") {
    let quote = "";
    i = 1;
    while (i < n) {
      const ch = compound[i];
      if (quote) {
        if (ch === "\\" && i + 1 < n) i++;
        else if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === "]") {
        return { lead: compound.slice(0, i + 1), rest: compound.slice(i + 1) };
      }
      i++;
    }
    return null;
  }
  if (first === "." || /[A-Za-z]/.test(first)) {
    i = 1;
    while (i < n) {
      const ch = compound[i];
      if (ch === "\\" && i + 1 < n) {
        i += 2;
        continue;
      }
      if (/[A-Za-z0-9_-]/.test(ch)) {
        i++;
        continue;
      }
      break;
    }
    return { lead: compound.slice(0, i), rest: compound.slice(i) };
  }
  return null;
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
      (cls) => `${cls}:where(:not([data-slot],[class*=pk-],[class*=accent-foreground]))`,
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
          const expanded = [];
          let allBucketed = true;
          for (const b of branches) {
            const candidate = prefix ? `${prefix}${combinator}${b}${tail}` : `${b}${tail}`;
            const sub = rewriteSingleSelector(candidate, context, depth + 1);
            for (const item of sub) {
              if (!isBucketed(item)) {
                allBucketed = false;
                break;
              }
              expanded.push(item);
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

  // Pattern D1: `@layer components.recipes` `:where(...)` in rightmost compound
  // e.g. `.style-penguin .pk-typography :where(p)` -> `:where(.style-penguin .pk-typography) p`
  // e.g. `.style-penguin .pk-typography :where(a:not([data-slot])):hover`
  //   -> `:where(.style-penguin .pk-typography) a:where(:not([data-slot])):hover`
  // e.g. `.style-penguin .pk-markdown[data-streaming]>:where(p,h1,...):last-child:after`
  //   -> `:where(.style-penguin .pk-markdown[data-streaming])>p:last-child:after, ...`
  if (context.layer === "components.recipes" && prefix && right.startsWith(":where(")) {
    const close = findMatchingParen(right, 6);
    if (close > 7) {
      const inner = right.slice(7, close).trim();
      const tail = right.slice(close + 1);
      const branches = splitTopLevel(inner, ",");
      const nonDescendantComb = combinator && combinator !== " ";
      const safeCombinators = !nonDescendantComb || branches.every((b) => !hasCombinator(b));
      if (branches.length >= 1 && branches.length <= 30 && safeCombinators) {
        const expanded = [];
        let ok = true;
        for (const b of branches) {
          const parts = splitRightmost(b);
          if (bucketOfCompound(parts.right) === "UNIVERSAL") {
            ok = false;
            break;
          }
          // Build the zero-specificity ancestor chain + bucketed rightmost compound
          const outerPrefix = parts.prefix
            ? `:where(${prefix}${combinator}${parts.prefix})${parts.combinator}`
            : `:where(${prefix})${combinator}`;
          const leadSplit = splitLeadingBucket(parts.right);
          if (!leadSplit) {
            ok = false;
            break;
          }
          // Keep extra qualifiers inside `:where(...)` when possible so specificity stays minimal
          // (e.g. `a:where(:not([data-slot]))` has (0,0,1) instead of (0,1,1)), unless `rest`
          // starts with a pseudo-element `::`.
          const rest = leadSplit.rest;
          const rhs =
            rest && !rest.startsWith("::") && !rest.startsWith(":after") && !rest.startsWith(":before")
              ? `${leadSplit.lead}:where(${rest})`
              : parts.right;
          const candidate = `${outerPrefix}${rhs}${tail}`;
          if (!isBucketed(candidate)) {
            ok = false;
            break;
          }
          expanded.push(candidate);
        }
        if (ok && expanded.length > 0) {
          return expanded;
        }
      }
    }
  }

  // Pattern D2: `@layer base` pure `:where(tag1, tag2, [role=...], ...)` cursor/focus policies.
  // Because they live in `@layer base`, unrolling them still loses to every `@layer components`,
  // `@layer components.recipes`, and `@layer utilities` rule while moving them out of
  // `universal_rules_` into `tag_rules_` / `attr_rules_`.
  if (context.layer === "base" && !prefix && right.startsWith(":where(")) {
    const close = findMatchingParen(right, 6);
    if (close === right.length - 1) {
      const inner = right.slice(7, close).trim();
      const branches = splitTopLevel(inner, ",");
      if (branches.length >= 2 && branches.length <= 30 && branches.every((b) => !hasCombinator(b) && isBucketed(b))) {
        return branches;
      }
    }
  }

  // Pattern D3: `@layer base` `:where(:root:lang(zh) [lang]:lang(en))`
  // -> `:where(:root:lang(zh)) [lang]:where(:lang(en))` (bucketed in attr_rules_["lang"])
  if (context.layer === "base" && !prefix && right.startsWith(":where(")) {
    const close = findMatchingParen(right, 6);
    if (close === right.length - 1) {
      const inner = right.slice(7, close).trim();
      const branches = splitTopLevel(inner, ",");
      if (branches.length === 1 && hasCombinator(inner)) {
        const parts = splitRightmost(inner);
        const leadSplit = splitLeadingBucket(parts.right);
        if (leadSplit && bucketOfCompound(parts.right) !== "UNIVERSAL") {
          const rhs = leadSplit.rest ? `${leadSplit.lead}:where(${leadSplit.rest})` : parts.right;
          return [`:where(${parts.prefix})${parts.combinator}${rhs}`];
        }
      }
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
          const rewritten = rewriteSingleSelector(branch, context);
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
