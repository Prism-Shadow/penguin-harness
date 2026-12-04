import semver from "semver";

export interface RuntimeTypeVersions {
  node: string;
  undici?: string;
}

export type NodeTypesWarningCode =
  | "missing_version"
  | "node_major_mismatch"
  | "node_minor_mismatch"
  | "undici_mismatch"
  | "undici_dep_mismatch";

export interface NodeTypesWarning {
  code: NodeTypesWarningCode;
  message: string;
}

export interface NodeTypesCompatResult {
  exact: boolean;
  warnings: NodeTypesWarning[];
}

export interface CheckNodeTypesCompatInput {
  typesNodeVersion?: string;
  undiciTypesVersion?: string;
  undiciDepRange?: string;
  runtime?: RuntimeTypeVersions;
}

function currentRuntimeVersions(): RuntimeTypeVersions {
  const versions = process.versions as NodeJS.ProcessVersions & { undici?: string };
  return {
    node: versions.node,
    ...(typeof versions.undici === "string" ? { undici: versions.undici } : {}),
  };
}

/**
 * Checks whether the loaded `@types/node` and `undici-types` declarations exact-match the
 * executing runtime's `process.versions.node` and `process.versions.undici`.
 *
 * Warning-only (never blocks compilation): upstream DefinitelyTyped skips some Node minor
 * versions (e.g. Node 24.22.x), so mismatches emit structured warnings without breaking checks.
 */
export function checkNodeTypesCompat(input: CheckNodeTypesCompatInput): NodeTypesCompatResult {
  const runtime = input.runtime ?? currentRuntimeVersions();
  const warnings: NodeTypesWarning[] = [];

  const rtNode = semver.parse(runtime.node);
  const tn = input.typesNodeVersion ? semver.parse(input.typesNodeVersion) : null;
  if (!rtNode || !tn) {
    warnings.push({
      code: "missing_version",
      message: `Cannot compare Node ${runtime.node} with @types/node@${input.typesNodeVersion ?? "unknown"}`,
    });
  } else if (tn.major !== rtNode.major) {
    warnings.push({
      code: "node_major_mismatch",
      message: `@types/node@${tn.version} major (${tn.major}) does not match runtime Node ${rtNode.version} (${rtNode.major})`,
    });
  } else if (tn.minor !== rtNode.minor) {
    warnings.push({
      code: "node_minor_mismatch",
      message: `@types/node@${tn.version} minor (${tn.major}.${tn.minor}) does not exact-match runtime Node ${rtNode.version} (${rtNode.major}.${rtNode.minor})`,
    });
  }

  const ut = input.undiciTypesVersion ? semver.parse(input.undiciTypesVersion) : null;
  if (runtime.undici !== undefined) {
    const rtUndici = semver.parse(runtime.undici);
    if (!rtUndici || !ut) {
      warnings.push({
        code: "missing_version",
        message: `Cannot compare runtime undici ${runtime.undici} with undici-types@${input.undiciTypesVersion ?? "unknown"}`,
      });
    } else if (ut.version !== rtUndici.version) {
      warnings.push({
        code: "undici_mismatch",
        message: `undici-types@${ut.version} does not exact-match runtime undici ${rtUndici.version}`,
      });
    }
  }

  if (ut && input.undiciDepRange && semver.validRange(input.undiciDepRange)) {
    if (!semver.satisfies(ut.version, input.undiciDepRange, { includePrerelease: true })) {
      warnings.push({
        code: "undici_dep_mismatch",
        message: `undici-types@${ut.version} does not satisfy @types/node dependency range "${input.undiciDepRange}"`,
      });
    }
  }

  return { exact: warnings.length === 0, warnings };
}

export interface TypesIndexRow {
  version: string;
  tarball: string;
  integrity: string;
  undiciDepRange?: string;
}

export interface SelectedNodeTypesPair {
  typesNode: TypesIndexRow;
  undiciTypes: TypesIndexRow;
  exact: boolean;
  warnings: NodeTypesWarning[];
}

/**
 * Selects the best `(@types/node, undici-types)` pair from plugins-registry index rows:
 *  1. Prefers exact `node.major.minor` + exact `undici.major.minor.patch` satisfying
 *     `@types/node`'s `undici-types` dependency range.
 *  2. If upstream DefinitelyTyped skipped that Node minor, selects the closest compatible
 *     same-major version (`<= node.minor` preferred) and returns explicit mismatch warnings.
 */
export function selectNodeTypesPair(opts: {
  runtime: RuntimeTypeVersions;
  typesNodeVersions: readonly TypesIndexRow[];
  undiciTypesVersions: readonly TypesIndexRow[];
}): SelectedNodeTypesPair | null {
  const rtNode = semver.parse(opts.runtime.node);
  if (!rtNode) return null;

  const validTn = opts.typesNodeVersions
    .filter((row) => semver.valid(row.version))
    .sort((a, b) => semver.rcompare(a.version, b.version));
  const validUt = opts.undiciTypesVersions
    .filter((row) => semver.valid(row.version))
    .sort((a, b) => semver.rcompare(a.version, b.version));
  if (validTn.length === 0 || validUt.length === 0) return null;

  const pickUndiciFor = (tn: TypesIndexRow): TypesIndexRow | null => {
    const depOk = (u: TypesIndexRow) =>
      !tn.undiciDepRange ||
      !semver.validRange(tn.undiciDepRange) ||
      semver.satisfies(u.version, tn.undiciDepRange, { includePrerelease: true });

    const compatible = validUt.filter(depOk);
    if (compatible.length === 0) return null;
    if (opts.runtime.undici) {
      const exact = compatible.find((u) => u.version === opts.runtime.undici);
      if (exact) return exact;
      const rtU = semver.parse(opts.runtime.undici);
      if (rtU) {
        const sameMajorLe = compatible.find((u) => {
          const p = semver.parse(u.version)!;
          return p.major === rtU.major && semver.lte(p, rtU);
        });
        if (sameMajorLe) return sameMajorLe;
        const sameMajor = compatible.find((u) => semver.major(u.version) === rtU.major);
        if (sameMajor) return sameMajor;
      }
    }
    return compatible[0]!;
  };

  // Priority order: exact major.minor -> same major with minor <= runtime -> same major -> any
  const orderedTn = [
    ...validTn.filter((r) => {
      const p = semver.parse(r.version)!;
      return p.major === rtNode.major && p.minor === rtNode.minor;
    }),
    ...validTn.filter((r) => {
      const p = semver.parse(r.version)!;
      return p.major === rtNode.major && p.minor < rtNode.minor;
    }),
    ...validTn.filter((r) => {
      const p = semver.parse(r.version)!;
      return p.major === rtNode.major && p.minor > rtNode.minor;
    }),
    ...validTn.filter((r) => semver.major(r.version) !== rtNode.major),
  ];

  for (const tn of orderedTn) {
    const ut = pickUndiciFor(tn);
    if (!ut) continue;
    const compat = checkNodeTypesCompat({
      typesNodeVersion: tn.version,
      undiciTypesVersion: ut.version,
      undiciDepRange: tn.undiciDepRange,
      runtime: opts.runtime,
    });
    return { typesNode: tn, undiciTypes: ut, ...compat };
  }
  return null;
}

export interface NpmPackumentVersion {
  version?: string;
  dependencies?: Record<string, string>;
  dist?: {
    tarball?: string;
    integrity?: string;
    unpackedSize?: number;
  };
}

export interface NpmPackument {
  name: string;
  versions: Record<string, NpmPackumentVersion>;
}

export interface PluginsRegistryNpmTypesEntry {
  name: string;
  version: string;
  tarball: string;
  integrity: string;
  keywords: string[];
  undiciDepRange?: string;
}

/**
 * Generates plugins-registry index entries directly from an upstream npm packument for
 * `@types/node` or `undici-types` — zero repacking, pointing directly to official npm tarballs
 * pinned by their npm SHA-512 integrity digest.
 */
export function buildNpmTypesIndexEntries(opts: {
  packument: NpmPackument;
  minMajor: number;
  latestPatchPerMinor?: boolean;
}): PluginsRegistryNpmTypesEntry[] {
  const rows: PluginsRegistryNpmTypesEntry[] = [];
  for (const [ver, meta] of Object.entries(opts.packument.versions)) {
    const parsed = semver.parse(ver);
    if (!parsed || parsed.prerelease.length > 0 || parsed.major < opts.minMajor) continue;
    const tarball = meta.dist?.tarball;
    const integrity = meta.dist?.integrity;
    if (!tarball || !integrity || !integrity.startsWith("sha512-")) continue;
    const undiciDepRange = meta.dependencies?.["undici-types"];
    rows.push({
      name: opts.packument.name,
      version: parsed.version,
      tarball,
      integrity,
      keywords: ["internal", "types"],
      ...(typeof undiciDepRange === "string" ? { undiciDepRange } : {}),
    });
  }

  rows.sort((a, b) => semver.compare(a.version, b.version));
  if (!opts.latestPatchPerMinor) return rows;

  const byMinor = new Map<string, PluginsRegistryNpmTypesEntry>();
  for (const row of rows) {
    const p = semver.parse(row.version)!;
    byMinor.set(`${p.major}.${p.minor}`, row);
  }
  return [...byMinor.values()];
}
