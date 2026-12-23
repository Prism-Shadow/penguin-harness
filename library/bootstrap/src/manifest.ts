import { isDeepStrictEqual } from "node:util";
/** Pinned-release manifest parser, separate from archive extraction. */
import validSemver from "semver/functions/valid.js";

export const ROLES = ["runtime", "host", "web", "library", "plugin", "asset"] as const;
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
  /** Recorded when `main` selects a `role: "library"` package so downstream hot-update guards detect same-name pin changes. */
  readonly mainIntegrity?: string;
  readonly web?: string;
  readonly assets?: Readonly<Record<string, string>>;
  readonly plugins?: Readonly<Record<string, string>>;
}

const RUNTIME_NODE_PREFIX = "@prismshadow/penguin-runtime-node-";
const HOST_PREFIX = "@prismshadow/penguin-host-";
const HMR_PKG = "@prismshadow/penguin-hmr";
const LIBRARY_PREFIX = "@prismshadow/penguin-library-";
const MAIN_ROLES = new Set<ManifestRole>(["host", "plugin", "library"]);
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const TARGET_RE = /^[a-z][a-z0-9]*-[a-z][a-z0-9]*$/;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
// valid() accepts a leading v and whitespace, and its return value drops +build.
const isExactSemver = (v: unknown): v is string =>
  typeof v === "string" && validSemver(v) !== null && !v.startsWith("v") && v === v.trim();
const isValidPkgName = (n: unknown): n is string =>
  typeof n === "string" && n.length <= 214 && !n.includes("..") && PKG_RE.test(n);
const isValidTarget = (t: unknown): t is string =>
  typeof t === "string" && TARGET_RE.test(t) && !t.split("-").includes("universal");

export function sha512Digest(value: unknown): Buffer | null {
  const b64 = typeof value === "string" && INTEGRITY_RE.exec(value)?.[1];
  if (!b64) return null;
  const digest = Buffer.from(b64, "base64");
  return digest.length === 64 && digest.toString("base64") === b64 ? digest : null;
}

export function isSupportedTarget(target: unknown): target is ManifestTarget {
  return SUPPORTED_TARGETS.some((t) => t === target);
}

/** RELEASE.json names the selections. A published manifest pins the same selections. */
export function readRelease(value: unknown) {
  if (!isObj(value)) throw new Error("release must be a JSON object");
  const { schemaVersion, version, main, packages } = value;
  if (schemaVersion !== undefined && schemaVersion !== 1) {
    throw new Error("schemaVersion must be 1");
  }
  if (!isExactSemver(version)) {
    throw new Error("invalid manifest version: expected exact semver");
  }
  if (!isValidPkgName(main)) throw new Error("manifest main must be a bare package name");
  if (main === HMR_PKG) throw new Error("manifest main cannot be the resident HMR package");
  if (!Array.isArray(packages)) throw new Error("manifest packages must be an array");

  const roles = new Map<string, ManifestRole>();
  const single: Partial<Record<"runtime" | "host" | "web", string>> = {};
  const selections = packages.map((pkg, i) => {
    const where = `packages[${i}]`;
    if (!isObj(pkg)) throw new Error(`${where}: expected object`);
    const { name, version, integrity } = pkg;
    const role = ROLES.find((r) => r === pkg.role);
    if (!role) throw new Error(`${where}: unsupported role ${String(pkg.role)}`);
    if (!isValidPkgName(name)) throw new Error(`${where}: invalid package ${String(name)}`);
    if (!isExactSemver(version)) throw new Error(`${where}: invalid semver for ${name}`);
    if ((role === "runtime") !== name.startsWith(RUNTIME_NODE_PREFIX)) {
      throw new Error(`${where}: runtime role requires ${RUNTIME_NODE_PREFIX}<os>-<arch>`);
    }
    if ((role === "library") !== name.startsWith(LIBRARY_PREFIX) || name === LIBRARY_PREFIX) {
      throw new Error(`${where}: library role requires ${LIBRARY_PREFIX}<name>`);
    }
    if (role === "runtime" || role === "host" || role === "web") {
      if (single[role]) throw new Error(`duplicate ${role} role`);
      single[role] = name;
    }
    if (roles.has(name)) throw new Error(`duplicate package ${name}`);
    roles.set(name, role);
    return { role, name, version, integrity };
  });

  const { runtime, host, web } = single;
  if (!runtime || !host || !web) {
    throw new Error("manifest must contain exactly one runtime, host, and web entry");
  }
  const target = runtime.slice(RUNTIME_NODE_PREFIX.length);
  if (!isValidTarget(target))
    throw new Error("runtime role requires a concrete <os>-<arch> target");
  if (value.target !== undefined && value.target !== target) {
    throw new Error(`runtime ${runtime} does not match target ${String(value.target)}`);
  }
  if (host.startsWith(HOST_PREFIX) && host !== `${HOST_PREFIX}${target}`) {
    throw new Error(`host ${host} does not match target ${target}`);
  }
  const role = roles.get(main);
  if (!role) throw new Error(`manifest main ${main} is not listed in packages`);
  if (!MAIN_ROLES.has(role)) throw new Error(`manifest main ${main} has disallowed role ${role}`);
  return { version, target, main, packages: selections };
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
  if (!isObj(parsed)) throw new Error("manifest must be a JSON object");
  if (parsed.schemaVersion === undefined) throw new Error("missing manifest schemaVersion");
  if (parsed.target === undefined) throw new Error("missing manifest target");
  const { version, target, main, packages } = readRelease(parsed);
  if (expectedTarget !== undefined && target !== expectedTarget) {
    throw new Error(`invalid manifest target: expected ${expectedTarget}, got ${target}`);
  }
  const libraries = new Map<string, string>();
  const [runtime, ...nonRuntime] = packages.map(({ role, name, version, integrity }) => {
    const digest = sha512Digest(integrity);
    if (typeof integrity !== "string" || !digest) {
      throw new Error(`invalid sha512 integrity for ${name}`);
    }
    if (role === "library") libraries.set(name, version);
    return { role, name, version, integrity, blobKey: digest.toString("base64url") };
  });
  if (runtime?.role !== "runtime") throw new Error("first entry must be runtime");
  const host = nonRuntime.find((p) => p.role === "host")!;
  const web = nonRuntime.find((p) => p.role === "web")!;
  return { version, target, main, runtime, host, web, nonRuntime, libraries };
}

function rolePins(manifest: Manifest, role: "asset" | "plugin"): Record<string, string> {
  return Object.fromEntries(
    manifest.nonRuntime
      .filter((e) => e.role === role)
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
      .map((e) => [e.name, e.integrity]),
  );
}

/** Complete non-library resident identity stamped by cold install (`bootstrap`). */
export function residentStampForManifest(manifest: Manifest): ResidentStamp {
  const mainPkg = manifest.nonRuntime.find((e) => e.name === manifest.main);
  return {
    runtime: manifest.runtime.integrity,
    host: manifest.host.integrity,
    main: manifest.main,
    ...(mainPkg?.role === "library" ? { mainIntegrity: mainPkg.integrity } : {}),
    web: manifest.web.integrity,
    assets: rolePins(manifest, "asset"),
    plugins: rolePins(manifest, "plugin"),
  };
}

/** Only library pins (apart from the running main) can change without a cold install. */
export function manifestHotGuardReason(
  manifest: Manifest,
  resident: ResidentStamp | null,
): string | null {
  if (!resident) return "resident identity unverified";
  const target = residentStampForManifest(manifest);
  if (isDeepStrictEqual(target, resident)) return null;
  const changed = (Object.keys(target) as (keyof ResidentStamp)[]).filter(
    (key) => !isDeepStrictEqual(resident[key], target[key]),
  );
  return "cold install required: resident " + (changed.join("/") || "selection") + " pin mismatch";
}
