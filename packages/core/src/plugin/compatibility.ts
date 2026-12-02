/**
 * Host compatibility ranges (`package.json#penguin.compatible` and `index.json#compatible`),
 * evaluated via the standard `semver` library (`includePrerelease: true`).
 *
 * Pure display/catalog filter metadata: declares which Penguin versions a plugin is compatible
 * with, e.g.:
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
 * Array items are OR'd; within each string, standard npm `semver` range syntax is supported
 * (with `,` accepted as comparator conjunction alongside whitespace). Only affects catalog
 * filtering; never blocks force-installation.
 */
import semver from "semver";

/** Normalized compatibility constraints declared under `package.json#penguin.compatible`. */
export interface PenguinCompatibility {
  /** Compatible Penguin host version ranges (OR across entries). */
  penguin?: string[];
}

const RANGE_OPTIONS = { includePrerelease: true } as const;

/**
 * Normalizes comma-separated comparators (e.g. `">v0.2.20,<v0.2.21"`) into standard space-separated
 * `semver` syntax while rejecting empty segments (e.g. `">v0.2.20,"`). Returns null if invalid.
 */
function toSemverRange(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  const parts = trimmed.split(",").map((s) => s.trim());
  if (parts.some((p) => p === "")) return null;
  const expr = parts.join(" ");
  return semver.validRange(expr, RANGE_OPTIONS) !== null ? expr : null;
}

/** Whether a single compatibility range string is syntactically valid. */
export function isValidCompatibilityRange(range: string): boolean {
  return toSemverRange(range) !== null;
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
  const host = semver.valid(penguinVersion.trim());
  if (host === null) return true;

  let anyValid = false;
  for (const range of list) {
    const expr = toSemverRange(range);
    if (expr === null) continue;
    anyValid = true;
    if (semver.satisfies(host, expr, RANGE_OPTIONS)) {
      return true;
    }
  }
  return !anyValid;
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
