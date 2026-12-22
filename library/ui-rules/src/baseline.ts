/**
 * What a repository has agreed to live with for now: findings per file and rule, and the
 * exceptions its comments claim. The file is committed, so a new exception shows in the diff a
 * reviewer reads, and every number in it can only go down.
 */
import type { ScanResult } from "./types.js";

export interface Baseline {
  /** Findings by file, then by rule. */
  readonly findings: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** Exceptions as `path rule`, with how many comments claim it. */
  readonly allowed: Readonly<Record<string, number>>;
}

export interface Comparison {
  /** `path rule`s with more problems than the baseline holds: these fail. */
  readonly over: ReadonlySet<string>;
  /** Exceptions the baseline does not know. */
  readonly unlisted: readonly string[];
  /** Entries that are higher than what was found: the baseline goes down to it. */
  readonly stale: readonly string[];
}

const key = (path: string, rule: string) => `${path} ${rule}`;

/** What the results come to, advice left out: it never fails, so there is nothing to hold it to. */
export function baselineOf(results: readonly ScanResult[]): Baseline {
  const findings: Record<string, Record<string, number>> = {};
  const allowed: Record<string, number> = {};
  for (const result of results) {
    for (const f of result.findings) {
      if (f.level === "advice") continue;
      const rules = (findings[f.path] ??= {});
      rules[f.rule] = (rules[f.rule] ?? 0) + 1;
    }
    for (const e of result.excused)
      allowed[key(e.path, e.rule)] = (allowed[key(e.path, e.rule)] ?? 0) + 1;
  }
  const sorted = <T>(record: Record<string, T>): Record<string, T> =>
    Object.fromEntries(Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1)));
  return {
    findings: sorted(
      Object.fromEntries(Object.entries(findings).map(([path, rules]) => [path, sorted(rules)])),
    ),
    allowed: sorted(allowed),
  };
}

function flat(baseline: Baseline): Map<string, number> {
  const all = new Map<string, number>();
  for (const [path, rules] of Object.entries(baseline.findings))
    for (const [rule, count] of Object.entries(rules)) all.set(key(path, rule), count);
  return all;
}

export function compare(baseline: Baseline, now: Baseline): Comparison {
  const held = flat(baseline);
  const found = flat(now);
  const over = new Set([...found].filter(([k, n]) => n > (held.get(k) ?? 0)).map(([k]) => k));
  const unlisted = Object.entries(now.allowed)
    .filter(([k, n]) => n > (baseline.allowed[k] ?? 0))
    .map(([k]) => k);
  const stale = [
    ...[...held].filter(([k, n]) => n > (found.get(k) ?? 0)).map(([k]) => k),
    ...Object.entries(baseline.allowed)
      .filter(([k, n]) => n > (now.allowed[k] ?? 0))
      .map(([k]) => k),
  ];
  return { over, unlisted, stale };
}

/** The baseline brought down to what is found now; nothing in it goes up. */
export function lowered(baseline: Baseline, now: Baseline): Baseline {
  const least = (held: Readonly<Record<string, number>>, found: Readonly<Record<string, number>>) =>
    Object.fromEntries(
      Object.entries(held)
        .map(([k, n]) => [k, Math.min(n, found[k] ?? 0)] as const)
        .filter(([, n]) => n > 0),
    );
  return {
    findings: Object.fromEntries(
      Object.entries(baseline.findings)
        .map(([path, rules]) => [path, least(rules, now.findings[path] ?? {})] as const)
        .filter(([, rules]) => Object.keys(rules).length > 0),
    ),
    allowed: least(baseline.allowed, now.allowed),
  };
}
