/**
 * Build-time CSS optimizer for packages/web's emitted stylesheet.
 *
 * Runs in Vite's generateBundle hook (leaving packages/kit source, tests, and limits untouched):
 *  1. Runs the Blink selector debucketer (`optimizeBlinkSelectors`) so `:is()`/`:where()` rules
 *     land in Blink's O(1) class/tag/attribute RuleSet buckets.
 *  2. Unwraps `@supports (color: color-mix(in lab, red, red))` wrappers and drops overridden
 *     fallback declarations (respecting `!important`).
 *  3. Strips redundant `.style-penguin ` ancestor combinators inside `@layer components.recipes`
 *     (including `:is(.style-penguin *)` / `:where(.style-penguin *)` leftovers), avoiding DOM
 *     ancestor walks on every matching element. Every rule of the layer gets one class lighter,
 *     so the rules keep their order of weight.
 *  4. Flattens top-level `:is(...)` ancestor/sibling wrappers (`.dark`, `:where(.group):hover`,
 *     `:is(:is(A, B) *)`, leading `:is(X *)` / `:is(X>*)`) when specificity is provably equal so
 *     Blink's O(1) ancestor Bloom filter can reject non-matching rules without entering `:is()`.
 *  5. Debuckets remaining non-base universal-bucket `:where(...)` rules with identical specificity.
 *  6. Tree-shakes provably dead `.pk-*`, `.ui-*`, `.showcase*`, `[data-slot=...]`, and unused
 *     `@layer utilities` rules (including variant rules) using an exact JS AST string/template
 *     token scan (recording both cooked and raw template text), while keeping kit `@keyframes`
 *     and `[data-entering]`/`[data-exiting]` motion branches intact for runtime plugins and
 *     theme packs.
 *  7. Coalesces non-conflicting `@media`/`@container` blocks, merges non-conflicting duplicate
 *     selectors and identical declaration bodies (never merging vendor-prefixed pseudo-elements/
 *     classes), and drops shadowed rules while preserving 100% identical CSS cascade order and
 *     computed styles.
 */
import { createRequire } from "node:module";
import {
  equalSpecificity,
  optimizeBlinkSelectors,
  selectorSpecificity,
  withSpecificity,
} from "../../kit/scripts/optimize-selectors.mjs";

export { selectorSpecificity };

const require = createRequire(import.meta.url);
/** Lazy-loaded TypeScript parser (exact JS regex/template/string lexer; zero false splits). */
let cachedTs;
function getTs() {
  if (cachedTs !== undefined) return cachedTs;
  try {
    cachedTs = require("typescript");
  } catch {
    cachedTs = null;
  }
  return cachedTs;
}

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

function findMatchingDelim(str, openIdx, openCh, closeCh) {
  let depth = 1;
  let quote = "";
  for (let i = openIdx + 1; i < str.length; i++) {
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
    if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Single-pass CSS Syntax Level 3 identifier unescaping (handles hex escapes and `\\`). */
export function unescapeCssIdent(ident) {
  return ident.replace(/\\(?:([0-9a-fA-F]{1,6})\s?|([\s\S]))/g, (_, hex, ch) =>
    hex ? String.fromCodePoint(parseInt(hex, 16)) : ch,
  );
}

/** Read one CSS identifier starting at `start`, returning `{ raw, end }`. */
function readCssIdent(sel, start) {
  let j = start;
  let raw = "";
  while (j < sel.length) {
    const c = sel[j];
    if (c === "\\" && j + 1 < sel.length) {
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
  return { raw, end: j };
}

/** Extract ONLY top-level (depth 0, outside any `(...)` / `[...]`) CSS class tokens (unescaped). */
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
    if (ch === ".") {
      const { raw, end } = readCssIdent(sel, i + 1);
      if (raw) classes.push(unescapeCssIdent(raw));
      i = end - 1;
    }
  }
  return classes;
}

/**
 * Extract the defining Tailwind utility class from a pre-flattened `@layer utilities` selector.
 * Checks top-level first; falls back into a leading `:where(...)` / `:is(...)` (e.g.
 * `:where(.space-y-2>:not(:last-child))`, `:is(.\*\:first\:ps-2>*):first-child`).
 */
function extractUtilityClass(sel) {
  const s = sel.trim();
  const top = extractTopLevelClassTokens(s);
  if (top.length > 0) return top[0];
  if (s.startsWith(":where(") || s.startsWith(":is(")) {
    const open = s.indexOf("(");
    const close = findMatchingDelim(s, open, "(", ")");
    if (close > open) {
      const inner = s.slice(open + 1, close);
      const branches = splitTopLevel(inner, ",");
      if (branches.length === 1) {
        const innerClasses = extractTopLevelClassTokens(branches[0]);
        if (innerClasses.length > 0) return innerClasses[0];
      }
    }
  }
  return null;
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
    if (ch === "(") {
      paren++;
      continue;
    }
    if (ch === ")") {
      paren--;
      continue;
    }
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
      continue;
    }
    if (prev) prev.dropped = true;
    const entry = { key: prop, raw: decl, important, dropped: false };
    seen.set(prop, entry);
    order.push(entry);
  }
  return order
    .filter((e) => !e.dropped)
    .map((e) => e.raw)
    .join(";");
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
        else {
          if (ch === quote) quote = "";
          j++;
        }
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        j++;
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
        else {
          if (ch === quote) quote = "";
          k++;
        }
      } else if (ch === "\\" && k + 1 < n) {
        k += 2;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
        k++;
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

const LEGACY_PSEUDO_ELEMENTS = new Set(["before", "after", "first-line", "first-letter"]);

/** True if `sel` has any top-level combinator (` `, `>`, `+`, `~`) outside quotes/escapes/parens/brackets. */
function hasTopLevelCombinator(sel) {
  const s = sel.trim();
  let paren = 0;
  let bracket = 0;
  let quote = "";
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
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
    else if (
      paren === 0 &&
      bracket === 0 &&
      (/\s/.test(ch) || ch === ">" || ch === "+" || ch === "~")
    ) {
      return true;
    }
  }
  return false;
}

/** True if `sel` has a top-level pseudo-element (`::...` or legacy `:before`/`:after`). */
function hasTopLevelPseudoElement(sel) {
  let paren = 0;
  let bracket = 0;
  let quote = "";
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (ch === "\\" && i + 1 < sel.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < sel.length) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
    else if (paren === 0 && bracket === 0 && ch === ":") {
      if (sel[i + 1] === ":") return true;
      const { raw } = readCssIdent(sel, i + 1);
      if (LEGACY_PSEUDO_ELEMENTS.has(raw.toLowerCase())) return true;
    }
  }
  return false;
}

/** Find the first `:is(` at top-level depth 0 (outside `(...)`, `[...]`, quotes) starting at `fromIdx`. */
function findTopLevelIs(selector, fromIdx = 0) {
  let paren = 0;
  let bracket = 0;
  let quote = "";
  for (let i = fromIdx; i < selector.length; i++) {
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
    if (paren === 0 && bracket === 0 && selector.startsWith(":is(", i)) {
      return i;
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
  }
  return -1;
}

/** Split a branch ending in trailing ` *`, `>*`, `> *`, `~*`, or `~ *` into `{ anc, comb }`, or null. */
function splitTrailingStarBranch(branch) {
  const b = branch.trim();
  if (!b.endsWith("*")) return null;
  // Walk back from before `*` past whitespace
  let j = b.length - 2;
  while (j >= 0 && /\s/.test(b[j])) j--;
  if (j < 0) return null;
  let comb = " ";
  if (b[j] === ">" || b[j] === "~") {
    comb = b[j];
    j--;
    while (j >= 0 && /\s/.test(b[j])) j--;
  } else if (j === b.length - 2) {
    // No whitespace or combinator before `*` (e.g. `foo*` - invalid)
    return null;
  }
  if (j < 0) return null;
  const anc = b.slice(0, j + 1).trim();
  if (!anc) return null;
  return { anc, comb };
}

/**
 * Flatten Tailwind v4's nested `:is(:is(A, B) *)` and `:is(:is(A, B) ~ *)` ancestor/sibling
 * selectors (kept exported for existing unit tests) AND generalize via `flattenAncestorIs`.
 */
export function flattenNestedIsAncestors(selector) {
  const marker = ":is(:is(";
  let idx = -1;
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
      idx = i;
      break;
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
  }
  if (idx <= 0) return [selector];
  const innerStart = idx + marker.length;
  const innerEnd = findMatchingDelim(selector, idx + 7, "(", ")");
  if (innerEnd < 0) return [selector];
  const outerEnd = findMatchingDelim(selector, idx + 3, "(", ")");
  if (outerEnd < 0) return [selector];
  const outerTail = selector.slice(innerEnd + 1, outerEnd).trim();
  let comb = null;
  if (outerTail === "*") comb = " ";
  else if (outerTail === "~*" || outerTail === "~ *") comb = "~";
  if (comb === null) return [selector];
  const prefix = selector.slice(0, idx);
  const suffix = selector.slice(outerEnd + 1);
  if (hasTopLevelCombinator(prefix) || hasTopLevelPseudoElement(prefix)) return [selector];
  const innerBranches = splitTopLevel(selector.slice(innerStart, innerEnd), ",");
  if (innerBranches.length === 0) return [selector];
  const firstSpec = selectorSpecificity(innerBranches[0]);
  if (firstSpec === null) return [selector];
  for (let k = 1; k < innerBranches.length; k++) {
    if (!equalSpecificity(selectorSpecificity(innerBranches[k]), firstSpec)) return [selector];
  }
  const out = [];
  for (const b of innerBranches) {
    for (const expanded of flattenNestedIsAncestors(`${b}${comb}${prefix}${suffix}`)) {
      out.push(expanded);
    }
  }
  return out;
}

/**
 * Flatten top-level `:is(...)` ancestor/sibling wrappers to unlock Blink's O(1) ancestor
 * Bloom filter (`SelectorFilter`), strictly preserving CSS matching semantics and specificity:
 *  - `.dark\:bg-muted:is(.dark *)`                   -> `.dark .dark\:bg-muted`
 *  - `.group-hover\:x:is(:where(.group):hover *)`    -> `:where(.group):hover .group-hover\:x`
 *  - `.row:is(:is(.group[data-open], .group[data-state=open]) *)` -> 2 flat branches
 *  - `:is(.pk-accordion-trigger *)[data-slot=icon]`  -> `.pk-accordion-trigger [data-slot=icon]`
 *  - `:is(.pk-subagent-chip-avatar>*)[data-slot=av]` -> `.pk-subagent-chip-avatar>[data-slot=av]`
 *  - `:is(.\*\:first\:ps-2>*):first-child`           -> `.\*\:first\:ps-2>*:first-child`
 */
export function flattenAncestorIs(selector, depth = 0) {
  if (depth > 4) return [selector];
  // First handle nested `:is(:is(A, B) *)`
  const nested = flattenNestedIsAncestors(selector);
  if (nested.length > 1 || nested[0] !== selector) {
    return nested.flatMap((s) => flattenAncestorIs(s, depth + 1));
  }

  let searchFrom = 0;
  while (searchFrom < selector.length) {
    const idx = findTopLevelIs(selector, searchFrom);
    if (idx < 0) return [selector];
    const openParen = idx + 3;
    const closeParen = findMatchingDelim(selector, openParen, "(", ")");
    if (closeParen < 0) return [selector];
    const inner = selector.slice(openParen + 1, closeParen).trim();
    const prefix = selector.slice(0, idx);
    const suffix = selector.slice(closeParen + 1);

    // Strip vacuous `:is(*)` left over from stripped ancestor selectors
    if (inner === "*" && prefix.length > 0) {
      return flattenAncestorIs(`${prefix}${suffix}`, depth + 1);
    }

    const branches = splitTopLevel(inner, ",");
    if (branches.length > 0 && branches.length <= 16) {
      const parsed = branches.map(splitTrailingStarBranch);
      if (parsed.every((p) => p !== null)) {
        const origSpec = selectorSpecificity(selector);
        // Case A: compound prefix before `:is(A *)` / `:is(A ~ *)` / `:is(A>*)`
        if (
          prefix.length > 0 &&
          !hasTopLevelCombinator(prefix) &&
          !hasTopLevelPseudoElement(prefix)
        ) {
          const candidates = parsed.map(({ anc, comb }) => `${anc}${comb}${prefix}${suffix}`);
          if (
            origSpec !== null &&
            candidates.every((c) => equalSpecificity(selectorSpecificity(c), origSpec))
          ) {
            return candidates.flatMap((c) => flattenAncestorIs(c, depth + 1));
          }
        }
        // Case B: leading `:is(X *)SUFFIX` or `:is(X>*)SUFFIX` (no prefix, non-empty suffix)
        if (prefix.length === 0 && suffix.length > 0) {
          const suffixStartsSimple = /^[.#\[A-Za-z]/.test(suffix);
          const candidates = parsed.map(({ anc, comb }) =>
            suffixStartsSimple ? `${anc}${comb}${suffix}` : `${anc}${comb}*${suffix}`,
          );
          if (
            origSpec !== null &&
            candidates.every((c) => equalSpecificity(selectorSpecificity(c), origSpec))
          ) {
            return candidates.flatMap((c) => flattenAncestorIs(c, depth + 1));
          }
        }
      }
    }
    searchFrom = closeParen + 1;
  }
  return [selector];
}

/**
 * Debucket remaining non-base universal-bucket `:where(...)` / `:is(...)` selectors into Blink's
 * O(1) class/attribute RuleSet buckets while proving exact specificity equality.
 */
export function debucketUniversalSelector(selector, layer) {
  const s = selector.trim();
  const origSpec = selectorSpecificity(s);
  if (origSpec === null) return [s];

  // Pattern U1: `@layer ui-theme` `:root[data-theme=...] ... :where(b1, b2)<tail>`
  // Move leading class/attr out of `:where(...)` and neutralize `:root`'s (0,1,0) via `:where(:root)`
  // so total specificity is provably unchanged.
  if (layer === "ui-theme" && s.startsWith(":root[") && s.includes(":where(")) {
    const whereIdx = s.lastIndexOf(":where(");
    const open = whereIdx + 6;
    const close = findMatchingDelim(s, open, "(", ")");
    if (close > open) {
      const before = s.slice(0, whereIdx);
      const inner = s.slice(open + 1, close).trim();
      const tail = s.slice(close + 1);
      if (/[\s>]$/.test(before) && !hasTopLevelCombinator(tail)) {
        const branches = splitTopLevel(inner, ",");
        const rewrittenPrefix = ":where(:root)" + before.slice(":root".length);
        const out = [];
        let ok = branches.length > 0;
        for (const b of branches) {
          if (hasTopLevelCombinator(b)) {
            ok = false;
            break;
          }
          let lead = null;
          let rest = "";
          if (b.startsWith(".")) {
            const { raw, end } = readCssIdent(b, 1);
            if (raw) {
              lead = "." + raw;
              rest = b.slice(end);
            }
          } else if (b.startsWith("[")) {
            const end = findMatchingDelim(b, 0, "[", "]");
            if (end > 0) {
              lead = b.slice(0, end + 1);
              rest = b.slice(end + 1);
            }
          }
          if (!lead) {
            ok = false;
            break;
          }
          const rhs = rest ? `${lead}:where(${rest})` : lead;
          const cand = `${rewrittenPrefix}${rhs}${tail}`;
          if (!equalSpecificity(selectorSpecificity(cand), origSpec)) {
            ok = false;
            break;
          }
          out.push(cand);
        }
        if (ok && out.length > 0) return out;
      }
    }
  }

  // Pattern U2: `@layer ui-base` `.ui-shell[data-wallpaper] :where([data-wallpaper-surface=...]:not(...))`
  if (layer === "ui-base" && s.startsWith(".ui-shell[") && s.includes(":where(")) {
    const whereIdx = s.lastIndexOf(":where(");
    const open = whereIdx + 6;
    const close = findMatchingDelim(s, open, "(", ")");
    if (close === s.length - 1) {
      const before = s.slice(0, whereIdx);
      const inner = s.slice(open + 1, close).trim();
      if (/\s$/.test(before) && inner.startsWith("[")) {
        const end = findMatchingDelim(inner, 0, "[", "]");
        if (end > 0) {
          const lead = inner.slice(0, end + 1);
          const rest = inner.slice(end + 1);
          const rhs = rest ? `${lead}:where(${rest})` : lead;
          const cand = `:where(.ui-shell)${before.slice(".ui-shell".length)}${rhs}`;
          if (equalSpecificity(selectorSpecificity(cand), origSpec)) return [cand];
        }
      }
    }
  }

  // Pattern U3: `:root[data-motion=reduced] :is(.ui-activity,.ui-activity *)<tail>`
  if (s.includes(":is(.ui-activity,.ui-activity *)")) {
    const idx = s.indexOf(":is(.ui-activity,.ui-activity *)");
    const before = s.slice(0, idx);
    const after = s.slice(idx + ":is(.ui-activity,.ui-activity *)".length);
    const c1 = `${before}.ui-activity${after}`;
    const c2 = `${before}.ui-activity *${after}`;
    if (
      equalSpecificity(selectorSpecificity(c1), origSpec) &&
      equalSpecificity(selectorSpecificity(c2), origSpec)
    ) {
      return [c1, c2];
    }
  }

  return [s];
}

/**
 * A selector of `@layer components.recipes` without `.style-penguin`. Every rule of the layer loses
 * exactly the one class the prefix weighs, whether it carries the prefix, holds it in `:where()`,
 * or never had it: what a rule won before, it still wins. (One with no class at all has none to
 * lose: `NO_CLASS_LAYER`.)
 */
function stripStylePenguinPrefix(sel) {
  const weight = selectorSpecificity(sel);
  // Below another element (`[data-slot=card] .style-penguin .pk-x`) it matches nothing: the class
  // stands on the page's root.
  if (/[\s>+~]\.style-penguin\s/.test(sel.replace(/^(?:\.dark|:root\[[^\]]+\])\s+/, "")))
    return sel;
  let s = sel;
  // Remove `:is(.style-penguin *)` / `:where(.style-penguin *)` left by Pattern B debucketing
  // when attached to a compound selector (never producing an empty selector).
  s = s.replace(/(?<=[^\s>+~,(]):(?:is|where)\(\.style-penguin\s+\*\)/g, "");
  // Leading `.style-penguin ` or `.dark .style-penguin ` or `:root[...] .style-penguin `
  s = s.replace(/^\.style-penguin\s+/, "");
  s = s.replace(/^(\.dark\s+)\.style-penguin\s+/, "$1");
  s = s.replace(/^(:root\[[^\]]+\]\s+)\.style-penguin\s+/, "$1");
  // Inside `:is(.style-penguin ...)` / `:where(.style-penguin ...)`
  s = s.replace(/\(\.style-penguin\s+/g, "(");
  s = s.replace(/,\.style-penguin\s+/g, ",");
  const kept =
    weight && withSpecificity(s.trim(), [weight[0], Math.max(0, weight[1] - 1), weight[2]]);
  if (kept === null) {
    throw new Error(`[optimize-web-css] no way to write "${sel}" one class lighter`);
  }
  return kept;
}

/**
 * Where a recipe without any class goes (`:where(.style-penguin .pk-x>:not(:last-child))`, from
 * `space-x-*` and `divide-*`). It has no class to lose, so a rule with one class would come down to
 * its weight. A layer inside the layer always loses to the rules beside it, as it did before.
 */
const NO_CLASS_LAYER = "@layer no-class";

/**
 * Baseline Chromium/Electron pseudo-class and pseudo-element allow-lists for Pass B selector-list
 * merging. Blink invalidates an entire comma-separated selector list if any branch contains an
 * unsupported pseudo (or nested `:has()` inside `:has()`), so Pass B only merges selectors whose
 * pseudos are universally supported across target Electron/Chromium builds.
 */
const SAFE_MERGE_PSEUDO_CLASSES = new Set([
  "hover",
  "active",
  "focus",
  "focus-visible",
  "focus-within",
  "visited",
  "link",
  "any-link",
  "target",
  "enabled",
  "disabled",
  "read-only",
  "read-write",
  "placeholder-shown",
  "autofill",
  "default",
  "checked",
  "indeterminate",
  "blank",
  "valid",
  "invalid",
  "in-range",
  "out-of-range",
  "required",
  "optional",
  "user-valid",
  "user-invalid",
  "root",
  "empty",
  "nth-child",
  "nth-last-child",
  "first-child",
  "last-child",
  "only-child",
  "nth-of-type",
  "nth-last-of-type",
  "first-of-type",
  "last-of-type",
  "only-of-type",
  "is",
  "where",
  "not",
  "has",
  "dir",
  "lang",
  "scope",
  "defined",
  "modal",
  "fullscreen",
  "popover-open",
  "open",
  // Legacy single-colon pseudo-elements
  "before",
  "after",
  "first-line",
  "first-letter",
]);

const SAFE_MERGE_PSEUDO_ELEMENTS = new Set([
  "before",
  "after",
  "first-line",
  "first-letter",
  "placeholder",
  "selection",
  "backdrop",
  "marker",
  "file-selector-button",
  "cue",
  "part",
  "slotted",
]);

/**
 * True if `sel` contains an unescaped vendor-prefixed pseudo-class or pseudo-element
 * (`::-moz-*`, `::-webkit-*`, `:-moz-*`, `:-webkit-*`, `::-ms-*`, `:-ms-*`, `::-o-*`, `:-o-*`).
 * Blink invalidates an entire comma-separated selector list when any branch has an unknown
 * pseudo-element/class, so rules with vendor pseudos must never be merged with any other selector.
 */
export function hasVendorPseudo(sel) {
  let bracket = 0;
  let quote = "";
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (ch === "\\" && i + 1 < sel.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < sel.length) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "[") {
      bracket++;
      continue;
    }
    if (ch === "]") {
      if (bracket > 0) bracket--;
      continue;
    }
    if (bracket === 0 && ch === ":") {
      let j = i + 1;
      if (sel[j] === ":") j++;
      if (/^-(?:moz|webkit|ms|o)-/i.test(sel.slice(j))) {
        return true;
      }
    }
  }
  return false;
}

/**
 * True iff every pseudo-class / pseudo-element in `sel` is on the baseline Chromium/Electron
 * allow-list (no vendor prefixes, no newer experimental pseudos like `:heading` or
 * `::scroll-button()`, and no nested `:has()` inside `:has()`), so merging `sel` into a
 * comma-separated selector list cannot invalidate sibling branches.
 */
export function isMergeSafeSelector(sel) {
  if (hasVendorPseudo(sel)) return false;
  let bracket = 0;
  let quote = "";
  let hasDepth = 0;
  const parenIsHas = [];
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (ch === "\\" && i + 1 < sel.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < sel.length) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === "[") {
      bracket++;
      continue;
    }
    if (ch === "]") {
      if (bracket > 0) bracket--;
      continue;
    }
    if (bracket > 0) continue;
    if (ch === "(") {
      parenIsHas.push(false);
      continue;
    }
    if (ch === ")") {
      if (parenIsHas.pop()) hasDepth--;
      continue;
    }
    if (ch === ":") {
      const doubleColon = sel[i + 1] === ":";
      const start = i + (doubleColon ? 2 : 1);
      const { raw, end } = readCssIdent(sel, start);
      const name = raw.toLowerCase();
      if (!name) return false;
      if (doubleColon) {
        if (!SAFE_MERGE_PSEUDO_ELEMENTS.has(name)) return false;
      } else {
        if (!SAFE_MERGE_PSEUDO_CLASSES.has(name)) return false;
        if (name === "has" && sel[end] === "(") {
          if (hasDepth > 0) return false;
          hasDepth++;
          parenIsHas.push(true);
          i = end;
          continue;
        }
      }
      i = end - 1;
    }
  }
  return true;
}

/**
 * Conservative safelist for classes produced at runtime by DOM libraries, Markdown/HTML engines,
 * or dynamic framework state (never pruned even if not seen verbatim in JS strings).
 */
const RUNTIME_CLASS_PREFIXES = [
  "katex",
  "math-",
  "xterm",
  "recharts-",
  "rdp-",
  "shiki",
  "hljs",
  "cm-",
  "mermaid",
  "lucide",
  "base-ui-",
];

const RUNTIME_EXACT_CLASSES = new Set([
  "dark",
  "light",
  "style-penguin",
  "group",
  "peer",
  "sr-only",
  "not-sr-only",
  "hidden",
  "block",
  "inline",
  "inline-block",
  "flex",
  "inline-flex",
  "grid",
  "invisible",
  "visible",
  "pointer-events-none",
  "pointer-events-auto",
  "transition-none",
  "animate-none",
  "animate-spin",
  "animate-pulse",
  "animate-in",
  "animate-out",
  "debug",
]);

function isRuntimeSafelisted(cls) {
  if (RUNTIME_EXACT_CLASSES.has(cls)) return true;
  for (const p of RUNTIME_CLASS_PREFIXES) {
    if (cls.startsWith(p)) return true;
  }
  return false;
}

/** Add class/slot tokens found inside an arbitrary string (including embedded HTML fragments). */
function recordStringTokens(text, exactTokens, exactSlots) {
  if (!text || text.length > 16384) return;
  for (const tok of text.split(/\s+/)) {
    if (tok) exactTokens.add(tok);
  }
  if (text.includes("class=") || text.includes("data-slot=")) {
    for (const m of text.matchAll(/class=["']([^"']+)["']/g)) {
      for (const tok of m[1].split(/\s+/)) if (tok) exactTokens.add(tok);
    }
    for (const m of text.matchAll(/data-slot=["']([^"']+)["']/g)) {
      if (m[1]) exactSlots.add(m[1]);
    }
  }
}

function recordDynamicPrefix(text, dynPrefixes) {
  if (!text) return;
  // Last non-whitespace fragment right before `${...}` or `+ expr`
  const m = text.match(/([^\s"'`]+)$/);
  if (!m) return;
  const frag = m[1];
  if (frag.length >= 2 && /[-:\[=\/(]$/.test(frag)) {
    dynPrefixes.add(frag);
  }
}

/**
 * Extract exact string tokens, dynamic prefixes, and `data-slot` values from JS/HTML texts
 * using TypeScript's real JS parser (handles regex literals, template spans, and escapes).
 */
export function scanBundleTokens({ jsChunks = [], htmlTexts = [] }) {
  const exactTokens = new Set();
  const dynPrefixes = new Set();
  const exactSlots = new Set();
  const pkPrefixes = new Set();
  let hasDynamicSlot = false;

  for (const html of htmlTexts) {
    recordStringTokens(html, exactTokens, exactSlots);
  }

  const ts = getTs();

  for (let idx = 0; idx < jsChunks.length; idx++) {
    const code = jsChunks[idx];
    if (!code) continue;

    if (ts) {
      const sf = ts.createSourceFile(
        `chunk_${idx}.js`,
        code,
        ts.ScriptTarget.ESNext,
        true,
        ts.ScriptKind.JS,
      );
      const visit = (node) => {
        if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
          const val = node.text;
          const rawVal = ts.isNoSubstitutionTemplateLiteral(node) ? node.rawText : undefined;
          recordStringTokens(val, exactTokens, exactSlots);
          if (rawVal && rawVal !== val) {
            recordStringTokens(rawVal, exactTokens, exactSlots);
          }
          // Check `"prefix-" + expr`
          if (
            node.parent &&
            ts.isBinaryExpression(node.parent) &&
            node.parent.operatorToken.kind === ts.SyntaxKind.PlusToken &&
            node.parent.left === node
          ) {
            recordDynamicPrefix(val, dynPrefixes);
            if (rawVal && rawVal !== val) {
              recordDynamicPrefix(rawVal, dynPrefixes);
            }
          }
          // Check `{ "data-slot": "value" }`
          if (
            node.parent &&
            ts.isPropertyAssignment(node.parent) &&
            node.parent.initializer === node
          ) {
            const nameNode = node.parent.name;
            const key =
              ts.isStringLiteral(nameNode) || ts.isIdentifier(nameNode) ? nameNode.text : "";
            if (key === "data-slot" && val) exactSlots.add(val);
          }
          return;
        }
        if (ts.isPropertyAssignment(node)) {
          const nameNode = node.name;
          const key =
            ts.isStringLiteral(nameNode) || ts.isIdentifier(nameNode) ? nameNode.text : "";
          if (
            key === "data-slot" &&
            !ts.isStringLiteral(node.initializer) &&
            !ts.isNoSubstitutionTemplateLiteral(node.initializer)
          ) {
            // Dynamic slot expression (e.g. ternary or prop): collect string literals inside, or fallback
            let foundDynamic = false;
            const scanInit = (n) => {
              if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
                if (n.text) exactSlots.add(n.text);
                return;
              }
              if (
                ts.isIdentifier(n) ||
                ts.isPropertyAccessExpression(n) ||
                ts.isCallExpression(n)
              ) {
                foundDynamic = true;
              }
              ts.forEachChild(n, scanInit);
            };
            scanInit(node.initializer);
            if (foundDynamic) hasDynamicSlot = true;
          }
        }
        if (ts.isCallExpression(node)) {
          // `setAttribute("data-slot", "...")`
          if (
            ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === "setAttribute" &&
            node.arguments.length >= 2 &&
            ts.isStringLiteral(node.arguments[0]) &&
            node.arguments[0].text === "data-slot"
          ) {
            const arg1 = node.arguments[1];
            if (ts.isStringLiteral(arg1) || ts.isNoSubstitutionTemplateLiteral(arg1)) {
              if (arg1.text) exactSlots.add(arg1.text);
            } else {
              hasDynamicSlot = true;
            }
          }
        }
        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
          // `el.dataset.slot = "..."`
          if (
            ts.isPropertyAccessExpression(node.left) &&
            node.left.name.text === "slot" &&
            ts.isPropertyAccessExpression(node.left.expression) &&
            node.left.expression.name.text === "dataset"
          ) {
            if (ts.isStringLiteral(node.right) || ts.isNoSubstitutionTemplateLiteral(node.right)) {
              if (node.right.text) exactSlots.add(node.right.text);
            } else {
              hasDynamicSlot = true;
            }
          }
        }
        if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) {
          const val = node.text;
          recordStringTokens(val, exactTokens, exactSlots);
          recordDynamicPrefix(val, dynPrefixes);
          if (node.rawText && node.rawText !== val) {
            recordStringTokens(node.rawText, exactTokens, exactSlots);
            recordDynamicPrefix(node.rawText, dynPrefixes);
          }
          return;
        }
        if (ts.isTemplateTail(node)) {
          recordStringTokens(node.text, exactTokens, exactSlots);
          if (node.rawText && node.rawText !== node.text) {
            recordStringTokens(node.rawText, exactTokens, exactSlots);
          }
          return;
        }
        ts.forEachChild(node, visit);
      };
      visit(sf);
    } else {
      // Fallback regex scan when typescript is unavailable
      for (const m of code.matchAll(/[A-Za-z0-9_!:@/\[\]().,%+*#=-]+/g)) {
        exactTokens.add(m[0]);
      }
      for (const m of code.matchAll(/(?:["'`\s])(pk-[a-z0-9-]+-)(?=["'`$\s+])/g)) {
        dynPrefixes.add(m[1]);
      }
      for (const m of code.matchAll(/["']data-slot["']\s*:\s*["']([^"']+)["']/g)) {
        exactSlots.add(m[1]);
      }
      hasDynamicSlot = true;
    }
  }

  // A bare "pk-" is never a meaningful prefix (`pk-${name}` names no class the scan can see) and
  // would keep every kit recipe in the eager sheet; the kit's part() takes its recipe whole.
  dynPrefixes.delete("pk-");
  for (const p of dynPrefixes) {
    if (p.startsWith("pk-")) pkPrefixes.add(p);
  }
  // Filter noisy non-class dynamic prefixes so prefix checks stay fast and tight
  const classDynPrefixes = [...dynPrefixes].filter(
    (p) =>
      p.length >= 2 &&
      p.length <= 48 &&
      !/^(?:https?:|\/|\.|--|#|\d|,)/.test(p) &&
      /^[A-Za-z@!-]/.test(p),
  );

  return {
    exactTokens,
    exactSlots,
    pkPrefixes: [...pkPrefixes],
    classDynPrefixes,
    hasDynamicSlot,
  };
}

/** Build fast lookup structures for dead class/slot/utility detection from scanned tokens. */
export function buildUsedIndex(input) {
  const scanned =
    typeof input === "string"
      ? scanBundleTokens({ jsChunks: [input], htmlTexts: [] })
      : "exactTokens" in input
        ? input
        : scanBundleTokens(input);

  const { exactTokens, exactSlots, pkPrefixes, classDynPrefixes, hasDynamicSlot } = scanned;

  const pkCache = new Map();
  const clsCache = new Map();
  const slotCache = new Map();
  const utilCache = new Map();

  function isPkUsed(cls) {
    const hit = pkCache.get(cls);
    if (hit !== undefined) return hit;
    if (exactTokens.has(cls)) {
      pkCache.set(cls, true);
      return true;
    }
    for (const p of pkPrefixes) {
      if (cls.startsWith(p)) {
        pkCache.set(cls, true);
        return true;
      }
    }
    pkCache.set(cls, false);
    return false;
  }

  function isClassUsed(cls) {
    const hit = clsCache.get(cls);
    if (hit !== undefined) return hit;
    if (exactTokens.has(cls) || isRuntimeSafelisted(cls)) {
      clsCache.set(cls, true);
      return true;
    }
    for (const p of classDynPrefixes) {
      if (cls.startsWith(p)) {
        clsCache.set(cls, true);
        return true;
      }
    }
    clsCache.set(cls, false);
    return false;
  }

  function isSlotUsed(slot) {
    const hit = slotCache.get(slot);
    if (hit !== undefined) return hit;
    let used = exactSlots.has(slot);
    if (!used && hasDynamicSlot) {
      // A kit part's slot is its recipe minus "pk-" (part("div", "pk-attachment-content")).
      used = exactTokens.has(slot) || exactTokens.has(`pk-${slot}`);
      if (!used) {
        for (const p of classDynPrefixes) {
          if (slot.startsWith(p)) {
            used = true;
            break;
          }
        }
      }
    }
    slotCache.set(slot, used);
    return used;
  }

  function isUtilityUsed(cls) {
    const hit = utilCache.get(cls);
    if (hit !== undefined) return hit;
    if (exactTokens.has(cls) || isRuntimeSafelisted(cls)) {
      utilCache.set(cls, true);
      return true;
    }
    for (const p of classDynPrefixes) {
      if (cls.startsWith(p)) {
        utilCache.set(cls, true);
        return true;
      }
    }
    utilCache.set(cls, false);
    return false;
  }

  return {
    isPkUsed,
    isClassUsed,
    isSlotUsed,
    isUtilityUsed,
    exactTokens,
  };
}

/**
 * Determine whether a single selector branch is provably dead under `used`.
 * Checks:
 *  - top-level `.pk-*`, `.showcase*`, `.ui-*`, and `[data-slot=...]`
 *  - recursively inside positive `:is(...)`, `:where(...)`, `:has(...)` (NEVER `:not(...)`!):
 *    an OR-group `:is(b1, b2)`/`:where(b1, b2)`/`:has(b1, b2)` is dead iff EVERY branch inside it is dead.
 *  - in `@layer utilities`, the defining utility class (checked on the pre-flattened selector).
 */
function isSelectorDead(sel, layer, used, preFlatUtilCls = null) {
  // 1. Check top-level classes
  const topClasses = extractTopLevelClassTokens(sel);
  for (const cls of topClasses) {
    if (cls.startsWith("pk-") && !used.isPkUsed(cls)) return true;
    if (
      (cls === "showcase" || cls.startsWith("showcase-") || cls.startsWith("ui-")) &&
      !used.isClassUsed(cls)
    ) {
      return true;
    }
  }
  // 2. Check top-level `[data-slot=...]`
  const topSlots = extractTopLevelSlotNames(sel);
  for (const slot of topSlots) {
    if (!used.isSlotUsed(slot)) return true;
  }
  // 3. Check `@layer utilities` defining class
  if (layer === "utilities") {
    const utilCls = preFlatUtilCls ?? extractUtilityClass(sel);
    if (
      utilCls &&
      !utilCls.startsWith("pk-") &&
      !utilCls.startsWith("ui-") &&
      !utilCls.startsWith("showcase") &&
      !used.isUtilityUsed(utilCls)
    ) {
      return true;
    }
  }
  // 4. Recurse into top-level positive `:is(...)`, `:where(...)`, `:has(...)` (skip `:not(...)`)
  let paren = 0;
  let bracket = 0;
  let quote = "";
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (ch === "\\" && i + 1 < sel.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < sel.length) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (paren === 0 && bracket === 0 && ch === ":") {
      const { raw: fnName, end } = readCssIdent(sel, i + 1);
      const lower = fnName.toLowerCase();
      if ((lower === "is" || lower === "where" || lower === "has") && sel[end] === "(") {
        const close = findMatchingDelim(sel, end, "(", ")");
        if (close > end) {
          const inner = sel.slice(end + 1, close).trim();
          const branches = splitTopLevel(inner, ",");
          if (branches.length > 0 && branches.every((b) => isSelectorDead(b, "", used, null))) {
            return true;
          }
          i = close;
          continue;
        }
      }
      if (lower === "not" && sel[end] === "(") {
        const close = findMatchingDelim(sel, end, "(", ")");
        if (close > end) {
          i = close;
          continue;
        }
      }
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
  }
  return false;
}

/** Conservative CSS property conflict family so shorthand/longhand and alias pairs always collide. */
function propertyFamily(prop) {
  const p = prop.trim().toLowerCase();
  if (p.startsWith("--")) return p;
  if (p === "all") return "*";
  const unprefixed = p.startsWith("-webkit-")
    ? p.slice(8)
    : p.startsWith("-moz-")
      ? p.slice(5)
      : p.startsWith("-ms-")
        ? p.slice(4)
        : p.startsWith("-o-")
          ? p.slice(3)
          : p;
  if (
    unprefixed === "gap" ||
    unprefixed === "row-gap" ||
    unprefixed === "column-gap" ||
    unprefixed === "grid-gap" ||
    unprefixed === "grid-row-gap" ||
    unprefixed === "grid-column-gap"
  ) {
    return "gap";
  }
  if (
    unprefixed === "top" ||
    unprefixed === "right" ||
    unprefixed === "bottom" ||
    unprefixed === "left" ||
    unprefixed.startsWith("inset")
  ) {
    return "inset";
  }
  if (unprefixed === "line-height" || unprefixed.startsWith("font")) return "font";
  if (
    unprefixed === "line-clamp" ||
    unprefixed === "max-lines" ||
    unprefixed === "block-ellipsis" ||
    unprefixed === "continue"
  ) {
    return "line-clamp";
  }
  if (
    unprefixed === "white-space" ||
    unprefixed === "white-space-collapse" ||
    unprefixed === "white-space-trim" ||
    unprefixed === "text-wrap" ||
    unprefixed === "text-wrap-mode" ||
    unprefixed === "text-wrap-style"
  ) {
    return "white-space";
  }
  if (unprefixed === "word-wrap" || unprefixed === "overflow-wrap") {
    return "overflow-wrap";
  }
  if (
    unprefixed.startsWith("break-") ||
    unprefixed.startsWith("page-break-") ||
    unprefixed.startsWith("column-break-")
  ) {
    return "break";
  }
  if (unprefixed === "columns" || unprefixed.startsWith("column-")) {
    return "column";
  }
  if (unprefixed === "color-adjust" || unprefixed === "print-color-adjust") {
    return "print-color-adjust";
  }
  if (
    unprefixed === "vertical-align" ||
    unprefixed === "baseline-source" ||
    unprefixed === "alignment-baseline" ||
    unprefixed === "baseline-shift"
  ) {
    return "vertical-align";
  }
  if (
    unprefixed.startsWith("offset") ||
    unprefixed === "motion" ||
    unprefixed.startsWith("motion-")
  ) {
    return "offset";
  }
  if (
    unprefixed.startsWith("align-") ||
    unprefixed.startsWith("justify-") ||
    unprefixed.startsWith("place-")
  ) {
    return "align";
  }
  if (
    unprefixed === "translate" ||
    unprefixed === "scale" ||
    unprefixed === "rotate" ||
    unprefixed.startsWith("transform")
  ) {
    return "transform";
  }
  if (
    unprefixed === "width" ||
    unprefixed === "height" ||
    unprefixed === "inline-size" ||
    unprefixed === "block-size" ||
    unprefixed.startsWith("min-") ||
    unprefixed.startsWith("max-")
  ) {
    return "size";
  }
  return unprefixed.split("-")[0];
}

function bodyFamilies(body) {
  if (body.includes("{")) return new Set(["*"]);
  const fams = new Set();
  for (const decl of splitTopLevel(body, ";")) {
    const colon = decl.indexOf(":");
    if (colon <= 0) return new Set(["*"]);
    fams.add(propertyFamily(decl.slice(0, colon)));
  }
  return fams;
}

function nodeFamilies(node) {
  if (node.fams) return node.fams;
  if (node.kind === "rule") {
    node.fams = bodyFamilies(node.body);
    return node.fams;
  }
  if (node.kind === "at" && Array.isArray(node.children)) {
    const fams = new Set();
    for (const c of node.children) {
      const cf = nodeFamilies(c);
      if (cf.has("*")) {
        node.fams = new Set(["*"]);
        return node.fams;
      }
      for (const f of cf) fams.add(f);
    }
    node.fams = fams;
    return node.fams;
  }
  node.fams = new Set(["*"]);
  return node.fams;
}

function familiesConflict(a, b) {
  if (a.has("*") || b.has("*")) return true;
  for (const f of a) {
    if (b.has(f)) return true;
  }
  return false;
}

/**
 * Safe cascade-preserving block optimization:
 *  1. Coalesce same-prelude `@media`/`@container` blocks when no intervening node writes any
 *     conflicting property family.
 *  2. Merge duplicate exact selectors when no intervening node writes any conflicting property.
 *  3. Merge identical declaration bodies (`A { body }` + `B { body }` -> `A,B { body }`) when no
 *     intervening node writes any conflicting property family.
 *  4. Drop earlier flat rules completely shadowed by a later identical-selector rule.
 */
function optimizeBlockNodes(nodes, stats) {
  // Pass A: coalesce same-prelude `@media` / `@container` blocks
  const coalesced = [];
  for (const n of nodes) {
    if (
      n.kind === "at" &&
      (n.atName === "media" || n.atName === "container") &&
      Array.isArray(n.children)
    ) {
      const nf = nodeFamilies(n);
      let merged = false;
      if (!nf.has("*")) {
        for (let k = coalesced.length - 1; k >= 0; k--) {
          const prev = coalesced[k];
          if (prev.kind === "at" && prev.prelude === n.prelude && Array.isArray(prev.children)) {
            prev.children.push(...n.children);
            prev.fams = null;
            stats.coalescedAtBlocks++;
            merged = true;
            break;
          }
          if (familiesConflict(nf, nodeFamilies(prev))) break;
        }
      }
      if (!merged) coalesced.push(n);
    } else {
      coalesced.push(n);
    }
  }

  // Recurse into coalesced `@media`/`@container` blocks so newly-adjacent inner rules merge too!
  for (const n of coalesced) {
    if (n.kind === "at" && Array.isArray(n.children)) {
      n.children = optimizeBlockNodes(n.children, stats);
      n.fams = null;
    }
  }

  // Pass B: merge non-conflicting duplicate exact selectors and identical declaration bodies
  const merged = [];
  for (const n of coalesced) {
    if (n.kind !== "rule" || n.body.includes("{")) {
      merged.push(n);
      continue;
    }
    const nf = nodeFamilies(n);
    let didMerge = false;
    if (!nf.has("*")) {
      for (let k = merged.length - 1; k >= 0; k--) {
        const prev = merged[k];
        if (prev.kind === "rule" && !prev.body.includes("{")) {
          if (prev.selector === n.selector) {
            const sep = prev.body.endsWith(";") ? "" : ";";
            prev.body = dedupeDeclarations(`${prev.body}${sep}${n.body}`);
            prev.fams = null;
            stats.mergedRules++;
            didMerge = true;
            break;
          }
          if (
            prev.body === n.body &&
            isMergeSafeSelector(prev.selector) &&
            isMergeSafeSelector(n.selector)
          ) {
            const branches = new Set([
              ...splitTopLevel(prev.selector, ","),
              ...splitTopLevel(n.selector, ","),
            ]);
            prev.selector = [...branches].join(",");
            stats.mergedBodies++;
            didMerge = true;
            break;
          }
        }
        if (familiesConflict(nf, nodeFamilies(prev))) break;
      }
    }
    if (!didMerge) merged.push(n);
  }

  return dedupeShadowedRules(merged, stats);
}

/**
 * True when a pruned selector branch is owned by `@prismshadow/penguin-kit` and should be emitted
 * into the lazy `kit-extra.css` companion sheet rather than discarded:
 *  - Every pruned rule in `@layer components.recipes` (`.pk-*`, their `[data-slot=...]` /
 *    `[data-entering]` / `[data-exiting]` branches).
 *  - Pruned kit rules outside `@layer utilities` and `@layer ui-*` (e.g. unlayered
 *    `@media(prefers-reduced-motion:reduce)` rules targeting `.pk-*` or kit `[data-slot=...]`).
 * Pruned Tailwind utilities (`@layer utilities`) stay pruned.
 */
function isKitOwnedDeadSelector(sel, layer, used) {
  if (layer === "utilities" || layer.startsWith("ui-")) return false;
  if (layer === "components.recipes") return true;
  // Outside components.recipes (e.g. unlayered @media reduced-motion from kit/tokens.css),
  // confirm the branch is dead because of a `.pk-*` class or a kit `[data-slot=...]` (not `.ui-*`).
  const topClasses = extractTopLevelClassTokens(sel);
  for (const cls of topClasses) {
    if (cls.startsWith("pk-") && !used.isPkUsed(cls)) return true;
  }
  const topSlots = extractTopLevelSlotNames(sel);
  for (const slot of topSlots) {
    if (!used.isSlotUsed(slot)) return true;
  }
  let paren = 0;
  let bracket = 0;
  let quote = "";
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (quote) {
      if (ch === "\\" && i + 1 < sel.length) i++;
      else if (ch === quote) quote = "";
      continue;
    }
    if (ch === "\\" && i + 1 < sel.length) {
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (paren === 0 && bracket === 0 && ch === ":") {
      const { raw: fnName, end } = readCssIdent(sel, i + 1);
      const lower = fnName.toLowerCase();
      if ((lower === "is" || lower === "where" || lower === "has") && sel[end] === "(") {
        const close = findMatchingDelim(sel, end, "(", ")");
        if (close > end) {
          const inner = sel.slice(end + 1, close).trim();
          const branches = splitTopLevel(inner, ",");
          if (branches.length > 0 && branches.every((b) => isKitOwnedDeadSelector(b, "", used))) {
            return true;
          }
          i = close;
          continue;
        }
      }
      if (lower === "not" && sel[end] === "(") {
        const close = findMatchingDelim(sel, end, "(", ")");
        if (close > end) {
          i = close;
          continue;
        }
      }
    }
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
  }
  return false;
}

/**
 * Parse a CSS block into parallel main and kit-extra AST node lists, applying unwrapping,
 * `.style-penguin` stripping, Blink `:is()` flattening, universal debucketing, dead-rule pruning
 * (routing pruned kit-owned rules into `kitExtraNodes` in identical `@layer` names and relative
 * order), and cascade-safe merging.
 */
function processCssBlock(src, start, end, layer, used, stats, emitKitExtra, nextOrder) {
  const mainNodes = [];
  const kitExtraNodes = [];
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
      if (paren === 0 && bracket === 0 && (ch === "{" || ch === ";" || ch === "}")) break;
      i++;
    }

    if (i >= end) {
      mainNodes.push({ kind: "raw", order: nextOrder(), text: src.slice(preludeStart, end) });
      break;
    }
    const delim = src[i];
    if (delim === ";" || delim === "}") {
      mainNodes.push({ kind: "raw", order: nextOrder(), text: src.slice(preludeStart, i + 1) });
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

    if (prelude.startsWith("@")) {
      const atMatch = prelude.match(/^@([A-Za-z0-9_-]+)/);
      const atName = atMatch ? atMatch[1].toLowerCase() : "";
      if (SKIP_BLOCK_ATRULES.has(atName)) {
        const text = `${prelude}{${src.slice(bodyStart, bodyEnd)}}`;
        const order = nextOrder();
        if (
          atName === "keyframes" ||
          atName === "-webkit-keyframes" ||
          atName === "-moz-keyframes"
        ) {
          const kfMatch = prelude.match(/^@(?:-(?:webkit|moz)-)?keyframes\s+([^\s{]+)/i);
          const name = kfMatch ? kfMatch[1].replace(/^["']|["']$/g, "") : "";
          mainNodes.push({ kind: "keyframes", name, order, text });
        } else if (atName === "property") {
          const propMatch = prelude.match(/^@property\s+(--[A-Za-z0-9_-]+)/i);
          const name = propMatch ? propMatch[1] : "";
          mainNodes.push({ kind: "property", name, order, text });
        } else {
          mainNodes.push({ kind: "raw", order, text });
        }
      } else if (atName === "supports" && isColorMixSupports(prelude)) {
        stats.unwrappedSupports++;
        const inner = processCssBlock(
          src,
          bodyStart,
          bodyEnd,
          layer,
          used,
          stats,
          emitKitExtra,
          nextOrder,
        );
        for (const n of inner.mainNodes) mainNodes.push(n);
        for (const n of inner.kitExtraNodes) kitExtraNodes.push(n);
      } else {
        const order = nextOrder();
        const nextLayer = atName === "layer" ? prelude.slice("@layer".length).trim() : layer;
        const inner = processCssBlock(
          src,
          bodyStart,
          bodyEnd,
          nextLayer,
          used,
          stats,
          emitKitExtra,
          nextOrder,
        );
        if (inner.mainNodes.length > 0) {
          mainNodes.push({ kind: "at", atName, prelude, order, children: inner.mainNodes });
        } else {
          stats.droppedEmptyBlocks++;
        }
        if (inner.kitExtraNodes.length > 0) {
          kitExtraNodes.push({ kind: "at", atName, prelude, order, children: inner.kitExtraNodes });
        }
      }
    } else {
      const order = nextOrder();
      const branches = splitTopLevel(prelude, ",");
      const liveMain = [];
      const deadKit = [];
      const noClass = new Set();
      for (const rawBranch of branches) {
        // Capture defining utility class BEFORE flattening `:is(...)` rewrites!
        const preFlatUtil = layer === "utilities" ? extractUtilityClass(rawBranch) : null;
        const stripped =
          layer === "components.recipes" ? stripStylePenguinPrefix(rawBranch) : rawBranch;
        if (stripped !== rawBranch) stats.strippedStylePenguin++;
        const flattened = flattenAncestorIs(stripped);
        if (flattened.length !== 1 || flattened[0] !== stripped) stats.flattenedIs++;
        for (const flat of flattened) {
          const debucketed = debucketUniversalSelector(flat, layer);
          if (debucketed.length !== 1 || debucketed[0] !== flat) stats.debucketedUniversal++;
          for (const branch of debucketed) {
            if (layer === "components.recipes" && selectorSpecificity(rawBranch)?.[1] === 0) {
              // Among `!important` declarations the inner layer would win.
              if (/!\s*important/.test(src.slice(bodyStart, bodyEnd))) {
                throw new Error(`[optimize-web-css] !important without a class: "${rawBranch}"`);
              }
              noClass.add(branch);
            }
            if (isSelectorDead(branch, layer, used, preFlatUtil)) {
              stats.prunedSelectors++;
              if (emitKitExtra && isKitOwnedDeadSelector(branch, layer, used)) {
                deadKit.push(branch);
              }
              continue;
            }
            liveMain.push(branch);
          }
        }
      }
      if (liveMain.length === 0) {
        stats.prunedRules++;
      }
      if (liveMain.length === 0 && deadKit.length === 0) {
        continue;
      }
      const rawBody = src.slice(bodyStart, bodyEnd);
      const cleanBody = unwrapNestedColorMix(rawBody).trim();
      if (!cleanBody) {
        if (liveMain.length > 0) stats.prunedRules++;
        continue;
      }
      const add = (nodes, selectors) => {
        for (const light of [false, true]) {
          const own = selectors.filter((sel) => noClass.has(sel) === light);
          if (own.length === 0) continue;
          const children = selectorLists(own).map((selector) => ({
            kind: "rule",
            order,
            selector,
            body: cleanBody,
          }));
          if (!light) nodes.push(...children);
          else
            nodes.push({ kind: "at", atName: "layer", prelude: NO_CLASS_LAYER, order, children });
        }
      };
      if (liveMain.length > 0) add(mainNodes, liveMain);
      if (deadKit.length > 0) {
        stats.kitExtraRules++;
        add(kitExtraNodes, deadKit);
      }
    }
  }
  return { mainNodes, kitExtraNodes };
}

/**
 * The selector lists one rule is written with. A branch with a vendor-prefixed pseudo stands alone:
 * one that a browser does not know would take the whole list with it. A source rule names several
 * scrollers with `:is(...)::-webkit-scrollbar`, which arrives here as one branch for each.
 */
function selectorLists(branches) {
  const all = [...new Set(branches)];
  const alone = all.filter(hasVendorPseudo);
  if (alone.length === 0 || all.length === 1) return [all.join(",")];
  const together = all.filter((branch) => !hasVendorPseudo(branch));
  return together.length > 0 ? [together.join(","), ...alone] : alone;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isIdentReferenced(cssText, ident) {
  if (!ident || !cssText) return false;
  const re = new RegExp(`(?<![A-Za-z0-9_-])${escapeRegExp(ident)}(?![A-Za-z0-9_-])`);
  return re.test(cssText);
}

function isIdentInBundles(ident, jsChunks, htmlTexts) {
  if (!ident) return false;
  const re = new RegExp(`(?<![A-Za-z0-9_-])${escapeRegExp(ident)}(?![A-Za-z0-9_-])`);
  for (const chunk of jsChunks) {
    if (chunk && chunk.includes(ident) && re.test(chunk)) return true;
  }
  for (const html of htmlTexts) {
    if (html && html.includes(ident) && re.test(html)) return true;
  }
  return false;
}

function serializeNodesFiltered(nodes, skipKinds) {
  let out = "";
  for (const n of nodes) {
    if (skipKinds && skipKinds.has(n.kind)) continue;
    if (n.kind === "rule") {
      out += `${n.selector}{${n.body}}`;
    } else if (n.kind === "at" && Array.isArray(n.children)) {
      const inner = serializeNodesFiltered(n.children, skipKinds);
      if (inner.length > 0) out += `${n.prelude}{${inner}}`;
    } else {
      out += n.text;
    }
  }
  return out;
}

/** Insert `node` into `list` sorted by original source `order` to preserve relative order. */
function insertOrdered(list, node) {
  let idx = list.length;
  while (idx > 0 && (list[idx - 1].order ?? 0) > (node.order ?? 0)) idx--;
  list.splice(idx, 0, node);
}

/**
 * Move `@keyframes` / `@property` nodes of `targetKind` from `mainList` into `extraList` (at
 * matching enclosing `@layer`/`@media` nesting and original relative order) whenever the name is
 * referenced ONLY by `kitExtra` and NOT by `main` or any JS/HTML bundle.
 */
function relocateAtRuleKind(
  mainList,
  extraList,
  targetKind,
  mainRefText,
  extraRefText,
  jsChunks,
  htmlTexts,
  onMoved,
) {
  const kept = [];
  for (const node of mainList) {
    if (node.kind === targetKind && node.name) {
      if (
        isIdentReferenced(extraRefText, node.name) &&
        !isIdentReferenced(mainRefText, node.name) &&
        !isIdentInBundles(node.name, jsChunks, htmlTexts)
      ) {
        insertOrdered(extraList, node);
        onMoved();
        continue;
      }
      kept.push(node);
    } else if (node.kind === "at" && Array.isArray(node.children)) {
      let extraBlock = extraList.find(
        (e) => e.kind === "at" && e.prelude === node.prelude && e.order === node.order,
      );
      const childExtra = extraBlock ? extraBlock.children : [];
      node.children = relocateAtRuleKind(
        node.children,
        childExtra,
        targetKind,
        mainRefText,
        extraRefText,
        jsChunks,
        htmlTexts,
        onMoved,
      );
      if (!extraBlock && childExtra.length > 0) {
        insertOrdered(extraList, {
          kind: "at",
          atName: node.atName,
          prelude: node.prelude,
          order: node.order,
          children: childExtra,
        });
      }
      if (node.children.length > 0) kept.push(node);
    } else {
      kept.push(node);
    }
  }
  return kept;
}

function optimizeTree(nodes, stats) {
  for (const n of nodes) {
    if (n.kind === "at" && Array.isArray(n.children)) {
      n.children = optimizeTree(n.children, stats);
      n.fams = null;
    }
  }
  return optimizeBlockNodes(nodes, stats);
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

/** Drop earlier flat rules in the same block whose exact selector AND every property are completely overridden by a later rule. */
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
    if (n.kind === "rule") {
      out += `${n.selector}{${n.body}}`;
    } else if (n.kind === "at" && Array.isArray(n.children)) {
      const inner = serializeNodes(n.children);
      if (inner.length > 0) out += `${n.prelude}{${inner}}`;
    } else {
      out += n.text;
    }
  }
  return out;
}

export function optimizeWebCss(css, bundleText = "", options = {}) {
  const emitKitExtra = options.emitKitExtra ?? true;
  const stats = {
    originalBytes: css.length,
    finalBytes: 0,
    kitExtraBytes: 0,
    kitExtraRules: 0,
    kitExtraKeyframes: 0,
    kitExtraProperties: 0,
    rewrittenBlinkRules: 0,
    unwrappedSupports: 0,
    strippedStylePenguin: 0,
    flattenedIs: 0,
    debucketedUniversal: 0,
    prunedSelectors: 0,
    prunedRules: 0,
    droppedEmptyBlocks: 0,
    coalescedAtBlocks: 0,
    mergedRules: 0,
    mergedBodies: 0,
  };

  // Pass 1: run Blink selector debucketer on untouched compiled CSS so `:is()`/`:where()`
  // lists expand cleanly into individual comma branches with valid syntax.
  const { code: debucketed, rewrittenRules } = optimizeBlinkSelectors(css);
  stats.rewrittenBlinkRules = rewrittenRules;

  // Build exact AST token index across all emitted JS chunks and HTML documents.
  const jsChunks = options.jsChunks ?? (bundleText ? [bundleText] : []);
  const htmlTexts = options.htmlTexts ?? [];
  const used = buildUsedIndex({ jsChunks, htmlTexts });

  // Pass 2: unwrap @supports color-mix, strip leading `.style-penguin`, flatten `:is()`
  // ancestors, debucket universal rules, prune dead rules (routing pruned kit-owned rules
  // to `kitExtraNodes` in original `@layer` names and relative order).
  let orderSeq = 0;
  const nextOrder = () => ++orderSeq;
  let { mainNodes, kitExtraNodes } = processCssBlock(
    debucketed,
    0,
    debucketed.length,
    "",
    used,
    stats,
    emitKitExtra,
    nextOrder,
  );

  // Pass 3: move kit-owned `@keyframes` and `@property` declarations that are referenced ONLY
  // by `kitExtraNodes` (never by `mainNodes` or JS/HTML bundles) into `kitExtraNodes`.
  if (emitKitExtra && kitExtraNodes.length > 0) {
    const mainRulesOnly = serializeNodesFiltered(mainNodes, new Set(["keyframes", "property"]));
    const extraRulesOnly = serializeNodes(kitExtraNodes);
    mainNodes = relocateAtRuleKind(
      mainNodes,
      kitExtraNodes,
      "keyframes",
      mainRulesOnly,
      extraRulesOnly,
      jsChunks,
      htmlTexts,
      () => {
        stats.kitExtraKeyframes++;
      },
    );
    const mainWithoutProps = serializeNodesFiltered(mainNodes, new Set(["property"]));
    const extraWithKf = serializeNodes(kitExtraNodes);
    mainNodes = relocateAtRuleKind(
      mainNodes,
      kitExtraNodes,
      "property",
      mainWithoutProps,
      extraWithKf,
      jsChunks,
      htmlTexts,
      () => {
        stats.kitExtraProperties++;
      },
    );
  }

  // Pass 4: cascade-safe `@media`/`@container` coalescing and rule/body merging on both sheets.
  const optMain = optimizeTree(mainNodes, stats);
  const extraOptStats = { coalescedAtBlocks: 0, mergedRules: 0, mergedBodies: 0 };
  const optExtra = kitExtraNodes.length > 0 ? optimizeTree(kitExtraNodes, extraOptStats) : [];

  const code = serializeNodes(optMain);
  const kitExtraCss = serializeNodes(optExtra);
  stats.finalBytes = code.length;
  stats.kitExtraBytes = kitExtraCss.length;
  return { code, kitExtraCss, stats };
}

/** Extract the rightmost compound selector (subject element) of a single complex selector. */
function subjectCompound(sel) {
  const s = sel.trim();
  let paren = 0;
  let bracket = 0;
  let quote = "";
  let lastCombEnd = 0;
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
    if (ch === "(") paren++;
    else if (ch === ")") paren--;
    else if (ch === "[") bracket++;
    else if (ch === "]") bracket--;
    else if (
      paren === 0 &&
      bracket === 0 &&
      (/\s/.test(ch) || ch === ">" || ch === "+" || ch === "~")
    ) {
      lastCombEnd = i + 1;
    }
  }
  return s.slice(lastCombEnd).trim();
}

/**
 * The names (classes, slots) by which a rule can reach its own element. A name in `:is(…)` or
 * `:where(…)` counts like one written outside; one in `:not(…)` is of an element the rule leaves out.
 */
function subjectNames(sel) {
  const subject = subjectCompound(sel);
  const subjClasses = new Set(extractTopLevelClassTokens(subject));
  const subjSlots = new Set(extractTopLevelSlotNames(subject));
  let quote = "";
  for (let i = 0; i < subject.length; i++) {
    const ch = subject[i];
    if (quote) {
      if (ch === "\\") i++;
      else if (ch === quote) quote = "";
    } else if (ch === "\\") i++;
    else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "[" || ch === "(") {
      const close = findMatchingDelim(subject, i, ch, ch === "[" ? "]" : ")");
      if (close < 0) break;
      if (ch === "(" && /:(?:is|where)$/i.test(subject.slice(0, i))) {
        for (const branch of splitTopLevel(subject.slice(i + 1, close), ",")) {
          const inner = subjectNames(branch);
          for (const name of inner.subjClasses) subjClasses.add(name);
          for (const name of inner.subjSlots) subjSlots.add(name);
        }
      }
      i = close;
    }
  }
  return { subjClasses, subjSlots };
}

const GLOBAL_MODIFIER_CLASSES = new Set(["style-penguin", "dark", "light"]);

/**
 * Extract the positive required class and attribute token set of a single selector branch
 * (outside `:not(...)`), excluding global root modifiers (`.style-penguin`, `.dark`, `.light`).
 */
function extractPositiveTokenSet(sel) {
  const tokens = new Set();
  const collect = (s) => {
    let paren = 0;
    let bracket = 0;
    let quote = "";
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
      if (paren === 0 && bracket === 0) {
        if (ch === ".") {
          const { raw, end } = readCssIdent(s, i + 1);
          if (raw) {
            const name = unescapeCssIdent(raw);
            if (!GLOBAL_MODIFIER_CLASSES.has(name)) tokens.add(`.${name}`);
          }
          i = end - 1;
          continue;
        }
        if (ch === "[") {
          const end = findMatchingDelim(s, i, "[", "]");
          if (end > i) {
            // Normalize optional quotes around attribute values: `[data-slot="foo"]` -> `[data-slot=foo]`
            const attr = s
              .slice(i, end + 1)
              .replace(/=\s*["']([^"'\s]+)["'](\s*])/g, "=$1$2")
              .replace(/\s+/g, " ");
            tokens.add(attr);
            i = end;
            continue;
          }
        }
        if (ch === ":") {
          const { raw: fnName, end } = readCssIdent(s, i + 1);
          const lower = fnName.toLowerCase();
          if (s[end] === "(") {
            const close = findMatchingDelim(s, end, "(", ")");
            if (close > end) {
              if (lower === "is" || lower === "where" || lower === "has") {
                const branches = splitTopLevel(s.slice(end + 1, close), ",");
                if (branches.length === 1) {
                  collect(branches[0]);
                } else if (branches.length > 1) {
                  // Intersection of tokens common to every OR branch (always required), plus
                  // an OR-group signature token so distinct OR-groups stay distinguishable.
                  const perBranch = branches.map((b) => extractPositiveTokenSet(b));
                  for (const tok of perBranch[0]) {
                    if (perBranch.every((set) => set.has(tok))) tokens.add(tok);
                  }
                  const sig = perBranch
                    .map((set) => [...set].sort().join("&"))
                    .filter(Boolean)
                    .sort()
                    .join("|");
                  if (sig) tokens.add(`:${lower}(${sig})`);
                }
              }
              // Skip `:not(...)` (negated tokens are not positive requirements)
              i = close;
              continue;
            }
          }
        }
      }
      if (ch === "(") paren++;
      else if (ch === ")") paren--;
      else if (ch === "[") bracket++;
      else if (ch === "]") bracket--;
    }
  };
  collect(sel);
  return tokens;
}

/** Parse flat style-rule branches and declared layer names from a CSS string for verification. */
export function parseStyleBranches(css) {
  const branches = [];
  const layers = new Set();
  const rules = [];
  let seq = 0;

  const walk = (src, start, end, layer, atStack) => {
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
        if (ch === "(") paren++;
        else if (ch === ")") paren--;
        else if (ch === "[") bracket++;
        else if (ch === "]") bracket--;
        if (paren === 0 && bracket === 0 && (ch === "{" || ch === ";" || ch === "}")) break;
        i++;
      }
      if (i >= end) break;
      if (src[i] === ";" || src[i] === "}") {
        const stmt = src.slice(preludeStart, i).trim();
        if (stmt.startsWith("@layer ")) {
          for (const name of stmt.slice(7).split(",")) {
            const trimmed = name.trim();
            if (trimmed) layers.add(trimmed);
          }
        }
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
        if (ch === "{") depth++;
        else if (ch === "}") depth--;
        i++;
      }
      const bodyEnd = i - 1;
      if (prelude.startsWith("@")) {
        const atMatch = prelude.match(/^@([A-Za-z0-9_-]+)/);
        const atName = atMatch ? atMatch[1].toLowerCase() : "";
        if (SKIP_BLOCK_ATRULES.has(atName)) continue;
        if (atName === "supports" && isColorMixSupports(prelude)) {
          walk(src, bodyStart, bodyEnd, layer, atStack);
          continue;
        }
        const nextLayer =
          atName === "layer" && prelude !== NO_CLASS_LAYER
            ? prelude.slice("@layer".length).trim()
            : layer;
        if (nextLayer) layers.add(nextLayer);
        walk(
          src,
          bodyStart,
          bodyEnd,
          nextLayer,
          atName === "layer" ? atStack : [...atStack, prelude],
        );
      } else {
        const body = unwrapNestedColorMix(src.slice(bodyStart, bodyEnd)).trim();
        const parts = splitTopLevel(prelude, ",");
        rules.push({ layer, selectorList: parts, body });
        for (const sel of parts) {
          branches.push({
            seq: seq++,
            layer,
            atContext: atStack.join(" | "),
            selector: sel,
            body,
            tokens: extractPositiveTokenSet(sel),
            ...subjectNames(sel),
            fams: bodyFamilies(body),
            spec: selectorSpecificity(sel),
          });
        }
      }
    }
  };
  walk(css, 0, css.length, "", []);
  return { branches, rules, layers };
}

/** The parts of a transition that a body sets, or null where it sets all of them at once. */
function transitionParts(body) {
  const parts = new Set();
  for (const decl of splitTopLevel(body, ";")) {
    const prop = decl.slice(0, decl.indexOf(":")).trim().toLowerCase();
    if (propertyFamily(prop) !== "transition") continue;
    const part = prop.replace(/^-[a-z]+-(?=transition)/, "");
    if (part === "transition") return null;
    parts.add(part);
  }
  return parts;
}

/**
 * Whether one of the two rules can override the other. As `familiesConflict`, but
 * `transition-duration` never overrides `transition-property`.
 */
function branchesConflict(a, b) {
  if (!familiesConflict(a.fams, b.fams)) return false;
  if (a.fams.has("*") || b.fams.has("*")) return true;
  if ([...a.fams].some((f) => f !== "transition" && b.fams.has(f))) return true;
  const [ofA, ofB] = [transitionParts(a.body), transitionParts(b.body)];
  return ofA === null || ofB === null || [...ofA].some((part) => ofB.has(part));
}

function isSubset(sub, sup) {
  if (sub.size > sup.size) return false;
  for (const item of sub) {
    if (!sup.has(item)) return false;
  }
  return true;
}

/**
 * Build-time cascade-equivalence proof between `mainCss` and the lazy `kitExtraCss` sheet.
 * Throws a descriptive Error (failing the build) if any invariant is violated:
 *  1. Every `@layer` in `kitExtraCss` exists in `mainCss`.
 *  2. When `jsChunks`/`htmlTexts` are provided, every selector in `kitExtraCss` is provably dead
 *     for the host app bundle (cannot match any element the host app renders).
 *  3. No selector in `kitExtraCss` has an empty class/attribute token set or shares a token set
 *     (equal or subset) with any `mainCss` rule in the same cascade layer.
 *  4. No `kitExtraCss` selector that shares a subject class/slot (also one inside `:is()` or
 *     `:where()`) with a `mainCss` rule in the same layer can invert cascade order relative to
 *     `unprunedCss` (when provided).
 *  5. Neither sheet merges any vendor-prefixed pseudo into a comma-separated selector list.
 */
export function verifyKitExtraCascade(mainCss, kitExtraCss, options = {}) {
  if (!kitExtraCss || kitExtraCss.trim().length === 0) {
    return {
      ok: true,
      checkedExtraRules: 0,
      checkedExtraBranches: 0,
      checkedMainBranches: 0,
      layers: [],
    };
  }

  const main = parseStyleBranches(mainCss);
  const extra = parseStyleBranches(kitExtraCss);
  const errors = [];

  // 1. Layer parity check
  for (const layer of extra.layers) {
    if (!main.layers.has(layer)) {
      errors.push(`kit-extra.css introduces layer "${layer}" which is absent from main sheet`);
    }
  }

  // 2. Host app deadness proof
  const used =
    options.jsChunks || options.htmlTexts
      ? buildUsedIndex({ jsChunks: options.jsChunks ?? [], htmlTexts: options.htmlTexts ?? [] })
      : null;

  // Group main branches by layer for O(1) layer lookup
  const mainByLayer = new Map();
  for (const m of main.branches) {
    let list = mainByLayer.get(m.layer);
    if (!list) {
      list = [];
      mainByLayer.set(m.layer, list);
    }
    list.push(m);
  }

  // 3. Token-set disjointness + deadness check
  for (const e of extra.branches) {
    if (e.tokens.size === 0) {
      errors.push(
        `kit-extra selector "${e.selector}" (layer "${e.layer}") has no class/attribute token`,
      );
      continue;
    }
    if (used && !isSelectorDead(e.selector, e.layer, used)) {
      errors.push(
        `kit-extra selector "${e.selector}" (layer "${e.layer}") is live in the host app bundle`,
      );
    }
    const mains = mainByLayer.get(e.layer) ?? [];
    for (const m of mains) {
      if (isSubset(e.tokens, m.tokens)) {
        errors.push(
          `kit-extra selector "${e.selector}" shares class/attribute token set {${[...e.tokens].join(", ")}} with main rule "${m.selector}" in layer "${e.layer}"`,
        );
        break;
      }
    }
  }

  // 4. Subject-token overlap cascade-order proof against unprunedCss (when provided)
  if (options.unprunedCss) {
    const { code: unprunedDebucketed } = optimizeBlinkSelectors(options.unprunedCss);
    const unpruned = parseStyleBranches(unprunedDebucketed);
    // Record earliest source position of each normalized (layer, selector, body)
    const firstPos = new Map();
    const lastPos = new Map();
    for (const u of unpruned.branches) {
      const normSel =
        u.layer === "components.recipes" ? stripStylePenguinPrefix(u.selector) : u.selector;
      const key = `${u.layer}\0${u.atContext}\0${normSel}\0${u.body}`;
      if (!firstPos.has(key)) firstPos.set(key, u.seq);
      lastPos.set(key, u.seq);
    }
    for (const e of extra.branches) {
      const eKey = `${e.layer}\0${e.atContext}\0${e.selector}\0${e.body}`;
      const ePos = firstPos.get(eKey);
      if (ePos === undefined) continue;
      const mains = mainByLayer.get(e.layer) ?? [];
      for (const m of mains) {
        if (m.atContext !== e.atContext) continue;
        let sharesSubject = false;
        for (const c of e.subjClasses) {
          if (m.subjClasses.has(c)) {
            sharesSubject = true;
            break;
          }
        }
        if (!sharesSubject) {
          for (const s of e.subjSlots) {
            if (m.subjSlots.has(s)) {
              sharesSubject = true;
              break;
            }
          }
        }
        if (!sharesSubject) continue;
        if (!branchesConflict(e, m)) continue;
        if (e.body === m.body) continue;
        if (e.spec !== null && m.spec !== null && !equalSpecificity(e.spec, m.spec)) continue;
        const mKey = `${m.layer}\0${m.atContext}\0${m.selector}\0${m.body}`;
        const mPos = lastPos.get(mKey);
        if (mPos !== undefined && mPos > ePos) {
          errors.push(
            `cascade order inversion in layer "${e.layer}": kit-extra "${e.selector}" (#${ePos}) preceded main "${m.selector}" (#${mPos}) with equal specificity and conflicting properties`,
          );
        }
      }
    }
  }

  // 5. Vendor-pseudo selector list safety check
  for (const [label, parsed] of [
    ["main", main],
    ["kit-extra", extra],
  ]) {
    for (const r of parsed.rules) {
      if (r.selectorList.length > 1 && r.selectorList.some((s) => hasVendorPseudo(s))) {
        errors.push(
          `${label} sheet merged vendor-prefixed pseudo into selector list: "${r.selectorList.join(",")}"`,
        );
      }
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `[verifyKitExtraCascade] ${errors.length} cascade invariant violation(s):\n- ${errors.slice(0, 10).join("\n- ")}`,
    );
  }

  return {
    ok: true,
    checkedExtraRules: extra.rules.length,
    checkedExtraBranches: extra.branches.length,
    checkedMainBranches: main.branches.length,
    layers: [...extra.layers].sort(),
  };
}
