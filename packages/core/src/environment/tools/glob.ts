/**
 * Linear-time, non-backtracking path glob matcher for `list_files`, `search_files`, and `.gitignore`.
 *
 * Uses dynamic programming over Unicode code-point tokens and path segments instead of compiling
 * globs to backtracking `RegExp`s, guaranteeing polynomial O(P * N) evaluation even on adversarial
 * wildcard sequences like `*a*a*a*a*b` or repeated globstars.
 */

export interface CompiledGlob {
  /** True when the pattern ended with `/` (matches directories only). */
  readonly directoryOnly: boolean;
  /** Matches a slash-separated relative path (no leading or trailing `/`). */
  matches(relPath: string, isDirectory: boolean): boolean;
  /**
   * Whether any entry inside `relDir` (slash-separated, no leading or trailing `/`) could
   * possibly match this glob. Used to prune irrelevant directory subtrees early.
   */
  canDescend(relDir: string): boolean;
}

export interface GlobKit {
  readonly maxAlternatives: number;
  normalizeRelPath(raw: string): string;
  expandBraces(pattern: string): { ok: true; patterns: string[] } | { ok: false; error: string };
  validateSegment(segPattern: string): string | null;
  matchSegment(segPattern: string, segment: string): boolean;
  matchSegments(patSegs: readonly string[], pathSegs: readonly string[]): boolean;
  compileGlob(rawPattern: string): { ok: true; glob: CompiledGlob } | { ok: false; error: string };
}

/**
 * Self-contained factory (captures zero outer module bindings so `fs-worker.ts` can embed it
 * verbatim inside the confined Node helper subprocess).
 */
export function createGlobKit(): GlobKit {
  const MAX_ALTERNATIVES = 32;

  const POSIX_CLASSES = new Set([
    "alnum",
    "alpha",
    "ascii",
    "blank",
    "cntrl",
    "digit",
    "graph",
    "lower",
    "print",
    "punct",
    "space",
    "upper",
    "word",
    "xdigit",
  ]);

  function matchesPosixClass(cls: string, cp: number): boolean {
    const isDigit = cp >= 0x30 && cp <= 0x39;
    const isUpper = cp >= 0x41 && cp <= 0x5a;
    const isLower = cp >= 0x61 && cp <= 0x7a;
    const isAlpha = isUpper || isLower;
    const isAlnum = isAlpha || isDigit;
    switch (cls) {
      case "digit":
        return isDigit;
      case "upper":
        return isUpper;
      case "lower":
        return isLower;
      case "alpha":
        return isAlpha;
      case "alnum":
        return isAlnum;
      case "word":
        return isAlnum || cp === 0x5f;
      case "xdigit":
        return isDigit || (cp >= 0x41 && cp <= 0x46) || (cp >= 0x61 && cp <= 0x66);
      case "ascii":
        return cp >= 0x00 && cp <= 0x7f;
      case "blank":
        return cp === 0x20 || cp === 0x09;
      case "space":
        return cp === 0x20 || (cp >= 0x09 && cp <= 0x0d);
      case "cntrl":
        return (cp >= 0x00 && cp <= 0x1f) || cp === 0x7f;
      case "graph":
        return cp >= 0x21 && cp <= 0x7e;
      case "print":
        return cp >= 0x20 && cp <= 0x7e;
      case "punct":
        return cp >= 0x21 && cp <= 0x7e && !isAlnum;
      default:
        return false;
    }
  }

  function normalizeRelPath(raw: string): string {
    return raw.replace(/^\/+|\/+$/g, "");
  }

  /**
   * Expands top-level and nested `{a,b}` brace groups up to `MAX_ALTERNATIVES`. Unbalanced or
   * single-item `{foo}` braces are treated literally, matching standard shell/glob behavior.
   */
  function expandBraces(
    pattern: string,
  ): { ok: true; patterns: string[] } | { ok: false; error: string } {
    const queue: string[] = [pattern];
    const results: string[] = [];

    while (queue.length > 0) {
      const cur = queue.shift()!;
      const group = findFirstBraceGroup(cur);
      if (group === null) {
        results.push(cur);
        if (results.length > MAX_ALTERNATIVES) {
          return {
            ok: false,
            error: `glob expands to more than ${MAX_ALTERNATIVES} alternatives`,
          };
        }
        continue;
      }
      const prefix = cur.slice(0, group.start);
      const suffix = cur.slice(group.end + 1);
      for (const item of group.items) {
        if (queue.length + results.length >= MAX_ALTERNATIVES * 2) {
          return {
            ok: false,
            error: `glob expands to more than ${MAX_ALTERNATIVES} alternatives`,
          };
        }
        queue.push(`${prefix}${item}${suffix}`);
      }
    }
    return { ok: true, patterns: results };
  }

  function findFirstBraceGroup(s: string): { start: number; end: number; items: string[] } | null {
    let inBracket = false;
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i]!;
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (inBracket) {
        if (ch === "]") inBracket = false;
        continue;
      }
      if (ch === "[") {
        inBracket = true;
        continue;
      }
      if (ch === "{") {
        let depth = 1;
        let bracket = false;
        const items: string[] = [];
        let partStart = i + 1;
        for (let j = i + 1; j < s.length; j += 1) {
          const c = s[j]!;
          if (c === "\\") {
            j += 1;
            continue;
          }
          if (bracket) {
            if (c === "]") bracket = false;
            continue;
          }
          if (c === "[") {
            bracket = true;
            continue;
          }
          if (c === "{") depth += 1;
          else if (c === "}") {
            depth -= 1;
            if (depth === 0) {
              if (items.length === 0) break;
              items.push(s.slice(partStart, j));
              return { start: i, end: j, items };
            }
          } else if (c === "," && depth === 1) {
            items.push(s.slice(partStart, j));
            partStart = j + 1;
          }
        }
      }
    }
    return null;
  }

  interface CharToken {
    kind: "star" | "any" | "lit" | "class";
    ch?: string;
    negated?: boolean;
    chars?: Set<string>;
    ranges?: Array<[number, number]>;
    posixClasses?: string[];
  }

  function parseCharClass(
    cps: readonly string[],
    start: number,
  ): { ok: true; token: CharToken; nextIndex: number } | { ok: false; error: string } {
    let i = start + 1;
    if (i >= cps.length) {
      return { ok: false, error: 'unclosed character class "[" in glob pattern' };
    }
    let negated = false;
    if (cps[i] === "!" || cps[i] === "^") {
      negated = true;
      i += 1;
    }
    const chars = new Set<string>();
    const ranges: Array<[number, number]> = [];
    const posixClasses: string[] = [];
    let closed = false;
    let hasItem = false;

    while (i < cps.length) {
      const c = cps[i]!;
      if (c === "]" && hasItem) {
        closed = true;
        i += 1;
        break;
      }

      // POSIX bracket expression `[:digit:]`, `[:alpha:]`, etc.
      if (c === "[" && cps[i + 1] === ":") {
        let closePos = -1;
        for (let k = i + 2; k + 1 < cps.length; k += 1) {
          if (cps[k] === ":" && cps[k + 1] === "]") {
            closePos = k;
            break;
          }
        }
        if (closePos !== -1) {
          const clsName = cps.slice(i + 2, closePos).join("");
          if (!POSIX_CLASSES.has(clsName)) {
            return { ok: false, error: `unknown POSIX character class "[:${clsName}:]"` };
          }
          posixClasses.push(clsName);
          hasItem = true;
          i = closePos + 2;
          continue;
        }
      }

      hasItem = true;
      let curChar = c;
      if (c === "\\" && i + 1 < cps.length) {
        curChar = cps[i + 1]!;
        i += 2;
      } else {
        i += 1;
      }

      if (i + 1 < cps.length && cps[i] === "-" && cps[i + 1] !== "]") {
        i += 1; // skip '-'
        let endChar = cps[i]!;
        if (endChar === "\\" && i + 1 < cps.length) {
          endChar = cps[i + 1]!;
          i += 2;
        } else {
          i += 1;
        }
        const lo = curChar.codePointAt(0)!;
        const hi = endChar.codePointAt(0)!;
        if (lo > hi) {
          return {
            ok: false,
            error: `invalid character range "${curChar}-${endChar}" in glob pattern`,
          };
        }
        ranges.push([lo, hi]);
      } else {
        chars.add(curChar);
      }
    }

    if (!closed) {
      return { ok: false, error: 'unclosed character class "[" in glob pattern' };
    }
    return {
      ok: true,
      token: { kind: "class", negated, chars, ranges, posixClasses },
      nextIndex: i,
    };
  }

  function parseSegmentTokens(
    segPattern: string,
  ): { ok: true; tokens: CharToken[] } | { ok: false; error: string } {
    const cps = Array.from(segPattern);
    const tokens: CharToken[] = [];
    let i = 0;
    while (i < cps.length) {
      const ch = cps[i]!;
      if (ch === "\\") {
        if (i + 1 < cps.length) {
          tokens.push({ kind: "lit", ch: cps[i + 1]! });
          i += 2;
        } else {
          tokens.push({ kind: "lit", ch: "\\" });
          i += 1;
        }
        continue;
      }
      if (ch === "*") {
        while (cps[i] === "*") i += 1;
        tokens.push({ kind: "star" });
        continue;
      }
      if (ch === "?") {
        tokens.push({ kind: "any" });
        i += 1;
        continue;
      }
      if (ch === "[") {
        const parsed = parseCharClass(cps, i);
        if (!parsed.ok) return parsed;
        tokens.push(parsed.token);
        i = parsed.nextIndex;
        continue;
      }
      tokens.push({ kind: "lit", ch });
      i += 1;
    }
    return { ok: true, tokens };
  }

  function tokenMatchesChar(tok: CharToken, ch: string): boolean {
    if (tok.kind === "any") return true;
    if (tok.kind === "lit") return tok.ch === ch;
    if (tok.kind === "class") {
      let hit = tok.chars!.has(ch);
      const cp = ch.codePointAt(0)!;
      if (!hit && tok.ranges!.length > 0) {
        for (const [lo, hi] of tok.ranges!) {
          if (cp >= lo && cp <= hi) {
            hit = true;
            break;
          }
        }
      }
      if (!hit && tok.posixClasses!.length > 0) {
        for (const cls of tok.posixClasses!) {
          if (matchesPosixClass(cls, cp)) {
            hit = true;
            break;
          }
        }
      }
      return tok.negated ? !hit : hit;
    }
    return false;
  }

  /** Linear two-pointer wildcard matcher over a single path segment (no `/`). */
  function matchTokens(tokens: readonly CharToken[], chars: readonly string[]): boolean {
    let ti = 0;
    let ci = 0;
    let starTi = -1;
    let starCi = 0;
    while (ci < chars.length) {
      const tok = tokens[ti];
      if (tok !== undefined && tok.kind === "star") {
        starTi = ti;
        starCi = ci;
        ti += 1;
      } else if (tok !== undefined && tokenMatchesChar(tok, chars[ci]!)) {
        ti += 1;
        ci += 1;
      } else if (starTi !== -1) {
        ti = starTi + 1;
        starCi += 1;
        ci = starCi;
      } else {
        return false;
      }
    }
    while (ti < tokens.length && tokens[ti]!.kind === "star") ti += 1;
    return ti === tokens.length;
  }

  const segmentCache = new Map<string, CharToken[] | null>();
  function getSegmentTokens(segPattern: string): CharToken[] | null {
    if (segmentCache.has(segPattern)) return segmentCache.get(segPattern)!;
    if (segmentCache.size > 2048) segmentCache.clear();
    const parsed = parseSegmentTokens(segPattern);
    const val = parsed.ok ? parsed.tokens : null;
    segmentCache.set(segPattern, val);
    return val;
  }

  function validateSegment(segPattern: string): string | null {
    if (segPattern === "*" || segPattern === "**") return null;
    const parsed = parseSegmentTokens(segPattern);
    return parsed.ok ? null : parsed.error;
  }

  function matchSegment(segPattern: string, segment: string): boolean {
    if (segPattern === "*") return true;
    const tokens = getSegmentTokens(segPattern);
    if (tokens === null) return false;
    const chars = Array.from(segment);
    return matchTokens(tokens, chars);
  }

  /**
   * Matches normalized pattern segments (`"**"` for globstar, otherwise single-segment patterns)
   * against path segments using O(P * S) DP — zero backtracking.
   */
  function matchSegments(patSegs: readonly string[], pathSegs: readonly string[]): boolean {
    const pLen = patSegs.length;
    const sLen = pathSegs.length;
    let dp = new Uint8Array(sLen + 1);
    dp[0] = 1;

    for (let pi = 0; pi < pLen; pi += 1) {
      const pat = patSegs[pi]!;
      const next = new Uint8Array(sLen + 1);
      if (pat === "**") {
        let seen = 0;
        for (let si = 0; si <= sLen; si += 1) {
          if (dp[si] === 1) seen = 1;
          next[si] = seen;
        }
      } else {
        for (let si = 0; si < sLen; si += 1) {
          if (dp[si] === 1 && matchSegment(pat, pathSegs[si]!)) {
            next[si + 1] = 1;
          }
        }
      }
      dp = next;
    }
    return dp[sLen] === 1;
  }

  function splitPatternSegments(alt: string): string[] {
    const raw = alt.split("/").filter((s) => s.length > 0 && s !== ".");
    const collapsed: string[] = [];
    for (const seg of raw) {
      if (seg === "**" && collapsed[collapsed.length - 1] === "**") continue;
      collapsed.push(seg);
    }
    return collapsed;
  }

  function canDescendAlternative(patSegs: readonly string[], dirSegs: readonly string[]): boolean {
    const firstGlobstar = patSegs.indexOf("**");
    if (firstGlobstar === -1) {
      if (patSegs.length <= dirSegs.length) return false;
      for (let i = 0; i < dirSegs.length; i += 1) {
        if (!matchSegment(patSegs[i]!, dirSegs[i]!)) return false;
      }
      return true;
    }
    const limit = Math.min(firstGlobstar, dirSegs.length);
    for (let i = 0; i < limit; i += 1) {
      if (!matchSegment(patSegs[i]!, dirSegs[i]!)) return false;
    }
    return true;
  }

  function compileGlob(
    rawPattern: string,
  ): { ok: true; glob: CompiledGlob } | { ok: false; error: string } {
    const trimmed = rawPattern.trim();
    if (trimmed.length === 0) {
      return { ok: false, error: "expected a non-empty glob pattern" };
    }
    const directoryOnly = trimmed.endsWith("/") && !trimmed.endsWith("\\/");
    const stripped = trimmed.replace(/^(?:\.\/)+/, "").replace(/^\/+|\/+$/g, "");
    if (stripped.length === 0) {
      return { ok: false, error: "expected a non-empty glob pattern" };
    }
    const expanded = expandBraces(stripped);
    if (!expanded.ok) return expanded;
    const alternatives = expanded.patterns
      .map(splitPatternSegments)
      .filter((segs) => segs.length > 0);
    if (alternatives.length === 0) {
      return { ok: false, error: "expected a non-empty glob pattern" };
    }
    for (const segs of alternatives) {
      for (const seg of segs) {
        const err = validateSegment(seg);
        if (err !== null) return { ok: false, error: err };
      }
    }

    return {
      ok: true,
      glob: {
        directoryOnly,
        matches(relPath: string, isDirectory: boolean): boolean {
          if (directoryOnly && !isDirectory) return false;
          const norm = normalizeRelPath(relPath);
          if (norm.length === 0) return false;
          const pathSegs = norm.split("/");
          return alternatives.some((alt) => matchSegments(alt, pathSegs));
        },
        canDescend(relDir: string): boolean {
          const norm = normalizeRelPath(relDir);
          if (norm.length === 0) return true;
          const dirSegs = norm.split("/");
          return alternatives.some((alt) => canDescendAlternative(alt, dirSegs));
        },
      },
    };
  }

  return {
    maxAlternatives: MAX_ALTERNATIVES,
    normalizeRelPath,
    expandBraces,
    validateSegment,
    matchSegment,
    matchSegments,
    compileGlob,
  };
}

const defaultGlobKit = createGlobKit();

export const compileGlob = defaultGlobKit.compileGlob;
export const defaultGlobEngine = defaultGlobKit;
