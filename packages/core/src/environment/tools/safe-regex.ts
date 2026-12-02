/**
 * Safe, bounded-time regular-expression and literal line matching for `search_files`.
 *
 * Defense in depth against catastrophic backtracking (ReDoS):
 * 1. Upfront static analysis rejects invalid syntax, patterns past the length bound, nested
 *    quantifiers (star-height > 1, e.g. `(a+)+`, `(a*)*`, `(?:a+){2,}`), quantified groups that
 *    can match the empty string (`(a?)+`, `(a|)+`), quantified overlapping alternations
 *    (`(a|a)+`, `(a|ab)+`), and backreferences paired with repetition before touching the
 *    filesystem.
 * 2. Runtime evaluation runs batches of lines inside a reusable `node:vm` context with a strict
 *    per-batch millisecond timeout (`TerminateExecution`), so even a subtle super-linear regex
 *    on a long line terminates within milliseconds instead of stalling the host or worker loop.
 */
import vm from "node:vm";

export interface MatchLocation {
  readonly lineIndex: number;
  readonly matchStart: number;
  readonly matchEnd: number;
}

export type BatchMatchOutcome =
  | { readonly ok: true; readonly hits: readonly MatchLocation[] }
  | { readonly ok: false; readonly timedOut: boolean; readonly message: string };

export interface LineMatcher {
  matchBatch(lines: readonly string[]): BatchMatchOutcome;
}

export interface RegexKit {
  readonly maxPatternLength: number;
  validatePattern(
    pattern: string,
    literal: boolean,
  ): { ok: true } | { ok: false; detail: string; hint: string };
  createMatcher(pattern: string, literal: boolean, timeoutMs?: number): LineMatcher;
}

/**
 * Self-contained factory (captures zero outer module bindings so `fs-worker.ts` can embed it
 * verbatim inside the confined Node helper subprocess).
 */
export function createRegexKit(vmMod: typeof vm): RegexKit {
  const MAX_PATTERN_LENGTH = 1000;
  const DEFAULT_BATCH_TIMEOUT_MS = 50;

  function stripV8Echo(pattern: string, err: unknown): string {
    const message = err instanceof Error ? err.message : String(err);
    const echoed = `Invalid regular expression: /${pattern}/`;
    if (!message.startsWith(echoed)) return message;
    const rest = message.slice(echoed.length);
    const colon = rest.indexOf(": ");
    return colon === -1 ? message : rest.slice(colon + 2);
  }

  interface GroupSummary {
    hasRepetition: boolean;
    canMatchEmpty: boolean;
    hasAlternation: boolean;
    /** Conservative set of possible first ASCII characters (or `"ANY"` when unbounded/complex). */
    altBranches: Array<Set<string> | "ANY">;
    hasBackreference: boolean;
  }

  /**
   * Reads a quantifier starting at `s[pos]`, returning `{ end, repeatsMoreThanOnce, optional }`
   * where `end` is the index after any lazy `?` modifier. Null when `s[pos]` is not a quantifier.
   */
  function readQuantifier(
    s: string,
    pos: number,
  ): { end: number; repeatsMoreThanOnce: boolean; optional: boolean } | null {
    const ch = s[pos];
    if (ch === "*") {
      const end = s[pos + 1] === "?" ? pos + 2 : pos + 1;
      return { end, repeatsMoreThanOnce: true, optional: true };
    }
    if (ch === "+") {
      const end = s[pos + 1] === "?" ? pos + 2 : pos + 1;
      return { end, repeatsMoreThanOnce: true, optional: false };
    }
    if (ch === "?") {
      const end = s[pos + 1] === "?" ? pos + 2 : pos + 1;
      return { end, repeatsMoreThanOnce: false, optional: true };
    }
    if (ch === "{") {
      const m = /^\{(\d+)(?:,(\d*))?\}/.exec(s.slice(pos));
      if (!m) return null;
      const min = Number(m[1]);
      const max = m[2] === undefined ? min : m[2] === "" ? Number.POSITIVE_INFINITY : Number(m[2]);
      const rawEnd = pos + m[0].length;
      const end = s[rawEnd] === "?" ? rawEnd + 1 : rawEnd;
      return {
        end,
        repeatsMoreThanOnce: max > 1,
        optional: min === 0,
      };
    }
    return null;
  }

  function skipCharClass(s: string, start: number): number {
    let i = start + 1;
    if (s[i] === "^") i += 1;
    if (s[i] === "]") i += 1;
    while (i < s.length) {
      if (s[i] === "\\") {
        i += 2;
        continue;
      }
      if (s[i] === "]") return i + 1;
      i += 1;
    }
    return s.length;
  }

  function expandClassLead(s: string, start: number, end: number): Set<string> | "ANY" {
    if (s[start + 1] === "^") return "ANY";
    const out = new Set<string>();
    let i = start + 1;
    const close = end - 1;
    while (i < close) {
      if (s[i] === "\\") return "ANY";
      const c = s[i]!;
      if (i + 2 < close && s[i + 1] === "-") {
        const hi = s[i + 2]!;
        const loCode = c.charCodeAt(0);
        const hiCode = hi.charCodeAt(0);
        if (hiCode - loCode > 64) return "ANY";
        for (let code = loCode; code <= hiCode; code += 1) {
          out.add(String.fromCharCode(code));
        }
        i += 3;
      } else {
        out.add(c);
        i += 1;
      }
    }
    return out.size > 0 ? out : "ANY";
  }

  /**
   * Static safety walk over an already syntax-valid JS regular expression. Returns a human
   * explanation string when an unsafe construct is detected, or `null` when safe.
   */
  function findSafetyIssue(pattern: string): string | null {
    if (pattern.length > MAX_PATTERN_LENGTH) {
      return `pattern length (${pattern.length}) exceeds the ${MAX_PATTERN_LENGTH}-character limit`;
    }

    let pos = 0;

    function parseSequence(stopAtCloseParen: boolean): GroupSummary | { unsafe: string } {
      let hasRepetition = false;
      let hasBackreference = false;
      let branchNonEmpty = false;
      let branchLead: Set<string> | "ANY" | null = null;
      const altBranches: Array<Set<string> | "ANY"> = [];
      let anyBranchEmpty = false;
      let adjacentDotStars = 0;

      const finishBranch = (): void => {
        if (!branchNonEmpty) anyBranchEmpty = true;
        altBranches.push(branchLead ?? "ANY");
        branchNonEmpty = false;
        branchLead = null;
        adjacentDotStars = 0;
      };

      while (pos < pattern.length) {
        const ch = pattern[pos]!;
        if (stopAtCloseParen && ch === ")") {
          pos += 1;
          break;
        }
        if (ch === "|") {
          finishBranch();
          pos += 1;
          continue;
        }

        let atomCanEmpty = false;
        let atomHasRepetition = false;
        let atomLead: Set<string> | "ANY" = "ANY";
        let atomIsWildcardRepeat = false;

        if (ch === "(") {
          pos += 1;
          let isLookaround = false;
          if (pattern[pos] === "?") {
            if (pattern[pos + 1] === ":" || pattern[pos + 1] === "=" || pattern[pos + 1] === "!") {
              isLookaround = pattern[pos + 1] !== ":";
              pos += 2;
            } else if (
              pattern[pos + 1] === "<" &&
              (pattern[pos + 2] === "=" || pattern[pos + 2] === "!")
            ) {
              isLookaround = true;
              pos += 3;
            } else if (pattern[pos + 1] === "<") {
              const closeIdx = pattern.indexOf(">", pos + 2);
              if (closeIdx !== -1) pos = closeIdx + 1;
            } else {
              const colonIdx = pattern.indexOf(":", pos + 1);
              if (colonIdx !== -1 && /^[ims-]+$/.test(pattern.slice(pos + 1, colonIdx))) {
                pos = colonIdx + 1;
              }
            }
          }
          const inner = parseSequence(true);
          if ("unsafe" in inner) return inner;
          if (isLookaround) {
            if (inner.hasRepetition) {
              // Quantifiers inside lookarounds paired with outer repetition often go quadratic/exponential;
              // record repetition so an outer quantifier catches it, and mark empty-width.
              atomHasRepetition = true;
            }
            atomCanEmpty = true;
          } else {
            atomCanEmpty = inner.canMatchEmpty;
            atomHasRepetition = inner.hasRepetition;
            if (inner.hasBackreference) hasBackreference = true;
            if (inner.altBranches.length === 1) {
              atomLead = inner.altBranches[0]!;
            } else {
              atomLead = "ANY";
            }
          }
          const q = readQuantifier(pattern, pos);
          if (q !== null) {
            pos = q.end;
            if (q.repeatsMoreThanOnce) {
              hasRepetition = true;
              if (!isLookaround && inner.hasRepetition) {
                return {
                  unsafe: "nested repetition quantifiers can cause catastrophic backtracking",
                };
              }
              if (!isLookaround && inner.hasBackreference) {
                return {
                  unsafe:
                    "a quantified group containing a backreference can cause catastrophic backtracking",
                };
              }
              if (!isLookaround && inner.canMatchEmpty) {
                return {
                  unsafe:
                    "a quantified group that can match empty text can cause catastrophic backtracking",
                };
              }
              if (!isLookaround && inner.hasAlternation && branchesOverlap(inner.altBranches)) {
                return {
                  unsafe:
                    "a quantified alternation with overlapping branches can cause catastrophic backtracking",
                };
              }
            }
            if (q.optional) atomCanEmpty = true;
          }
        } else if (ch === "[") {
          const classEnd = skipCharClass(pattern, pos);
          atomLead = expandClassLead(pattern, pos, classEnd);
          pos = classEnd;
          const q = readQuantifier(pattern, pos);
          if (q !== null) {
            pos = q.end;
            if (q.repeatsMoreThanOnce) {
              hasRepetition = true;
              if (atomLead === "ANY") atomIsWildcardRepeat = true;
            }
            if (q.optional) atomCanEmpty = true;
          }
        } else if (ch === "^" || ch === "$") {
          pos += 1;
          atomCanEmpty = true;
        } else if (ch === "\\") {
          const next = pattern[pos + 1] ?? "";
          let isBackrefAtom = false;
          pos += 2;
          if (/^[1-9]$/.test(next) || next === "k") {
            hasBackreference = true;
            isBackrefAtom = true;
            if (next === "k" && pattern[pos] === "<") {
              const closeIdx = pattern.indexOf(">", pos + 1);
              if (closeIdx !== -1) pos = closeIdx + 1;
            }
            atomCanEmpty = true;
          } else if (next === "b" || next === "B") {
            atomCanEmpty = true;
          } else if ("dDwWsS".includes(next)) {
            atomLead = "ANY";
          } else if ((next === "p" || next === "P" || next === "u") && pattern[pos] === "{") {
            const closeIdx = pattern.indexOf("}", pos + 1);
            if (closeIdx !== -1) pos = closeIdx + 1;
            atomLead = "ANY";
          } else {
            atomLead = new Set([next]);
          }
          const q = readQuantifier(pattern, pos);
          if (q !== null) {
            pos = q.end;
            if (q.repeatsMoreThanOnce) {
              if (isBackrefAtom) {
                return {
                  unsafe: "a quantified backreference can cause catastrophic backtracking",
                };
              }
              hasRepetition = true;
              if (atomLead === "ANY") atomIsWildcardRepeat = true;
            }
            if (q.optional) atomCanEmpty = true;
          }
        } else {
          pos += 1;
          atomLead = ch === "." ? "ANY" : new Set([ch]);
          const q = readQuantifier(pattern, pos);
          if (q !== null) {
            pos = q.end;
            if (q.repeatsMoreThanOnce) {
              hasRepetition = true;
              if (ch === ".") atomIsWildcardRepeat = true;
            }
            if (q.optional) atomCanEmpty = true;
          }
        }

        if (atomIsWildcardRepeat) {
          adjacentDotStars += 1;
          if (adjacentDotStars >= 3) {
            return {
              unsafe:
                "three or more consecutive broad wildcard repetitions can cause polynomial backtracking",
            };
          }
        } else if (!atomCanEmpty && atomLead !== "ANY") {
          adjacentDotStars = 0;
        }

        if (atomHasRepetition) hasRepetition = true;
        if (!branchNonEmpty && branchLead === null) {
          branchLead = atomLead;
        } else if (!branchNonEmpty && branchLead !== null && branchLead !== "ANY") {
          if (atomLead === "ANY") branchLead = "ANY";
          else for (const c of atomLead) branchLead.add(c);
        }
        if (!atomCanEmpty) branchNonEmpty = true;
      }

      finishBranch();
      return {
        hasRepetition,
        canMatchEmpty: anyBranchEmpty,
        hasAlternation: altBranches.length > 1,
        altBranches,
        hasBackreference,
      };
    }

    const summary = parseSequence(false);
    if ("unsafe" in summary) return summary.unsafe;
    return null;
  }

  function branchesOverlap(branches: ReadonlyArray<Set<string> | "ANY">): boolean {
    const seen = new Set<string>();
    for (const b of branches) {
      if (b === "ANY") return true;
      for (const ch of b) {
        if (seen.has(ch)) return true;
        seen.add(ch);
      }
    }
    return false;
  }

  function validatePattern(
    pattern: string,
    literal: boolean,
  ): { ok: true } | { ok: false; detail: string; hint: string } {
    if (literal) {
      if (pattern.length > MAX_PATTERN_LENGTH) {
        return {
          ok: false,
          detail: `pattern length (${pattern.length}) exceeds the ${MAX_PATTERN_LENGTH}-character limit`,
          hint: "Shorten the search string.",
        };
      }
      return { ok: true };
    }
    try {
      new RegExp(pattern);
    } catch (err) {
      return {
        ok: false,
        detail: `invalid regular expression (${stripV8Echo(pattern, err)})`,
        hint: "Escape regex metacharacters or set literal: true to search for exact text.",
      };
    }
    const unsafe = findSafetyIssue(pattern);
    if (unsafe !== null) {
      return {
        ok: false,
        detail: `unsafe regular expression (${unsafe})`,
        hint: "Simplify nested or overlapping quantifiers, or set literal: true to search for exact text.",
      };
    }
    return { ok: true };
  }

  function createMatcher(
    pattern: string,
    literal: boolean,
    timeoutMs: number = DEFAULT_BATCH_TIMEOUT_MS,
  ): LineMatcher {
    if (literal) {
      return {
        matchBatch(lines: readonly string[]): BatchMatchOutcome {
          const hits: MatchLocation[] = [];
          for (let i = 0; i < lines.length; i += 1) {
            const idx = lines[i]!.indexOf(pattern);
            if (idx !== -1) {
              hits.push({ lineIndex: i, matchStart: idx, matchEnd: idx + pattern.length });
            }
          }
          return { ok: true, hits };
        },
      };
    }

    const state: {
      re: RegExp;
      lines: readonly string[];
      hits: Array<{ lineIndex: number; matchStart: number; matchEnd: number }>;
    } = {
      re: new RegExp(pattern),
      lines: [],
      hits: [],
    };
    const context = vmMod.createContext(state);
    const script = new vmMod.Script(
      "hits.length = 0; " +
        "for (let i = 0; i < lines.length; i += 1) { " +
        "  re.lastIndex = 0; " +
        "  const m = re.exec(lines[i]); " +
        "  if (m !== null) hits.push({ lineIndex: i, matchStart: m.index, matchEnd: m.index + m[0].length }); " +
        "}",
    );

    return {
      matchBatch(lines: readonly string[]): BatchMatchOutcome {
        state.lines = lines;
        try {
          script.runInContext(context, { timeout: timeoutMs });
          return { ok: true, hits: state.hits.slice() };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          const timedOut = message.includes("Script execution timed out");
          return {
            ok: false,
            timedOut,
            message: timedOut
              ? `Regular expression evaluation exceeded the ${timeoutMs}ms per-chunk time bound. Simplify the pattern or set literal: true.`
              : message,
          };
        }
      },
    };
  }

  return { maxPatternLength: MAX_PATTERN_LENGTH, validatePattern, createMatcher };
}

const defaultRegexKit = createRegexKit(vm);

export const MAX_SEARCH_PATTERN_LENGTH = defaultRegexKit.maxPatternLength;
export const validateSearchPattern = defaultRegexKit.validatePattern;
export const createLineMatcher = defaultRegexKit.createMatcher;
