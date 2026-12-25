/**
 * Release manifest v1 parser & validator (matching M1 `scripts/pack-harness-release.mjs`).
 */
export type ReleaseRole = "runtime" | "host" | "web" | "library" | "plugin" | "asset";

export interface ReleasePackage {
  readonly role: ReleaseRole;
  readonly name: string;
  readonly version: string;
  readonly integrity: string;
}

export interface ReleaseManifest {
  readonly schemaVersion: 1;
  readonly version: string;
  readonly target: string;
  readonly main: string;
  readonly packages: readonly ReleasePackage[];
}

const ROLES: readonly ReleaseRole[] = ["runtime", "host", "web", "library", "plugin", "asset"];
const SINGLETON_ROLES: readonly ReleaseRole[] = ["runtime", "host", "web"];
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const TARGET_RE = /^[a-z][a-z0-9]*-[a-z][a-z0-9]*$/;
const SEMVER_RE =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Invalid release manifest: ${msg}`);
}

function isSemver(v: unknown): v is string {
  return typeof v === "string" && SEMVER_RE.test(v);
}

function isCanonicalSha512(value: unknown): value is string {
  const b64 = typeof value === "string" ? INTEGRITY_RE.exec(value)?.[1] : null;
  if (!b64) return false;
  const digest = Buffer.from(b64, "base64");
  return digest.length === 64 && digest.toString("base64") === b64;
}

export function parseReleaseManifest(raw: unknown): ReleaseManifest {
  check(raw !== null && typeof raw === "object" && !Array.isArray(raw), "must be a JSON object");
  const obj = raw as Record<string, unknown>;
  check(obj.schemaVersion === 1, "schemaVersion must be 1");
  check(isSemver(obj.version), `version must be exact semver: ${String(obj.version)}`);
  check(typeof obj.target === "string" && TARGET_RE.test(obj.target), "target must be <os>-<arch>");
  check(typeof obj.main === "string" && PKG_RE.test(obj.main), "main must be a valid package name");
  check(Array.isArray(obj.packages) && obj.packages.length > 0, "packages must be a non-empty array");

  const seen = new Set<string>();
  const singletons = new Set<ReleaseRole>();
  const packages: ReleasePackage[] = [];

  for (const [i, item] of (obj.packages as unknown[]).entries()) {
    check(item !== null && typeof item === "object" && !Array.isArray(item), `packages[${i}] must be an object`);
    const p = item as Record<string, unknown>;
    check(typeof p.role === "string" && ROLES.includes(p.role as ReleaseRole), `packages[${i}]: unsupported role`);
    check(typeof p.name === "string" && PKG_RE.test(p.name) && !p.name.includes(".."), `packages[${i}]: invalid name`);
    check(isSemver(p.version), `packages[${i}]: invalid semver`);
    check(isCanonicalSha512(p.integrity), `packages[${i}]: non-canonical sha512 integrity`);
    check(!seen.has(p.name), `duplicate package ${p.name}`);
    seen.add(p.name);
    const role = p.role as ReleaseRole;
    if (SINGLETON_ROLES.includes(role)) {
      check(!singletons.has(role), `duplicate ${role} role`);
      singletons.add(role);
    }
    packages.push({
      role,
      name: p.name,
      version: p.version,
      integrity: p.integrity,
    });
  }

  for (const role of SINGLETON_ROLES) {
    check(singletons.has(role), `missing required ${role} package`);
  }
  check(seen.has(obj.main), `main package ${obj.main} not listed in packages`);

  return {
    schemaVersion: 1,
    version: obj.version,
    target: obj.target,
    main: obj.main,
    packages,
  };
}
