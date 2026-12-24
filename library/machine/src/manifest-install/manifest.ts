/** Pinned-release manifest parser shared by pack-harness-release, bootstrap, and server install. */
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
}

const RUNTIME_NODE_PREFIX = "@prismshadow/penguin-runtime-node-";
const HOST_PREFIX = "@prismshadow/penguin-host-";
const LIBRARY_PREFIX = "@prismshadow/penguin-library-";
const MAIN_ROLES = new Set<ManifestRole>(["host", "plugin", "library"]);
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const TARGET_RE = /^[a-z][a-z0-9]*-[a-z][a-z0-9]*$/;

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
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

/** Validates `RELEASE.json` selections (also used as the structural core of `manifest.json`). */
export function readRelease(value: unknown) {
  if (!isObj(value)) throw new Error("release must be a JSON object");
  const { schemaVersion, version, main, packages } = value;
  if (schemaVersion !== undefined && schemaVersion !== 1) throw new Error("schemaVersion must be 1");
  if (!isExactSemver(version)) throw new Error("invalid manifest version: expected exact semver");
  if (!isValidPkgName(main) || main === "@prismshadow/penguin-hmr") {
    throw new Error(`invalid manifest main: ${String(main)}`);
  }
  if (!Array.isArray(packages)) throw new Error("manifest packages must be an array");

  const roles = new Map<string, ManifestRole>();
  const single: Partial<Record<"runtime" | "host" | "web", string>> = {};
  const selections = packages.map((pkg, i) => {
    if (!isObj(pkg)) throw new Error(`packages[${i}]: expected object`);
    const role = ROLES.find((r) => r === pkg.role);
    const { name, version: ver, integrity } = pkg;
    if (!role) throw new Error(`packages[${i}]: unsupported role ${String(pkg.role)}`);
    if (!isValidPkgName(name) || !isExactSemver(ver)) {
      throw new Error(`packages[${i}]: invalid package ${String(name)}@${String(ver)}`);
    }
    if ((role === "runtime") !== name.startsWith(RUNTIME_NODE_PREFIX)) {
      throw new Error(`packages[${i}]: runtime role requires ${RUNTIME_NODE_PREFIX}<os>-<arch>`);
    }
    if ((role === "library") !== name.startsWith(LIBRARY_PREFIX) || name === LIBRARY_PREFIX) {
      throw new Error(`packages[${i}]: library role requires ${LIBRARY_PREFIX}<name>`);
    }
    if (role === "runtime" || role === "host" || role === "web") {
      if (single[role]) throw new Error(`duplicate ${role} role`);
      single[role] = name;
    }
    if (roles.has(name)) throw new Error(`duplicate package ${name}`);
    roles.set(name, role);
    return { role, name, version: ver, integrity };
  });

  const { runtime, host, web } = single;
  if (!runtime || !host || !web) throw new Error("manifest requires one runtime, host, and web");
  const target = runtime.slice(RUNTIME_NODE_PREFIX.length);
  if (!isValidTarget(target) || (value.target !== undefined && value.target !== target)) {
    throw new Error(`manifest target mismatch for ${runtime}`);
  }
  if (host.startsWith(HOST_PREFIX) && host !== `${HOST_PREFIX}${target}`) {
    throw new Error(`host ${host} does not match target ${target}`);
  }
  const mainRole = roles.get(main);
  if (!mainRole || !MAIN_ROLES.has(mainRole)) {
    throw new Error(`manifest main ${main} has missing or disallowed role`);
  }
  return { version, target, main, packages: selections };
}

export function parseManifest(bytes: Uint8Array, options?: { expectedTarget?: string }): Manifest {
  const parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes)) as unknown;
  if (!isObj(parsed) || parsed.schemaVersion === undefined || parsed.target === undefined) {
    throw new Error("manifest must be a JSON object with schemaVersion and target");
  }
  const { version, target, main, packages } = readRelease(parsed);
  if (options?.expectedTarget !== undefined && target !== options.expectedTarget) {
    throw new Error(`invalid manifest target: expected ${options.expectedTarget}, got ${target}`);
  }
  const [runtime, ...nonRuntime] = packages.map(({ role, name, version: ver, integrity }) => {
    const digest = sha512Digest(integrity);
    if (typeof integrity !== "string" || !digest) throw new Error(`invalid sha512 integrity for ${name}`);
    return { role, name, version: ver, integrity, blobKey: digest.toString("base64url") };
  });
  if (runtime?.role !== "runtime") throw new Error("first entry must be runtime");
  return {
    version,
    target,
    main,
    runtime,
    host: nonRuntime.find((p) => p.role === "host")!,
    web: nonRuntime.find((p) => p.role === "web")!,
    nonRuntime,
  };
}

/** Resident identity stamp written to `lib/.install-identity.json` for downstream M4 updates. */
export function residentStampForManifest(manifest: Manifest) {
  const pinRole = (role: "asset" | "plugin") =>
    Object.fromEntries(
      manifest.nonRuntime
        .filter((e) => e.role === role)
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((e) => [e.name, e.integrity]),
    );
  const mainPkg = manifest.nonRuntime.find((e) => e.name === manifest.main);
  return {
    runtime: manifest.runtime.integrity,
    host: manifest.host.integrity,
    main: manifest.main,
    ...(mainPkg?.role === "library" ? { mainIntegrity: mainPkg.integrity } : {}),
    web: manifest.web.integrity,
    assets: pinRole("asset"),
    plugins: pinRole("plugin"),
  };
}
