/**
 * Build-time CSS optimizer for packages/web's emitted stylesheet.
 *
 * Runs in Vite's generateBundle hook (leaving packages/kit source, tests, and limits untouched):
 *  1. Runs the Blink selector debucketer (`optimizeBlinkSelectors`) so `:is()`/`:where()` rules
 *     land in Blink's O(1) class/tag/attribute RuleSet buckets.
 *  2. Unwraps `@supports (color: color-mix(in lab, red, red))` wrappers (all Chromium/Electron/
 *     Safari/Firefox targets support color-mix natively) and drops overridden fallback declarations.
 *  3. Strips redundant `.style-penguin ` ancestor combinators inside `@layer components.recipes`
 *     (packages/web permanently stamps `class="style-penguin"` on `<body>`), avoiding thousands of
 *     DOM ancestor walks on every matching element.
 *  4. Tree-shakes provably dead `.pk-*`, `[data-slot=...]`, and unused `@layer utilities` rules
 *     whose class/slot names never appear in any emitted JS/HTML/plugin chunk.
 *  5. Merges adjacent identical selectors produced after unwrapping `@supports` blocks.
 */
import { optimizeBlinkSelectors } from "../../kit/scripts/optimize-selectors.mjs";

const SKIP_BLOCK_ATRULES = new Set([
  "keyframes",
  "-webkit-keyframes",
  "-moz-keyframes",
  "font-face",
  "property",
  "counter-style",
  "font-palette-values",
  "page",
]);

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

function unescapeCssIdent(ident) {
  return ident.replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/\\(.)/g, "$1");
}

/** Extract ONLY top-level (depth 0, outside any `(...)`) CSS class tokens (unescaped) from a selector. */
function extractTopLevelClassTokens(sel) {
  const classes = [];
  let quote = "";
  let paren = 0;
  let bracket = 0;
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (ch === "\\" && i + 1 < sel.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "\\" && i + 1 < sel.length) {
      i++;
      continue;
    }
    if (ch === "(") { paren++; continue; }
    if (ch === ")") { paren--; continue; }
    if (ch === "[") { bracket++; continue; }
    if (ch === "]") { bracket--; continue; }
    if (paren !== 0 || bracket !== 0) continue;
    if (ch === ".") {
      let j = i + 1;
      let raw = "";
      while (j < sel.length) {
        const c = sel[j];
        if (c === "\\" && j + 1 < sel.length) {
          // CSS Syntax Level 3 hex escape: `\<1-6 hex>[optional single space]`
          const hex = sel.slice(j + 1).match(/^[0-9a-fA-F]{1,6} ?/);
          if (hex) {
            raw += "\\" + hex[0];
            j += 1 + hex[0].length;
            continue;
          }
          raw += c + sel[j + 1];
          j += 2;
          continue;
        }
        if (/[A-Za-z0-9_-]/.test(c)) {
          raw += c;
          j++;
          continue;
        }
        break;
      }
      if (raw) classes.push(unescapeCssIdent(raw));
      i = j - 1;
    }
  }
  return classes;
}

/** Extract ONLY top-level `[data-slot=...]` values (outside `(...)`). */
function extractTopLevelSlotNames(sel) {
  const out = [];
  let stripped = "";
  let paren = 0;
  let quote = "";
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (paren === 0) stripped += ch;
      if (ch === "\\" && i + 1 < sel.length) {
        if (paren === 0) stripped += sel[++i];
        else i++;
      } else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      if (paren === 0) stripped += ch;
      continue;
    }
    if (ch === "(") { paren++; continue; }
    if (ch === ")") { paren--; continue; }
    if (paren === 0) stripped += ch;
  }
  const re = /\[data-slot=(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))\]/g;
  let m;
  while ((m = re.exec(stripped)) !== null) {
    out.push(m[1] ?? m[2] ?? m[3]);
  }
  return out;
}

function isColorMixSupports(prelude) {
  return /^@supports\s*\(\s*color\s*:\s*color-mix\(/i.test(prelude.trim());
}

/** Deduplicate identical properties in a flat declaration list (last declaration wins). */
function dedupeDeclarations(body) {
  // Only dedupe when there are no nested blocks ({) inside body.
  if (body.includes("{")) return body;
  const parts = splitTopLevel(body, ";");
  if (parts.length <= 1) return body;
  const seen = new Map();
  const order = [];
  for (const decl of parts) {
    const colon = decl.indexOf(":");
    if (colon <= 0) {
      order.push({ key: null, raw: decl });
      continue;
    }
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const val = decl.slice(colon + 1).trim();
    const important = /!important\s*$/i.test(val);
    const prev = seen.get(prop);
    if (prev && prev.important && !important) {
      // Earlier !important beats later non-!important
      continue;
    }
    if (prev) prev.dropped = true;
    const entry = { key: prop, raw: decl, important, dropped: false };
    seen.set(prop, entry);
    order.push(entry);
  }
  return order.filter((e) => !e.dropped).map((e) => e.raw).join(";");
}

/** Unwrap nested `@supports (color: color-mix(...)) { ... }` inside a style rule's declaration block. */
function unwrapNestedColorMix(body) {
  if (!body.includes("@supports")) return dedupeDeclarations(body);
  let out = "";
  let i = 0;
  const n = body.length;
  while (i < n) {
    const idx = body.indexOf("@supports", i);
    if (idx < 0) {
      out += body.slice(i);
      break;
    }
    out += body.slice(i, idx);
    let j = idx;
    let quote = "";
    while (j < n && body[j] !== "{") {
      const ch = body[j];
      if (quote) {
        if (ch === "\\" && j + 1 < n) j += 2;
        else { if (ch === quote) quote = ""; j++; }
      } else if (ch === '"' || ch === "'") {
        quote = ch; j++;
      } else {
        j++;
      }
    }
    const prelude = body.slice(idx, j);
    let depth = 1;
    let k = j + 1;
    quote = "";
    while (k < n && depth > 0) {
      const ch = body[k];
      if (quote) {
        if (ch === "\\" && k + 1 < n) k += 2;
        else { if (ch === quote) quote = ""; k++; }
      } else if (ch === "\\" && k + 1 < n) {
        k += 2;
      } else if (ch === '"' || ch === "'") {
        quote = ch; k++;
      } else {
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
        k++;
      }
    }
    const inner = body.slice(j + 1, k - 1);
    if (isColorMixSupports(prelude)) {
      if (out.length > 0 && !out.endsWith(";") && !out.endsWith("{") && !out.endsWith("}")) {
        out += ";";
      }
      out += unwrapNestedColorMix(inner);
      if (out.length > 0 && !out.endsWith(";") && k < n && body[k] !== "}") {
        out += ";";
      }
    } else {
      out += body.slice(idx, k);
    }
    i = k;
  }
  return dedupeDeclarations(out);
}

/** Strip redundant `.style-penguin ` descendant prefix inside `@layer components.recipes`. */
function compareSpecificity(a, b) {
  if (a[0] !== b[0]) return a[0] - b[0];
  if (a[1] !== b[1]) return a[1] - b[1];
  return a[2] - b[2];
}

const LEGACY_PSEUDO_ELEMENTS = new Set(["before", "after", "first-line", "first-letter"]);

/**
 * Compute CSS Selectors Level 4 specificity `[ids, classes, types]` for a single complex selector,
 * or return `null` when a construct's specificity cannot be proven (e.g. `:nth-child(... of ...)`
 * or malformed syntax) so callers bail out safely.
 */
function selectorSpecificity(sel) {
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
  const findMatching = (openIdx, openCh, closeCh) => {
    let depth = 1;
    let quote = "";
    for (let k = openIdx + 1; k < n; k++) {
      const ch = s[k];
      if (quote) {
        if (ch === "\\" && k + 1 < n) k++;
        else if (ch === quote) quote = "";
        continue;
      }
      if (ch === "\\" && k + 1 < n) { k++; continue; }
      if (ch === '"' || ch === "'") { quote = ch; continue; }
      if (ch === openCh) depth++;
      else if (ch === closeCh) {
        depth--;
        if (depth === 0) return k;
      }
    }
    return -1;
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
      const end = findMatching(i, "[", "]");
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
        const end = findMatching(i, "(", ")");
        if (end < 0) return null;
        const inner = s.slice(i + 1, end);
        i = end + 1;
        if (doubleColon) {
          types++;
        } else if (name === "where") {
          // :where(...) always contributes (0, 0, 0)
        } else if (name === "is" || name === "not" || name === "has") {
          const args = splitTopLevel(inner, ",");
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
        } else if (name === "nth-child" || name === "nth-last-child") {
          if (/\bof\b/i.test(inner)) return null;
          classes++;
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
        // Namespace prefix (e.g. svg|rect or *|a)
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

/** Find the first `:is(:is(` at top-level depth 0 (outside `:not(`, `:has(`, `:where(`, `[...]`, quotes). */
function findTopLevelNestedIs(selector) {
  const marker = ":is(:is(";
  let paren = 0;
  let bracket = 0;
  let quote = "";
  for (let i = 0; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) {
      if (ch === "\\" && i + 1 < selector.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < selector.length) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (paren === 0 && bracket === 0 && selector.startsWith(marker, i)) {
      return i;
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
  }
  return -1;
}

/**
 * Flatten Tailwind v4's nested `:is(:is(A, B) *)` and `:is(:is(A, B) ~ *)` ancestor/sibling
 * selectors produced by `group-*` / `peer-*` combined with multi-branch `@custom-variant` rules
 * (e.g. `data-open`, `data-checked`, `data-active`).
 *
 * Only flattens top-level `:is(:is(...) *)` (never inside `:not(`/other functional pseudos) and
 * only when every inner branch has provably identical CSS specificity so cascade order is
 * strictly preserved.
 */
export function flattenNestedIsAncestors(selector) {
  const marker = ":is(:is(";
  const idx = findTopLevelNestedIs(selector);
  if (idx <= 0) return [selector];
  // Find matching ')' for the inner `:is(` starting at idx + 4
  const innerStart = idx + marker.length;
  let depth = 1;
  let i = innerStart;
  let quote = "";
  for (; i < selector.length; i++) {
    const ch = selector[i];
    if (quote) {
      if (ch === "\\" && i + 1 < selector.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "\\" && i + 1 < selector.length) { i++; continue; }
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) break;
    }
  }
  if (depth !== 0) return [selector];
  const innerEnd = i;
  // Find matching ')' for the outer `:is(`
  let outerDepth = 1;
  let j = innerEnd + 1;
  for (; j < selector.length; j++) {
    const ch = selector[j];
    if (quote) {
      if (ch === "\\" && j + 1 < selector.length) j++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === "\\" && j + 1 < selector.length) { j++; continue; }
    if (ch === "(") outerDepth++;
    else if (ch === ")") {
      outerDepth--;
      if (outerDepth === 0) break;
    }
  }
  if (outerDepth !== 0) return [selector];
  const outerTail = selector.slice(innerEnd + 1, j).trim();
  let comb = null;
  if (outerTail === "*") comb = " ";
  else if (outerTail === "~*" || outerTail === "~ *") comb = "~";
  if (comb === null) return [selector];
  const prefix = selector.slice(0, idx);
  const suffix = selector.slice(j + 1);
  // Only rewrite when prefix is a compound selector (no top-level combinators) so prepending
  // the ancestor/sibling preserves exact matching semantics.
  if (/[\s>+~]/.test(prefix.replace(/\\./g, ""))) return [selector];
  const innerBranches = splitTopLevel(selector.slice(innerStart, innerEnd), ",");
  if (innerBranches.length === 0) return [selector];
  // Provably equal specificity across every branch: `:is(A, B)` takes max(spec(A), spec(B)), so
  // distributing into `A SUBJECT, B SUBJECT` preserves exact specificity iff all branches share one.
  const firstSpec = selectorSpecificity(innerBranches[0]);
  if (firstSpec === null) return [selector];
  for (let k = 1; k < innerBranches.length; k++) {
    const spec = selectorSpecificity(innerBranches[k]);
    if (
      spec === null ||
      spec[0] !== firstSpec[0] ||
      spec[1] !== firstSpec[1] ||
      spec[2] !== firstSpec[2]
    ) {
      return [selector];
    }
  }
  const out = [];
  for (const b of innerBranches) {
    for (const expanded of flattenNestedIsAncestors(`${b}${comb}${prefix}${suffix}`)) {
      out.push(expanded);
    }
  }
  return out;
}

function stripStylePenguinPrefix(sel) {
  if (!sel.includes(".style-penguin")) return sel;
  let s = sel;
  // Leading `.style-penguin ` or `.dark .style-penguin `
  s = s.replace(/^\.style-penguin\s+/, "");
  s = s.replace(/^(\.dark\s+)\.style-penguin\s+/, "$1");
  s = s.replace(/^(:root\[[^\]]+\]\s+)\.style-penguin\s+/, "$1");
  // Inside `:is(.style-penguin ...)` / `:where(.style-penguin ...)`
  s = s.replace(/\(\.style-penguin\s+/g, "(");
  s = s.replace(/,\.style-penguin\s+/g, ",");
  return s.trim();
}

/**
 * Build fast lookup structures for dead class/slot detection from all emitted JS & HTML text.
 * Collects dynamic prefix literals ending with `-` (e.g. `"pk-badge-variant-"`) so generated
 * class names are never mistakenly pruned.
 */
function buildUsedIndex(bundleText) {
  const pkPrefixes = new Set();
  for (const m of bundleText.matchAll(/(?:["'`\s])(pk-[a-z0-9-]+-)(?=["'`$\s+])/g)) {
    pkPrefixes.add(m[1]);
  }
  const dynUtilPrefixes = new Set([
    "z-",
    "col-span-",
    "row-span-",
    "grid-cols-",
    "grid-rows-",
    "animate-",
    "duration-",
    "ease-",
    "delay-",
    "group",
    "peer",
    "dark",
    "sr-only",
    "not-sr-only",
    "hidden",
    "block",
    "inline",
    "flex",
    "grid",
    "invisible",
    "visible",
    "truncate",
    "pointer-events-",
    "cursor-",
    "overflow-",
    "bg-brand-",
    "text-brand-",
    "border-brand-",
    "ring-brand-",
    "bg-gray-",
    "text-gray-",
    "border-gray-",
  ]);
  for (const m of bundleText.matchAll(/["'`]([a-z][a-z0-9-]*-)["'`]\s*\+/g)) {
    dynUtilPrefixes.add(m[1]);
  }
  for (const m of bundleText.matchAll(/`[^`]*?\b([a-z][a-z0-9-]*-)\$\{/g)) {
    dynUtilPrefixes.add(m[1]);
  }
  // Extract exact whitespace/quote-delimited class-like tokens from bundleText into a Set for O(1) lookup.
  const exactTokens = new Set();
  for (const m of bundleText.matchAll(/[A-Za-z0-9_!:@/\[\]().,%+*#=-]+/g)) {
    exactTokens.add(m[0]);
  }

  const exactPkCache = new Map();
  const slotCache = new Map();
  const utilCache = new Map();

  function isPkUsed(cls) {
    const hit = exactPkCache.get(cls);
    if (hit !== undefined) return hit;
    if (exactTokens.has(cls) || bundleText.includes(cls)) {
      exactPkCache.set(cls, true);
      return true;
    }
    for (const p of pkPrefixes) {
      if (cls.startsWith(p)) {
        exactPkCache.set(cls, true);
        return true;
      }
    }
    exactPkCache.set(cls, false);
    return false;
  }

  function isSlotUsed(slot) {
    const hit = slotCache.get(slot);
    if (hit !== undefined) return hit;
    const used = bundleText.includes(slot);
    slotCache.set(slot, used);
    return used;
  }

  const DYNAMIC_UTIL_KEEP = /^(?:z-|col-span-|row-span-|grid-cols-|grid-rows-|animate-|duration-|ease-|delay-|opacity-|scale-|translate-|rotate-|group|peer|dark|sr-only|not-sr-only|hidden|block|inline|flex|grid|invisible|visible|pointer-events-|cursor-|overflow-|inset-|top-|right-|bottom-|left-|start-|end-|w-|h-|size-|min-w-|max-w-|min-h-|max-h-|p-|px-|py-|pt-|pr-|pb-|pl-|ps-|pe-|m-|mx-|my-|mt-|mr-|mb-|ml-|ms-|me-|gap-|space-|text-|bg-|border-|ring-|outline-|shadow-|rounded-|fill-|stroke-|from-|via-|to-|font-|leading-|tracking-|items-|justify-|self-|content-|place-|order-|shrink|grow|basis-|truncate|line-clamp-|whitespace-|break-|select-|resize|scroll-|snap-|touch-|will-change-|transition|origin-|aspect-|object-|columns-|table|caption-|float-|clear-|isolate|isolation-|mix-blend-|bg-blend-|filter|blur|brightness-|contrast-|drop-shadow|grayscale|hue-rotate-|invert|saturate-|sepia|backdrop-|appearance-|accent-|caret-|scheme-)/;

  function isUtilityUsed(cls) {
    const hit = utilCache.get(cls);
    if (hit !== undefined) return hit;
    if (exactTokens.has(cls) || bundleText.includes(cls)) {
      utilCache.set(cls, true);
      return true;
    }
    if (!cls.includes(":") && !cls.includes("[")) {
      const bare = cls.startsWith("-") ? cls.slice(1) : cls;
      if (DYNAMIC_UTIL_KEEP.test(bare)) {
        utilCache.set(cls, true);
        return true;
      }
      for (const p of dynUtilPrefixes) {
        if (bare === p || bare.startsWith(p)) {
          utilCache.set(cls, true);
          return true;
        }
      }
    }
    utilCache.set(cls, false);
    return false;
  }

  return { isPkUsed, isSlotUsed, isUtilityUsed };
}

function isSelectorDead(sel, layer, used) {
  const classes = extractTopLevelClassTokens(sel);
  for (const cls of classes) {
    if (cls.startsWith("pk-") && !used.isPkUsed(cls)) {
      return true;
    }
  }
  const slots = extractTopLevelSlotNames(sel);
  for (const slot of slots) {
    if (!used.isSlotUsed(slot)) {
      return true;
    }
  }
  if (layer === "utilities" && classes.length === 1 && !sel.includes(":is(") && !sel.includes(":where(")) {
    const cls = classes[0];
    if (!cls.startsWith("pk-") && !cls.startsWith("ui-") && !used.isUtilityUsed(cls)) {
      return true;
    }
  }
  return false;
}

/**
 * Parse a CSS block into top-level AST nodes (style rules, at-rules, raw statements) so we can
 * safely unwrap `@supports (color: color-mix(...))`, strip `.style-penguin `, prune dead rules,
 * and merge adjacent duplicate selectors.
 */
function processCssBlock(src, start, end, layer, used, stats) {
  const nodes = [];
  let i = start;
  while (i < end) {
    while (i < end && /\s/.test(src[i])) i++;
    if (i >= end) break;
    if (src[i] === "/" && src[i + 1] === "*") {
      const close = src.indexOf("*/", i + 2);
      i = close < 0 || close + 2 > end ? end : close + 2;
      continue;
    }

    const preludeStart = i;
    let paren = 0;
    let bracket = 0;
    let quote = "";
    while (i < end) {
      const ch = src[i];
      if (quote) {
        if (ch === "\\" && i + 1 < end) i += 2;
        else { if (ch === quote) quote = ""; i++; }
        continue;
      }
      if (ch === "\\" && i + 1 < end) { i += 2; continue; }
      if (ch === '"' || ch === "'") { quote = ch; i++; continue; }
      if (ch === "/" && src[i + 1] === "*") {
        const close = src.indexOf("*/", i + 2);
        i = close < 0 || close + 2 > end ? end : close + 2;
        continue;
      }
      if (ch === "(") paren++;
      else if (ch === ")") paren--;
      else if (ch === "[") bracket++;
      else if (ch === "]") bracket--;
      if (paren === 0 && bracket === 0 && (ch === "{" || ch === ";" || ch === "}")) break;
      i++;
    }

    if (i >= end) {
      nodes.push({ kind: "raw", text: src.slice(preludeStart, end) });
      break;
    }
    const delim = src[i];
    if (delim === ";" || delim === "}") {
      nodes.push({ kind: "raw", text: src.slice(preludeStart, i + 1) });
      i++;
      continue;
    }

    const prelude = src.slice(preludeStart, i).trim();
    const bodyStart = i + 1;
    let depth = 1;
    i++;
    quote = "";
    while (i < end && depth > 0) {
      const ch = src[i];
      if (quote) {
        if (ch === "\\" && i + 1 < end) i += 2;
        else { if (ch === quote) quote = ""; i++; }
        continue;
      }
      if (ch === "\\" && i + 1 < end) { i += 2; continue; }
      if (ch === '"' || ch === "'") { quote = ch; i++; continue; }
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

    if (prelude.startsWith("@")) {
      const atMatch = prelude.match(/^@([A-Za-z0-9_-]+)/);
      const atName = atMatch ? atMatch[1].toLowerCase() : "";
      if (SKIP_BLOCK_ATRULES.has(atName)) {
        nodes.push({ kind: "raw", text: `${prelude}{${src.slice(bodyStart, bodyEnd)}}` });
      } else if (atName === "supports" && isColorMixSupports(prelude)) {
        stats.unwrappedSupports++;
        const innerNodes = processCssBlock(src, bodyStart, bodyEnd, layer, used, stats);
        for (const n of innerNodes) {
          const prev = nodes[nodes.length - 1];
          if (
            n.kind === "rule" &&
            prev &&
            prev.kind === "rule" &&
            prev.selector === n.selector &&
            !prev.body.includes("{") &&
            !n.body.includes("{")
          ) {
            const sep = prev.body.endsWith(";") ? "" : ";";
            prev.body = dedupeDeclarations(`${prev.body}${sep}${n.body}`);
            stats.mergedRules++;
          } else {
            nodes.push(n);
          }
        }
      } else {
        const nextLayer = atName === "layer" ? prelude.slice("@layer".length).trim() : layer;
        const innerNodes = dedupeShadowedRules(
          processCssBlock(src, bodyStart, bodyEnd, nextLayer, used, stats),
          stats,
        );
        const serialized = serializeNodes(innerNodes);
        if (serialized.length > 0) {
          nodes.push({ kind: "at", prelude, text: `${prelude}{${serialized}}` });
        } else {
          stats.droppedEmptyBlocks++;
        }
      }
    } else {
      const branches = splitTopLevel(prelude, ",");
      const liveBranches = [];
      for (const rawBranch of branches) {
        const stripped =
          layer === "components.recipes" ? stripStylePenguinPrefix(rawBranch) : rawBranch;
        if (stripped !== rawBranch) stats.strippedStylePenguin++;
        for (const branch of flattenNestedIsAncestors(stripped)) {
          if (isSelectorDead(branch, layer, used)) {
            stats.prunedSelectors++;
            continue;
          }
          liveBranches.push(branch);
        }
      }
      if (liveBranches.length === 0) {
        stats.prunedRules++;
        continue;
      }
      const rawBody = src.slice(bodyStart, bodyEnd);
      const cleanBody = unwrapNestedColorMix(rawBody).trim();
      if (!cleanBody) {
        stats.prunedRules++;
        continue;
      }
      const selector = [...new Set(liveBranches)].join(",");
      // Merge with immediately preceding style rule if exact same selector (common right after unwrapping @supports!)
      const prev = nodes[nodes.length - 1];
      if (prev && prev.kind === "rule" && prev.selector === selector && !prev.body.includes("{") && !cleanBody.includes("{")) {
        const sep = prev.body.endsWith(";") ? "" : ";";
        prev.body = dedupeDeclarations(`${prev.body}${sep}${cleanBody}`);
        stats.mergedRules++;
      } else {
        nodes.push({ kind: "rule", selector, body: cleanBody });
      }
    }
  }
  return nodes;
}

function declPropMap(body) {
  if (body.includes("{")) return null;
  const parts = splitTopLevel(body, ";");
  const props = new Map();
  for (const decl of parts) {
    const colon = decl.indexOf(":");
    if (colon <= 0) return null;
    const prop = decl.slice(0, colon).trim().toLowerCase();
    const important = /!important\s*$/i.test(decl.slice(colon + 1));
    const prev = props.get(prop);
    if (!prev || important) props.set(prop, important);
  }
  return props;
}

/** Drop earlier flat rules in the same block whose exact selector AND every property are completely overridden by a later rule (e.g. unwrapped `@supports (color: color-mix(...))` duplicates). */
function dedupeShadowedRules(nodes, stats) {
  const lastBySel = new Map();
  for (let idx = nodes.length - 1; idx >= 0; idx--) {
    const n = nodes[idx];
    if (n.kind !== "rule") continue;
    const props = declPropMap(n.body);
    if (!props) continue;
    const seen = lastBySel.get(n.selector);
    if (seen) {
      let allOverridden = true;
      for (const [p, imp] of props) {
        const laterImp = seen.get(p);
        if (laterImp === undefined || (imp && !laterImp)) {
          allOverridden = false;
          break;
        }
      }
      if (allOverridden) {
        n.dropped = true;
        stats.mergedRules++;
        continue;
      }
      for (const [p, imp] of props) {
        const prev = seen.get(p);
        if (prev === undefined || imp) seen.set(p, imp);
      }
    } else {
      lastBySel.set(n.selector, new Map(props));
    }
  }
  return nodes.filter((n) => !n.dropped);
}

function serializeNodes(nodes) {
  let out = "";
  for (const n of nodes) {
    if (n.kind === "rule") out += `${n.selector}{${n.body}}`;
    else out += n.text;
  }
  return out;
}

export function optimizeWebCss(css, bundleText) {
  const stats = {
    originalBytes: css.length,
    rewrittenBlinkRules: 0,
    unwrappedSupports: 0,
    strippedStylePenguin: 0,
    prunedSelectors: 0,
    prunedRules: 0,
    droppedEmptyBlocks: 0,
    mergedRules: 0,
  };
  // First pass: run Blink selector debucketer on untouched compiled CSS so `:is()`/`:where()`
  // lists expand cleanly into individual comma branches with valid syntax.
  const { code: debucketed, rewrittenRules } = optimizeBlinkSelectors(css);
  stats.rewrittenBlinkRules = rewrittenRules;
  // Second pass: unwrap @supports color-mix, strip redundant `.style-penguin `, prune provably
  // dead top-level `.pk-*` / `[data-slot]` / unused utility branches, and merge adjacent rules.
  const used = buildUsedIndex(bundleText);
  const nodes = dedupeShadowedRules(
    processCssBlock(debucketed, 0, debucketed.length, "", used, stats),
    stats,
  );
  const code = serializeNodes(nodes);
  stats.finalBytes = code.length;
  return { code, stats };
}
