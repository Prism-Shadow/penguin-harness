/**
 * Dependency-free pinned-release `manifest.json` parser.
 *
 * Shared by both `@prismshadow/penguin-library-bootstrap` staging and `penguin update --check`
 * without pulling installer extraction dependencies (`tar`, fs, streams) into CLI bundles.
 */
export type ManifestRole = "runtime" | "host" | "web" | "library" | "plugin" | "asset";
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
  readonly web?: string;
  readonly assets?: Readonly<Record<string, string>>;
  readonly plugins?: Readonly<Record<string, string>>;
}

const TARGET_SET: ReadonlySet<string> = new Set(SUPPORTED_TARGETS);
const RUNTIME_NODE_PREFIX = "@prismshadow/penguin-runtime-node-";
const HOST_PREFIX = "@prismshadow/penguin-host-";
const HMR_PKG = "@prismshadow/penguin-hmr";
const LIBRARY_PREFIX = "@prismshadow/penguin-library-";
const ROLES = new Set<string>(["runtime", "host", "web", "library", "plugin", "asset"]);
const MAIN_ROLES = new Set<ManifestRole>(["host", "plugin", "library"]);
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const TARGET_RE = /^[a-z][a-z0-9]*-[a-z][a-z0-9]*$/;

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isValidPkgName(name: string): boolean {
  return name.length > 0 && name.length <= 214 && !name.includes("..") && PKG_RE.test(name);
}

export function isCanonicalSha512(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const b64 = INTEGRITY_RE.exec(value)?.[1];
  if (!b64) return false;
  const digest = Buffer.from(b64, "base64");
  return digest.length === 64 && digest.toString("base64") === b64;
}

function integrityToBlobKey(integrity: string): string {
  const b64 = INTEGRITY_RE.exec(integrity)?.[1];
  if (!b64) throw new Error(`invalid sha512 integrity: ${integrity}`);
  const digest = Buffer.from(b64, "base64");
  if (digest.length !== 64 || digest.toString("base64") !== b64) {
    throw new Error(`non-canonical sha512 integrity: ${integrity}`);
  }
  return digest.toString("base64url");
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
  if (
    options !== undefined &&
    (typeof options !== "object" || options === null || Array.isArray(options))
  ) {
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
  if (!text || text.startsWith("\uFEFF") || text.includes("\0")) {
    throw new Error("manifest must be non-empty UTF-8 JSON without BOM or NUL");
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
  if (parsed.schemaVersion !== 1) {
    throw new Error(`invalid manifest schemaVersion: ${String(parsed.schemaVersion)}`);
  }
  if (typeof parsed.version !== "string" || !SEMVER_RE.test(parsed.version)) {
    throw new Error(`invalid manifest version: ${String(parsed.version)}`);
  }
  const rawTarget = parsed.target;
  if (!isValidTarget(rawTarget)) {
    throw new Error(
      expectedTarget !== undefined
        ? `invalid manifest target: expected ${expectedTarget}, got ${String(rawTarget)}`
        : `invalid manifest target: ${String(rawTarget)}`,
    );
  }
  if (expectedTarget !== undefined && rawTarget !== expectedTarget) {
    throw new Error(`invalid manifest target: expected ${expectedTarget}, got ${rawTarget}`);
  }
  const target = rawTarget;
  const expectedRuntimePkg = runtimePackageForTarget(target);
  if (typeof parsed.main !== "string" || !isValidPkgName(parsed.main)) {
    throw new Error("manifest main must be a valid bare package name");
  }
  if (parsed.main === HMR_PKG) {
    throw new Error(`manifest main must not select ${HMR_PKG}`);
  }
  if (!Array.isArray(parsed.packages) || parsed.packages.length < 3) {
    throw new Error("manifest packages must contain runtime, host, and web entries");
  }

  const byName = new Map<string, ManifestEntry>();
  const nonRuntime: ManifestEntry[] = [];
  const libraries = new Map<string, string>();
  let runtime: ManifestEntry | null = null;
  let host: ManifestEntry | null = null;
  let web: ManifestEntry | null = null;

  for (let i = 0; i < parsed.packages.length; i += 1) {
    const raw = parsed.packages[i];
    if (!isObj(raw)) throw new Error(`manifest packages[${i}]: expected object`);
    const { role, name, version, integrity } = raw;
    if (
      typeof role !== "string" ||
      typeof name !== "string" ||
      typeof version !== "string" ||
      typeof integrity !== "string"
    ) {
      throw new Error(
        `manifest packages[${i}]: role, name, version, and integrity must be strings`,
      );
    }
    if (!ROLES.has(role)) throw new Error(`manifest packages[${i}]: unsupported role ${role}`);
    if (i === 0 && (role !== "runtime" || name !== expectedRuntimePkg)) {
      throw new Error(`manifest packages[0]: first entry must be runtime ${expectedRuntimePkg}`);
    }
    if (i > 0 && role === "runtime") {
      throw new Error(`manifest packages[${i}]: duplicate runtime entry`);
    }
    if (!isValidPkgName(name)) {
      throw new Error(`manifest packages[${i}]: invalid package ${name}`);
    }
    if (i > 0 && name.startsWith(RUNTIME_NODE_PREFIX)) {
      throw new Error(
        `manifest packages[${i}]: runtime package ${name} is not allowed with role ${role}`,
      );
    }
    if (role === "host" && name.startsWith(HOST_PREFIX) && name !== `${HOST_PREFIX}${target}`) {
      throw new Error(
        `manifest packages[${i}]: host package ${name} does not match target ${target}`,
      );
    }
    const hasLibraryPrefix = name.startsWith(LIBRARY_PREFIX);
    if (role === "library" || hasLibraryPrefix) {
      if (role !== "library" || !hasLibraryPrefix || name.length <= LIBRARY_PREFIX.length) {
        throw new Error(
          `manifest packages[${i}]: library role requires ${LIBRARY_PREFIX}<name> (got ${role} ${name})`,
        );
      }
    }
    if (byName.has(name)) {
      throw new Error(`manifest packages[${i}]: duplicate package ${name}`);
    }
    if (!SEMVER_RE.test(version)) {
      throw new Error(`manifest packages[${i}]: invalid semver ${version}`);
    }
    const entry: ManifestEntry = {
      role: role as ManifestRole,
      name,
      version,
      integrity,
      blobKey: integrityToBlobKey(integrity),
    };
    byName.set(name, entry);
    if (entry.role === "runtime") {
      runtime = entry;
      continue;
    }
    if (entry.role === "host") {
      if (host) throw new Error(`manifest packages[${i}]: duplicate host entry`);
      host = entry;
    } else if (entry.role === "web") {
      if (web) throw new Error(`manifest packages[${i}]: duplicate web entry`);
      web = entry;
    } else if (entry.role === "library") {
      libraries.set(entry.name, entry.version);
    }
    nonRuntime.push(entry);
  }
  if (!runtime || !host || !web) {
    throw new Error("manifest must contain exactly one runtime, host, and web entry");
  }
  const mainEntry = byName.get(parsed.main);
  if (!mainEntry) {
    throw new Error(`manifest main ${parsed.main} is not listed in packages`);
  }
  if (!MAIN_ROLES.has(mainEntry.role)) {
    throw new Error(
      `manifest main ${parsed.main} must select a host, plugin, or library package (got ${mainEntry.role})`,
    );
  }
  return {
    version: parsed.version,
    target,
    main: parsed.main,
    runtime,
    host,
    web,
    nonRuntime,
    libraries,
  };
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

/** Complete non-library resident identity stamped by cold install (`stageRelease`). */
export function residentStampForManifest(manifest: Manifest): ResidentStamp {
  return {
    runtime: manifest.runtime.integrity,
    host: manifest.host.integrity,
    main: manifest.main,
    web: manifest.web.integrity,
    assets: manifestRolePins(manifest, "asset"),
    plugins: manifestRolePins(manifest, "plugin"),
  };
}

function isPinMap(value: unknown): value is Record<string, string> {
  return (
    isObj(value) &&
    Object.entries(value).every(([name, pin]) => isValidPkgName(name) && isCanonicalSha512(pin))
  );
}

/** Accept only the complete identity written by residentStampForManifest. */
export function parseResidentStamp(value: unknown): ResidentStamp | null {
  if (!isObj(value)) return null;
  const { runtime, host, main, web, assets, plugins } = value;
  if (typeof main !== "string" || !isValidPkgName(main)) return null;
  if (!isPinMap(assets) || !isPinMap(plugins)) return null;
  if (!isCanonicalSha512(runtime) || !isCanonicalSha512(host) || !isCanonicalSha512(web)) {
    return null;
  }
  Object.freeze(assets);
  Object.freeze(plugins);
  return Object.freeze({ runtime, host, main, web, assets, plugins });
}

function samePinMap(
  installed: Readonly<Record<string, string>>,
  expected: Readonly<Record<string, string>>,
): boolean {
  const keys = Object.keys(expected);
  if (Object.keys(installed).length !== keys.length) return false;
  return keys.every((key) => Object.hasOwn(installed, key) && installed[key] === expected[key]);
}

/**
 * Returns a refusal when `manifest` cannot be hot-activated over `installed`. Local generations
 * update `role: "library"` packages only; any change or missing evidence in `runtime`, `host`,
 * `main`, `web`, `asset`, or `plugin` requires a cold install.
 */
export function manifestHotGuardReason(
  manifest: Manifest,
  installed: ResidentStamp | null,
): string | null {
  if (!installed) return "resident identity unverified";
  const bad: string[] = [];
  if (installed.runtime !== manifest.runtime.integrity) bad.push("runtime");
  if (installed.host !== manifest.host.integrity) bad.push("host");
  if (installed.web !== undefined && installed.web !== manifest.web.integrity) bad.push("web");
  if (
    installed.assets !== undefined &&
    !samePinMap(installed.assets, manifestRolePins(manifest, "asset"))
  ) {
    bad.push("asset");
  }
  if (
    installed.plugins !== undefined &&
    !samePinMap(installed.plugins, manifestRolePins(manifest, "plugin"))
  ) {
    bad.push("plugin");
  }
  if (bad.length > 0) {
    const mainNote =
      installed.main && installed.main !== manifest.main
        ? `; main changed ${installed.main} -> ${manifest.main}`
        : "";
    return `cold install required: resident ${bad.join("/")} pin mismatch${mainNote}`;
  }
  if (installed.main !== undefined && installed.main !== manifest.main) {
    return `cold install required: main changed ${installed.main} -> ${manifest.main}`;
  }
  if (installed.main === undefined && manifest.main !== manifest.host.name) {
    return `cold install required: main ${manifest.main} differs from host and installed main is unpinned`;
  }
  const unverified: string[] = [];
  if (installed.web === undefined) unverified.push("web");
  if (installed.assets === undefined) unverified.push("asset");
  if (installed.plugins === undefined) unverified.push("plugin");
  if (unverified.length > 0) {
    return `cold install required: installed ${unverified.join("/")} pins unverified`;
  }
  return null;
}
