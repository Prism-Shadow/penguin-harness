/**
 * Release manifest v1 parser & validator (matching M1 `scripts/pack-harness-release.mjs`).
 */
import { valid as validSemver } from "semver";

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

export const RUNTIME_PREFIX = "@prismshadow/penguin-runtime-node-";
export const HOST_PREFIX = "@prismshadow/penguin-host-";
export const LIBRARY_PREFIX = "@prismshadow/penguin-library-";
const HMR_PKG = "@prismshadow/penguin-hmr";
const ROLES: readonly ReleaseRole[] = ["runtime", "host", "web", "library", "plugin", "asset"];
const SINGLETON_ROLES: readonly ReleaseRole[] = ["runtime", "host", "web"];
const MAIN_ROLES: readonly ReleaseRole[] = ["host", "plugin", "library"];
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const TARGET_RE = /^[a-z][a-z0-9]*-[a-z][a-z0-9]*$/;

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Invalid release manifest: ${msg}`);
}

function isSemver(v: unknown): v is string {
  return typeof v === "string" && validSemver(v) !== null && !v.startsWith("v") && v === v.trim();
}

function isTarget(v: unknown): v is string {
  return typeof v === "string" && TARGET_RE.test(v) && !v.split("-").includes("universal");
}

function runtimeTarget(name: string): string | null {
  if (!name.startsWith(RUNTIME_PREFIX)) return null;
  const target = name.slice(RUNTIME_PREFIX.length);
  return isTarget(target) ? target : null;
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
  check(isTarget(obj.target), "target must be <os>-<arch>");
  check(
    typeof obj.main === "string" &&
      obj.main.length <= 214 &&
      !obj.main.includes("..") &&
      PKG_RE.test(obj.main),
    "main must be a valid bare package name",
  );
  check(obj.main !== HMR_PKG, `main cannot be resident HMR package ${HMR_PKG}`);
  check(
    Array.isArray(obj.packages) && obj.packages.length > 0,
    "packages must be a non-empty array",
  );

  const seen = new Set<string>();
  const singletons = new Map<ReleaseRole, string>();
  const packages: ReleasePackage[] = [];

  for (const [i, item] of (obj.packages as unknown[]).entries()) {
    check(
      item !== null && typeof item === "object" && !Array.isArray(item),
      `packages[${i}] must be an object`,
    );
    const p = item as Record<string, unknown>;
    check(
      typeof p.role === "string" && ROLES.includes(p.role as ReleaseRole),
      `packages[${i}]: unsupported role`,
    );
    check(
      typeof p.name === "string" &&
        p.name.length <= 214 &&
        !p.name.includes("..") &&
        PKG_RE.test(p.name),
      `packages[${i}]: invalid name`,
    );
    check(isSemver(p.version), `packages[${i}]: invalid semver`);
    check(isCanonicalSha512(p.integrity), `packages[${i}]: non-canonical sha512 integrity`);
    const role = p.role as ReleaseRole;
    if (role === "runtime" || p.name.startsWith(RUNTIME_PREFIX)) {
      check(
        role === "runtime" && runtimeTarget(p.name) !== null,
        `packages[${i}]: runtime role requires ${RUNTIME_PREFIX}<os>-<arch>`,
      );
    }
    if (role === "library" || p.name.startsWith(LIBRARY_PREFIX)) {
      check(
        role === "library" &&
          p.name.startsWith(LIBRARY_PREFIX) &&
          p.name.length > LIBRARY_PREFIX.length,
        `packages[${i}]: library role requires ${LIBRARY_PREFIX}<name>`,
      );
    }
    if (p.name.startsWith(HOST_PREFIX)) {
      check(
        role === "host" && p.name === `${HOST_PREFIX}${obj.target}`,
        `packages[${i}]: host ${p.name} does not match target ${obj.target}`,
      );
    }
    check(!seen.has(p.name), `duplicate package ${p.name}`);
    seen.add(p.name);
    if (SINGLETON_ROLES.includes(role)) {
      check(!singletons.has(role), `duplicate ${role} role`);
      singletons.set(role, p.name);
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
  const rtTarget = runtimeTarget(singletons.get("runtime")!);
  check(
    rtTarget === obj.target,
    `runtime ${singletons.get("runtime")} does not match target ${obj.target}`,
  );
  const mainPkg = packages.find((p) => p.name === obj.main);
  check(mainPkg !== undefined, `main package ${obj.main} not listed in packages`);
  check(
    MAIN_ROLES.includes(mainPkg.role),
    `main package ${obj.main} has disallowed role ${mainPkg.role}`,
  );

  return {
    schemaVersion: 1,
    version: obj.version,
    target: obj.target,
    main: obj.main,
    packages,
  };
}
