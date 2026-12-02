/**
 * Host compatibility ranges (`package.json#penguin.compatible` and `index.json#compatible`).
 *
 * Pure display/catalog filter metadata: declares which Penguin versions a plugin is known to be
 * compatible with, e.g.:
 *   ```json
 *   "penguin": {
 *     "compatible": {
 *       "penguin": ">v0.2.20,<v0.2.21"
 *     }
 *   }
 *   ```
 *   or:
 *   ```json
 *   "penguin": {
 *     "compatible": {
 *       "penguin": [">v0.2.20,<v0.2.21", ">=v0.2.22-rc.1,<v0.2.24"]
 *     }
 *   }
 *   ```
 *
 * Semantics:
 *   - Array items (and `||`-separated branches within one string) are OR'd: any matching branch
 *     makes the plugin compatible.
 *   - Comma-separated (or whitespace-separated) comparators within one branch are AND'd: every
 *     comparator in the branch must match.
 *   - Supported comparators: `>=`, `<=`, `>`, `<`, `=`, exact version, or `*`, with an optional
 *     leading `v`/`V` on the SemVer 2.0.0 version.
 *   - Comparisons use strict SemVer 2.0.0 total precedence (`compareSemver`), so prereleases sit
 *     naturally below their release (`0.2.20 < 0.2.21-rc.1 < 0.2.21`).
 *
 * This metadata only affects catalog filtering; it never blocks a user from removing the filter
 * and force-installing a plugin if core accepts it.
 */
import { compareSemver, isSemver } from "./semver.js";

/** Normalized compatibility constraints declared under `package.json#penguin.compatible`. */
export interface PenguinCompatibility {
  /** Compatible Penguin host version ranges (OR across entries, AND across commas). */
  penguin?: string[];
}

type ComparatorOp = ">=" | "<=" | ">" | "<" | "=" | "*";

interface Comparator {
  op: ComparatorOp;
  /** Bare SemVer 2.0.0 string without leading `v`, empty for `*`. */
  version: string;
}

const COMPARATOR_RE = /^(>=|<=|>|<|=)?\s*[vV]?(.+)$/;

function stripLeadingV(version: string): string {
  const trimmed = version.trim();
  return trimmed.startsWith("v") || trimmed.startsWith("V") ? trimmed.slice(1) : trimmed;
}

function parseComparator(token: string): Comparator | null {
  const trimmed = token.trim();
  if (trimmed === "") return null;
  if (trimmed === "*") return { op: "*", version: "" };
  const match = COMPARATOR_RE.exec(trimmed);
  if (match === null) return null;
  const op = (match[1] ?? "=") as ComparatorOp;
  const version = match[2]!.trim();
  if (!isSemver(version)) return null;
  return { op, version };
}

/**
 * Splits a single AND-clause into comparators: comma-separated (`">v0.2.20,<v0.2.21"`), or
 * whitespace-separated (`">=v0.2.22-rc.1 <v0.2.24"`), while keeping spaces between an operator
 * and its version (`">= v0.2.20"`) together.
 */
function parseAndClause(clause: string): Comparator[] | null {
  const trimmed = clause.trim();
  if (trimmed === "") return null;
  const parts = trimmed.includes(",")
    ? trimmed.split(",")
    : trimmed.replace(/([<>]=?|=)\s+/g, "$1").split(/\s+/);
  const out: Comparator[] = [];
  for (const part of parts) {
    const cmp = parseComparator(part);
    if (cmp === null) return null;
    out.push(cmp);
  }
  return out.length > 0 ? out : null;
}

/** Parses one range string (possibly containing `||` OR branches) into OR-of-AND comparators. */
function parseRangeString(range: string): Comparator[][] | null {
  const trimmed = range.trim();
  if (trimmed === "") return null;
  const branches = trimmed.split("||");
  const parsed: Comparator[][] = [];
  for (const branch of branches) {
    const andClause = parseAndClause(branch);
    if (andClause === null) return null;
    parsed.push(andClause);
  }
  return parsed.length > 0 ? parsed : null;
}

/** Whether a single compatibility range string is syntactically valid. */
export function isValidCompatibilityRange(range: string): boolean {
  return parseRangeString(range) !== null;
}

/**
 * Normalizes a raw range list (`string | string[]`), e.g. `package.json#penguin.compatible.penguin`.
 * Valid entries are trimmed and returned in `ranges`; invalid strings are collected in `invalid`;
 * a non-string / non-array value sets `typeError: true`.
 */
export function parsePenguinCompatibilityRanges(raw: unknown): {
  ranges: string[];
  invalid: string[];
  typeError: boolean;
} {
  if (raw === undefined || raw === null) {
    return { ranges: [], invalid: [], typeError: false };
  }
  let items: unknown[];
  if (typeof raw === "string") {
    if (raw.trim() === "") return { ranges: [], invalid: [], typeError: false };
    items = [raw];
  } else if (Array.isArray(raw)) {
    items = raw;
  } else {
    return { ranges: [], invalid: [], typeError: true };
  }

  const ranges: string[] = [];
  const invalid: string[] = [];
  for (const item of items) {
    if (typeof item !== "string") {
      return { ranges: [], invalid: [], typeError: true };
    }
    const trimmed = item.trim();
    if (isValidCompatibilityRange(trimmed)) {
      ranges.push(trimmed);
    } else {
      invalid.push(item);
    }
  }
  return { ranges, invalid, typeError: false };
}

/**
 * Parses a raw `compatible` object (`{ penguin?: string | string[] }`) into a normalized
 * {@link PenguinCompatibility} block, collecting any warnings for lenient manifest readers.
 */
export function parsePenguinCompatibility(raw: unknown): {
  compatible?: PenguinCompatibility;
  warnings: string[];
} {
  if (raw === undefined || raw === null) {
    return { warnings: [] };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { warnings: ["penguin.compatible must be an object; ignored"] };
  }
  const rec = raw as Record<string, unknown>;
  const warnings: string[] = [];
  const parsed = parsePenguinCompatibilityRanges(rec.penguin);
  if (parsed.typeError) {
    warnings.push(
      "penguin.compatible.penguin must be a version range string or list of strings; ignored",
    );
    return { warnings };
  }
  if (parsed.invalid.length > 0) {
    warnings.push(
      `penguin.compatible.penguin has invalid range(s) (${parsed.invalid.map((s) => JSON.stringify(s)).join(", ")}); ignored`,
    );
  }
  if (parsed.ranges.length > 0) {
    return { compatible: { penguin: parsed.ranges }, warnings };
  }
  return { warnings };
}

function matchesComparator(hostVersion: string, cmp: Comparator): boolean {
  if (cmp.op === "*") return true;
  const delta = compareSemver(hostVersion, cmp.version);
  switch (cmp.op) {
    case ">":
      return delta > 0;
    case ">=":
      return delta >= 0;
    case "<":
      return delta < 0;
    case "<=":
      return delta <= 0;
    case "=":
      return delta === 0;
  }
}

function rangesOf(
  compatible: PenguinCompatibility | readonly string[] | string | undefined,
): readonly string[] {
  if (compatible === undefined) return [];
  if (typeof compatible === "string") return [compatible];
  if (Array.isArray(compatible)) return compatible;
  return (compatible as PenguinCompatibility).penguin ?? [];
}

/**
 * Whether `penguinVersion` satisfies at least one range in `compatible.penguin` (or a direct
 * range string/list).
 *
 * Returns `true` when `compatible` / `compatible.penguin` is omitted or empty, or when
 * `penguinVersion` is not a valid SemVer 2.0.0 string.
 */
export function isCompatibleWithPenguin(
  compatible: PenguinCompatibility | readonly string[] | string | undefined,
  penguinVersion: string | undefined,
): boolean {
  const list = rangesOf(compatible);
  if (list.length === 0) return true;
  if (penguinVersion === undefined) return true;
  const host = stripLeadingV(penguinVersion);
  if (!isSemver(host)) return true;

  let anyParsed = false;
  for (const range of list) {
    const branches = parseRangeString(range);
    if (branches === null) continue;
    anyParsed = true;
    for (const branch of branches) {
      if (branch.every((cmp) => matchesComparator(host, cmp))) {
        return true;
      }
    }
  }
  return !anyParsed;
}

/** Human-readable display of declared `compatible.penguin` ranges, or null when unrestricted. */
export function formatCompatibility(
  compatible: PenguinCompatibility | readonly string[] | string | undefined,
): string | null {
  const list = rangesOf(compatible)
    .map((s) => s.trim())
    .filter((s) => s !== "");
  if (list.length === 0) return null;
  return list.join(" || ");
}
