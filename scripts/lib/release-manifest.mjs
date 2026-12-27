import validSemver from "semver/functions/valid.js";

const RUNTIME_PREFIX = "@prismshadow/penguin-runtime-node-";
export const HOST_PREFIX = "@prismshadow/penguin-host-";
const HMR_PKG = "@prismshadow/penguin-hmr";
const LIBRARY_PREFIX = "@prismshadow/penguin-library-";
const SINGLETON_ROLES = ["runtime", "host", "web"];
const MAIN_ROLES = ["host", "plugin", "library"];
const ROLES = ["runtime", "host", "web", "library", "plugin", "asset"];
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const TARGET_RE = /^[a-z][a-z0-9]*-[a-z][a-z0-9]*$/;

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
export const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
// valid() accepts a leading v and whitespace, and its return value drops +build.
export const isSemver = (v) =>
  typeof v === "string" && validSemver(v) !== null && !v.startsWith("v") && v === v.trim();
const isPkgName = (n) =>
  typeof n === "string" && n.length > 0 && n.length <= 214 && !n.includes("..") && PKG_RE.test(n);
export const isTarget = (v) =>
  typeof v === "string" && TARGET_RE.test(v) && !v.split("-").includes("universal");
const runtimeTarget = (n) => {
  if (!n.startsWith(RUNTIME_PREFIX)) return null;
  const t = n.slice(RUNTIME_PREFIX.length);
  return isTarget(t) ? t : null;
};

export function check(cond, msg) {
  if (!cond) throw new Error(msg);
}

export function isCanonicalSha512(value) {
  const b64 = typeof value === "string" ? INTEGRITY_RE.exec(value)?.[1] : null;
  if (!b64) return false;
  const digest = Buffer.from(b64, "base64");
  return digest.length === 64 && digest.toString("base64") === b64;
}

/** Only the release producer can fill missing pins or infer the runtime target.
 * Installation validates a fully pinned document and preserves the published order. */
export function parseReleaseManifest(release, resolvePin) {
  check(isObj(release), "RELEASE.json must be a JSON object");
  check(
    release.schemaVersion === 1 || (resolvePin && release.schemaVersion === undefined),
    "schemaVersion must be 1",
  );
  check(
    isTarget(release.target) || (resolvePin && release.target === undefined),
    `RELEASE.json target must be <os>-<arch>: ${JSON.stringify(release.target)}`,
  );
  check(isSemver(release.version), `RELEASE.json version must be exact semver: ${release.version}`);
  check(isPkgName(release.main), "RELEASE.json main must be a bare package name");
  check(release.main !== HMR_PKG, `RELEASE.json main cannot be resident HMR package ${HMR_PKG}`);
  check(Array.isArray(release.packages), "RELEASE.json packages must be an array");
  const seen = new Set();
  const singletons = new Map();
  const packages = [];
  for (const [i, sel] of release.packages.entries()) {
    check(isObj(sel), `RELEASE.json packages[${i}] must be a JSON object`);
    const { role, name, version, integrity } = sel;
    check(ROLES.includes(role), `packages[${i}]: unsupported role ${JSON.stringify(role)}`);
    check(isPkgName(name), `packages[${i}]: invalid package ${JSON.stringify(name)}`);
    check(isSemver(version), `packages[${i}]: invalid semver ${JSON.stringify(version)}`);
    check(
      integrity === undefined || isCanonicalSha512(integrity),
      `packages[${i}]: non-canonical sha512 for ${name}@${version}`,
    );
    if (role === "runtime" || name.startsWith(RUNTIME_PREFIX)) {
      check(
        role === "runtime" && runtimeTarget(name) !== null,
        `packages[${i}]: runtime role requires ${RUNTIME_PREFIX}<os>-<arch>`,
      );
    }
    if (role === "library" || name.startsWith(LIBRARY_PREFIX)) {
      check(
        role === "library" &&
          name.startsWith(LIBRARY_PREFIX) &&
          name.length > LIBRARY_PREFIX.length,
        `packages[${i}]: library role requires ${LIBRARY_PREFIX}<name>`,
      );
    }
    if (name.startsWith(HOST_PREFIX)) check(role === "host", `invalid host role for ${name}`);
    if (SINGLETON_ROLES.includes(role)) {
      check(!singletons.has(role), `duplicate ${role} role`);
      singletons.set(role, name);
    }
    check(!seen.has(name), `duplicate package ${name}`);
    seen.add(name);

    const pin = resolvePin ? resolvePin(name, version, integrity) : integrity;
    check(isCanonicalSha512(pin), `packages[${i}]: missing sha512 for ${name}`);
    packages.push({ role, name, version, integrity: pin });
  }
  for (const role of SINGLETON_ROLES) {
    check(singletons.has(role), `RELEASE.json missing required ${role} package`);
  }
  const runtimeName = singletons.get("runtime");
  const target = runtimeTarget(runtimeName);
  check(
    release.target === undefined || release.target === target,
    `RELEASE.json runtime ${runtimeName} does not match target ${release.target}`,
  );
  const hostName = singletons.get("host");
  if (hostName.startsWith(HOST_PREFIX)) {
    check(
      hostName === `${HOST_PREFIX}${target}`,
      `RELEASE.json host ${hostName} does not match target ${target}`,
    );
  }
  const mainPkg = packages.find((p) => p.name === release.main);
  check(mainPkg, `RELEASE.json main package ${release.main} is not listed in packages`);
  check(
    MAIN_ROLES.includes(mainPkg.role),
    `RELEASE.json main package ${release.main} has disallowed role ${mainPkg.role}`,
  );

  if (resolvePin) {
    packages.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || cmp(a.name, b.name));
  }
  return { schemaVersion: 1, version: release.version, target, main: release.main, packages };
}
