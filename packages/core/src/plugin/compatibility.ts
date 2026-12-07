/**
 * Host compatibility ranges (`package.json#penguin.compatible` and `index.json#compatible`),
 * evaluated via the standard `semver` library (`includePrerelease: true`).
 *
 * Pure catalog display filter metadata (e.g. `{ penguin: [">v0.2.20,<v0.2.21", ">=v0.2.22-rc.1,<v0.2.24"] }`):
 * array entries are OR'd; within each string, standard npm `semver` range syntax is supported with
 * `,` accepted as comparator conjunction alongside whitespace. Never blocks force-installation.
 */
import semver from "semver";

/** Normalized compatibility constraints declared under `package.json#penguin.compatible`. */
export interface PenguinCompatibility {
  /** Compatible Penguin host version ranges (OR across entries). */
  penguin?: string[];
}

const RANGE_OPTIONS = { includePrerelease: true } as const;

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
 * Parses a raw `compatible` object (`{ penguin?: string | string[] }`) into a normalized
 * {@link PenguinCompatibility} block. Returns both lenient `warnings` (for `package.json` readers)
 * and the first strict `fault` phrase (for `index.json` validation).
 */
export function parsePenguinCompatibility(raw: unknown): {
  compatible?: PenguinCompatibility;
  warnings: string[];
  fault: string | null;
} {
  if (raw === undefined) {
    return { warnings: [], fault: null };
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      warnings: ["penguin.compatible must be an object; ignored"],
      fault: `"compatible" is not an object`,
    };
  }
  const rawPenguin = (raw as Record<string, unknown>).penguin;
  if (rawPenguin === undefined) {
    return { warnings: [], fault: null };
  }
  if (rawPenguin === null) {
    return {
      warnings: [
        "penguin.compatible.penguin must be a version range string or list of strings; ignored",
      ],
      fault: `"compatible.penguin" must be a version range string or a list of version range strings`,
    };
  }

  const items =
    typeof rawPenguin === "string"
      ? [rawPenguin]
      : Array.isArray(rawPenguin) && rawPenguin.every((v) => typeof v === "string")
        ? rawPenguin
        : null;
  if (items === null) {
    return {
      warnings: [
        "penguin.compatible.penguin must be a version range string or list of strings; ignored",
      ],
      fault: `"compatible.penguin" must be a version range string or a list of version range strings`,
    };
  }

  const ranges: string[] = [];
  const invalid: string[] = [];
  let fault: string | null = null;
  for (const [index, item] of items.entries()) {
    const trimmed = item.trim();
    if (isValidCompatibilityRange(trimmed)) {
      ranges.push(trimmed);
    } else {
      invalid.push(item);
      fault ??= `compatible.penguin[${index}] (${JSON.stringify(item)}) is not a valid version range`;
    }
  }

  const warnings =
    invalid.length > 0
      ? [
          `penguin.compatible.penguin has invalid range(s) (${invalid.map((s) => JSON.stringify(s)).join(", ")}); ignored`,
        ]
      : [];
  return {
    ...(ranges.length > 0 ? { compatible: { penguin: ranges } } : {}),
    warnings,
    fault,
  };
}

function rawRangesOf(compatible: PenguinCompatibility | undefined): string[] {
  const raw = compatible?.penguin as unknown;
  if (typeof raw === "string") return [raw];
  if (Array.isArray(raw)) return raw.filter((v): v is string => typeof v === "string");
  return [];
}

/**
 * Whether `penguinVersion` satisfies at least one range in `compatible.penguin`.
 * Returns `true` when `compatible.penguin` is omitted/empty, or `penguinVersion` is not parseable
 * by `semver.valid()`.
 */
export function isCompatibleWithPenguin(
  compatible: PenguinCompatibility | undefined,
  penguinVersion: string | undefined,
): boolean {
  const list = rawRangesOf(compatible);
  if (list.length === 0 || penguinVersion === undefined) return true;
  const host = semver.valid(penguinVersion.trim());
  if (host === null) return true;

  let anyValid = false;
  for (const range of list) {
    const expr = toSemverRange(range);
    if (expr === null) continue;
    anyValid = true;
    if (semver.satisfies(host, expr, RANGE_OPTIONS)) return true;
  }
  return !anyValid;
}

/** Human-readable display of declared `compatible.penguin` ranges, or null when unrestricted. */
export function formatCompatibility(compatible: PenguinCompatibility | undefined): string | null {
  const list = rawRangesOf(compatible)
    .map((s) => s.trim())
    .filter(Boolean);
  return list.length > 0 ? list.join(" || ") : null;
}
