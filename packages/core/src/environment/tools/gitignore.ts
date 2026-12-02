/**
 * Hierarchical `.gitignore` and `.git/info/exclude` rule evaluation built on `GlobKit`.
 *
 * Evaluates rules from outer directories to inner directories in file line order (last matching
 * rule wins), supporting UTF-8 BOM stripping, `#` comments, `\!` / `\#` / trailing-space escapes,
 * `!` negation, trailing `/` directory-only rules, anchored vs unanchored patterns, POSIX bracket
 * classes, and `**` wildcards.
 */
import type { GlobKit } from "./glob.js";

export interface GitignoreRuleSet {
  /** Canonical or slash-normalized base directory relative to the ignore root (`""` at root). */
  readonly baseRelDir: string;
  readonly rules: readonly unknown[];
}

export interface GitignoreKit {
  parseIgnoreFile(content: string, baseRelDir: string): GitignoreRuleSet;
  isIgnored(
    stack: readonly GitignoreRuleSet[],
    relPathFromIgnoreRoot: string,
    isDirectory: boolean,
  ): boolean;
}

/**
 * Self-contained factory (captures zero outer module bindings so `fs-worker.ts` can embed it
 * verbatim inside the confined Node helper subprocess).
 */
export function createGitignoreKit(globKit: GlobKit): GitignoreKit {
  interface ParsedRule {
    negated: boolean;
    directoryOnly: boolean;
    /** Fast path for single-segment unanchored patterns like `*.log` or `node_modules`. */
    basenameOnly: string | null;
    effectiveSegments: string[];
  }

  function stripTrailingUnescapedSpaces(line: string): string {
    let end = line.length;
    while (end > 0 && line[end - 1] === " ") {
      let slashes = 0;
      let k = end - 2;
      while (k >= 0 && line[k] === "\\") {
        slashes += 1;
        k -= 1;
      }
      if (slashes % 2 === 1) break;
      end -= 1;
    }
    return line.slice(0, end);
  }

  function parseRuleLine(rawLine: string): ParsedRule | null {
    const noCr = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    const trimmed = stripTrailingUnescapedSpaces(noCr);
    if (trimmed.length === 0) return null;
    if (trimmed.startsWith("#")) return null;

    let body = trimmed;
    let negated = false;
    if (body.startsWith("!")) {
      negated = true;
      body = body.slice(1);
    } else if (body.startsWith("\\#") || body.startsWith("\\!")) {
      body = body.slice(1);
    }
    if (body.length === 0) return null;

    let directoryOnly = false;
    if (body.endsWith("/") && !body.endsWith("\\/")) {
      directoryOnly = true;
      body = body.replace(/\/+$/, "");
    }
    if (body.length === 0) return null;

    // In `.gitignore`, a slash at the start or middle anchors the pattern to `baseRelDir`
    // (trailing `/` was already stripped above).
    const anchored = body.includes("/");
    if (body.startsWith("/")) {
      body = body.replace(/^\/+/, "");
    }
    if (body.length === 0) return null;

    const rawSegs = body.split("/").filter((s) => s.length > 0);
    const segments: string[] = [];
    for (const seg of rawSegs) {
      if (globKit.validateSegment(seg) !== null) {
        // Malformed bracket expression: `git` treats invalid fnmatch rules as non-matching.
        return null;
      }
      if (seg === "**" && segments[segments.length - 1] === "**") continue;
      segments.push(seg);
    }
    if (segments.length === 0) return null;

    const basenameOnly =
      !anchored && segments.length === 1 && segments[0] !== "**" ? segments[0]! : null;

    let effectiveSegments =
      !anchored && segments[0] !== "**" ? ["**", ...segments] : segments.slice();
    // Trailing `/**` (`foo/**` or `**/foo/**`) matches strictly inside `foo/`, never `foo` itself.
    if (segments.length >= 2 && segments[segments.length - 1] === "**") {
      effectiveSegments = [...effectiveSegments.slice(0, -1), "*", "**"];
    }

    return {
      negated,
      directoryOnly,
      basenameOnly,
      effectiveSegments,
    };
  }

  function parseIgnoreFile(content: string, baseRelDir: string): GitignoreRuleSet {
    const normBase = globKit.normalizeRelPath(baseRelDir);
    const clean = content.startsWith("\uFEFF") ? content.slice(1) : content;
    const rules: ParsedRule[] = [];
    for (const line of clean.split("\n")) {
      const rule = parseRuleLine(line);
      if (rule !== null) rules.push(rule);
    }
    return { baseRelDir: normBase, rules };
  }

  function ruleMatches(
    rule: ParsedRule,
    relSegs: readonly string[],
    isDirectory: boolean,
  ): boolean {
    if (rule.directoryOnly && !isDirectory) return false;
    if (relSegs.length === 0) return false;

    if (rule.basenameOnly !== null) {
      return globKit.matchSegment(rule.basenameOnly, relSegs[relSegs.length - 1]!);
    }
    return globKit.matchSegments(rule.effectiveSegments, relSegs);
  }

  function isIgnored(
    stack: readonly GitignoreRuleSet[],
    relPathFromIgnoreRoot: string,
    isDirectory: boolean,
  ): boolean {
    const norm = globKit.normalizeRelPath(relPathFromIgnoreRoot);
    if (norm.length === 0) return false;

    let ignored = false;
    for (const set of stack) {
      let localRel: string;
      if (set.baseRelDir === "") {
        localRel = norm;
      } else if (norm.startsWith(`${set.baseRelDir}/`)) {
        localRel = norm.slice(set.baseRelDir.length + 1);
      } else {
        continue;
      }
      const relSegs = localRel.split("/");
      const rules = set.rules as readonly ParsedRule[];
      for (const rule of rules) {
        if (ruleMatches(rule, relSegs, isDirectory)) {
          ignored = !rule.negated;
        }
      }
    }
    return ignored;
  }

  return { parseIgnoreFile, isIgnored };
}
