/** Pinned-release manifest parser, separate from the installer's archive extraction code. */
import validSemver from "semver/functions/valid.js";

const ROLES = ["runtime", "host", "web", "library", "plugin", "asset"] as const;
export type ManifestRole = (typeof ROLES)[number];
export const SUPPORTED_TARGETS = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
] as const;
export type ManifestTarget = (typeof SUPPORTED_TARGETS)[number];
export interface ParseManifestOptions {
  expectedTarget?: string;
}
export interface ManifestEntry {
  role: ManifestRole;
  name: string;
  version: string;
  integrity: string;
  blobKey: string;
}
export interface Manifest {
  version: string;
  target: string;
  main: string;
  runtime: ManifestEntry;
  host: ManifestEntry;
  web: ManifestEntry;
  nonRuntime: ManifestEntry[];
  libraries: Map<string, string>;
}

export interface ResidentStamp {
  readonly runtime: string;
  readonly host: string;
  readonly main?: string;
  /** Recorded when `main` selects a `role: "library"` package so downstream hot-update guards can detect a same-name pin change. */
  readonly mainIntegrity?: string;
  readonly web?: string;
  readonly assets?: Readonly<Record<string, string>>;
  readonly plugins?: Readonly<Record<string, string>>;
}

const TARGET_SET: ReadonlySet<string> = new Set(SUPPORTED_TARGETS);
const RUNTIME_NODE_PREFIX = "@prismshadow/penguin-runtime-node-";
const HOST_PREFIX = "@prismshadow/penguin-host-";
const HMR_PKG = "@prismshadow/penguin-hmr";
const LIBRARY_PREFIX = "@prismshadow/penguin-library-";
const MAIN_ROLES = new Set<ManifestRole>(["host", "plugin", "library"]);
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const TARGET_RE = /^[a-z][a-z0-9]*-[a-z][a-z0-9]*$/;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isExactSemver(version: string): boolean {
  // valid() accepts a leading v and whitespace, and its return value drops +build.
  return validSemver(version) !== null && !version.startsWith("v") && version === version.trim();
}

function isValidPkgName(name: unknown): name is string {
  return (
    typeof name === "string" && name.length <= 214 && !name.includes("..") && PKG_RE.test(name)
  );
}

function sha512Digest(value: unknown): Buffer | null {
  const b64 = typeof value === "string" && INTEGRITY_RE.exec(value)?.[1];
  if (!b64) return null;
  const digest = Buffer.from(b64, "base64");
  return digest.length === 64 && digest.toString("base64") === b64 ? digest : null;
}

export function isCanonicalSha512(value: unknown): value is string {
  return sha512Digest(value) !== null;
}

function isValidTarget(target: unknown): target is string {
  return (
    typeof target === "string" && TARGET_RE.test(target) && !target.split("-").includes("universal")
  );
}

export function isSupportedTarget(target: unknown): target is ManifestTarget {
  return typeof target === "string" && TARGET_SET.has(target);
}

export function runtimePackageForTarget(target: string): string {
  return `${RUNTIME_NODE_PREFIX}${target}`;
}

export function parseManifest(bytes: Uint8Array, options?: ParseManifestOptions): Manifest {
  if (options !== undefined && !isObj(options)) {
    throw new Error("parseManifest options must be an object");
  }
  const expectedTarget = options?.expectedTarget;
  if (expectedTarget !== undefined && !isValidTarget(expectedTarget)) {
    throw new Error(`unsupported expected manifest target: ${String(expectedTarget)}`);
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Error("manifest is not valid UTF-8");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("manifest is not valid JSON");
  }
  if (!isObj(parsed)) {
    throw new Error("manifest must be a JSON object");
  }
  const { schemaVersion, version, target, main, packages } = parsed;
  if (schemaVersion !== 1) {
    throw new Error(`invalid manifest schemaVersion: ${String(schemaVersion)}`);
  }
  if (typeof version !== "string" || !isExactSemver(version)) {
    throw new Error(`invalid manifest version: ${String(version)}`);
  }
  if (!isValidTarget(target) || (expectedTarget !== undefined && target !== expectedTarget)) {
    const expected = expectedTarget === undefined ? "" : `expected ${expectedTarget}, got `;
    throw new Error(`invalid manifest target: ${expected}${String(target)}`);
  }
  if (!isValidPkgName(main)) {
    throw new Error("manifest main must be a valid bare package name");
  }
  if (main === HMR_PKG) {
    throw new Error(`manifest main must not select ${HMR_PKG}`);
  }
  if (!Array.isArray(packages) || packages.length < 3) {
    throw new Error("manifest packages must contain runtime, host, and web entries");
  }

  const expectedRuntimePkg = runtimePackageForTarget(target);
  const byName = new Map<string, ManifestEntry>();
  const libraries = new Map<string, string>();
  const required: Partial<Record<"host" | "web", ManifestEntry>> = {};

  for (const [i, raw] of packages.entries()) {
    const where = `manifest packages[${i}]`;
    if (!isObj(raw)) throw new Error(`${where}: expected object`);
    const { name, version, integrity } = raw;
    if (
      typeof raw.role !== "string" ||
      typeof name !== "string" ||
      typeof version !== "string" ||
      typeof integrity !== "string"
    ) {
      throw new Error(`${where}: role, name, version, and integrity must be strings`);
    }
    const role = ROLES.find((candidate) => candidate === raw.role);
    if (!role) throw new Error(`${where}: unsupported role ${raw.role}`);
    if (i === 0 && (role !== "runtime" || name !== expectedRuntimePkg)) {
      throw new Error(`${where}: first entry must be runtime ${expectedRuntimePkg}`);
    }
    if (i > 0 && role === "runtime") throw new Error(`${where}: duplicate runtime entry`);
    if (!isValidPkgName(name)) throw new Error(`${where}: invalid package ${name}`);
    if (i > 0 && name.startsWith(RUNTIME_NODE_PREFIX)) {
      throw new Error(`${where}: runtime package ${name} is not allowed with role ${role}`);
    }
    if (role === "host" && name.startsWith(HOST_PREFIX) && name !== `${HOST_PREFIX}${target}`) {
      throw new Error(`${where}: host package ${name} does not match target ${target}`);
    }
    if ((role === "library") !== name.startsWith(LIBRARY_PREFIX) || name === LIBRARY_PREFIX) {
      throw new Error(
        `${where}: library role requires ${LIBRARY_PREFIX}<name> (got ${role} ${name})`,
      );
    }
    if (byName.has(name)) throw new Error(`${where}: duplicate package ${name}`);
    if (!isExactSemver(version)) throw new Error(`${where}: invalid semver ${version}`);
    const digest = sha512Digest(integrity);
    if (!digest) {
      const reason = INTEGRITY_RE.test(integrity) ? "non-canonical" : "invalid";
      throw new Error(`${reason} sha512 integrity: ${integrity}`);
    }
    const entry = { role, name, version, integrity, blobKey: digest.toString("base64url") };
    byName.set(name, entry);
    if (role === "host" || role === "web") {
      if (required[role]) throw new Error(`${where}: duplicate ${role} entry`);
      required[role] = entry;
    } else if (role === "library") {
      libraries.set(name, version);
    }
  }
  const [runtime, ...nonRuntime] = byName.values();
  const { host, web } = required;
  if (!runtime || !host || !web) {
    throw new Error("manifest must contain exactly one runtime, host, and web entry");
  }
  const mainEntry = byName.get(main);
  if (!mainEntry) throw new Error(`manifest main ${main} is not listed in packages`);
  if (!MAIN_ROLES.has(mainEntry.role)) {
    throw new Error(
      `manifest main ${main} must select a host, plugin, or library package (got ${mainEntry.role})`,
    );
  }
  return { version, target, main, runtime, host, web, nonRuntime, libraries };
}

/** Sorted name -> integrity map for `asset` or `plugin` entries in `manifest`. */
export function manifestRolePins(
  manifest: Manifest,
  role: "asset" | "plugin",
): Record<string, string> {
  const pins: Record<string, string> = {};
  const entries = manifest.nonRuntime
    .filter((entry) => entry.role === role)
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  for (const entry of entries) pins[entry.name] = entry.integrity;
  return pins;
}

/** Complete non-library resident identity stamped by cold install (`bootstrap`). */
export function residentStampForManifest(manifest: Manifest): ResidentStamp {
  const mainPkg = manifest.nonRuntime.find((entry) => entry.name === manifest.main);
  return {
    runtime: manifest.runtime.integrity,
    host: manifest.host.integrity,
    main: manifest.main,
    ...(mainPkg?.role === "library" ? { mainIntegrity: mainPkg.integrity } : {}),
    web: manifest.web.integrity,
    assets: manifestRolePins(manifest, "asset"),
    plugins: manifestRolePins(manifest, "plugin"),
  };
}
