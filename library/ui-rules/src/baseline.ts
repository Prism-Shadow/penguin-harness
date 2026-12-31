/**
 * What a repository has agreed to live with for now: the problems it has not mended yet, and the
 * exceptions its comments claim. Each agreement is about one place, known by its file, its rule
 * and the line it stands on (for an exception the reason too), so a new fault never passes as one
 * that is gone. The file is committed: a new exception shows in the diff a reviewer reads.
 */
import type { ScanResult } from "./types.js";

export interface Baseline {
  /** Problems as `path rule`: the line of each. */
  readonly findings: Readonly<Record<string, readonly string[]>>;
  /** Exceptions as `path rule`, then by the reason a comment gives: the lines it covers. */
  readonly allowed: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>>;
}

export interface Place {
  readonly path: string;
  readonly rule: string;
  /** Empty for a problem. */
  readonly reason: string;
  readonly line: string;
}

export interface Comparison {
  /** Problems the baseline does not hold: these fail. */
  readonly over: readonly Place[];
  /** Excused places the baseline does not hold: nobody has agreed to them. */
  readonly unlisted: readonly Place[];
  /** What the baseline holds and nothing has any more: it is to go. */
  readonly stale: readonly Place[];
}

/** What the results come to, advice left out: it never fails, so there is nothing to hold it to. */
export function baselineOf(results: readonly ScanResult[]): Baseline {
  return {
    findings: problems(
      results.flatMap((r) =>
        r.findings
          .filter((f) => f.level !== "advice")
          .map((f) => ({ path: f.path, rule: f.rule, reason: "", line: f.lineText })),
      ),
    ),
    allowed: exceptions(
      results.flatMap((r) =>
        r.excused.flatMap((e) =>
          e.lines.map((line) => ({ path: e.path, rule: e.rule, reason: e.reason, line })),
        ),
      ),
    ),
  };
}

export function compare(baseline: Baseline, now: Baseline): Comparison {
  return {
    over: without(placesOf(now.findings), placesOf(baseline.findings)),
    unlisted: without(placesOf(now.allowed), placesOf(baseline.allowed)),
    stale: [
      ...without(placesOf(baseline.findings), placesOf(now.findings)),
      ...without(placesOf(baseline.allowed), placesOf(now.allowed)),
    ],
  };
}

/** The baseline without what is no longer found; nothing new comes in. */
export function lowered(baseline: Baseline, now: Baseline): Baseline {
  const left = (held: readonly Place[], found: readonly Place[]) =>
    without(held, without(held, found));
  return {
    findings: problems(left(placesOf(baseline.findings), placesOf(now.findings))),
    allowed: exceptions(left(placesOf(baseline.allowed), placesOf(now.allowed))),
  };
}

const problems = (places: readonly Place[]): Baseline["findings"] =>
  grouped(
    places,
    (p) => `${p.path} ${p.rule}`,
    (own) => own.map((p) => p.line).sort(),
  );

const exceptions = (places: readonly Place[]): Baseline["allowed"] =>
  grouped(
    places,
    (p) => `${p.path} ${p.rule}`,
    (own) =>
      grouped(
        own,
        (p) => p.reason,
        (same) => same.map((p) => p.line).sort(),
      ),
  );

/** By key, in the order of the keys, so that the file reads the same whatever was scanned first. */
function grouped<T>(
  places: readonly Place[],
  key: (place: Place) => string,
  of: (own: readonly Place[]) => T,
): Record<string, T> {
  const groups = new Map<string, Place[]>();
  for (const place of places) {
    const own = groups.get(key(place));
    if (own === undefined) groups.set(key(place), [place]);
    else own.push(place);
  }
  return Object.fromEntries(
    [...groups].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, own]) => [k, of(own)]),
  );
}

function placesOf(held: Baseline["findings"] | Baseline["allowed"]): Place[] {
  return Object.entries(held).flatMap(([key, own]) => {
    const gap = key.lastIndexOf(" ");
    const [path, rule] = [key.slice(0, gap), key.slice(gap + 1)];
    const byReason = Array.isArray(own)
      ? { "": own as string[] }
      : (own as Record<string, string[]>);
    return Object.entries(byReason).flatMap(([reason, lines]) =>
      lines.map((line) => ({ path, rule, reason, line })),
    );
  });
}

/** `from` less `taken`, one for one: a line that stands twice is two places. */
function without(from: readonly Place[], taken: readonly Place[]): Place[] {
  const left = new Map<string, number>();
  for (const place of taken) left.set(id(place), (left.get(id(place)) ?? 0) + 1);
  return from.filter((place) => {
    const n = left.get(id(place)) ?? 0;
    left.set(id(place), n - 1);
    return n <= 0;
  });
}

const id = (p: Place) => JSON.stringify([p.path, p.rule, p.reason, p.line]);
