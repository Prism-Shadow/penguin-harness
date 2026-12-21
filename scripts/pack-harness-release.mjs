#!/usr/bin/env node
/**
 * Compose an immutable Linux x64 release `manifest.json` from `RELEASE.json` and `INDEX.json`.
 * Usage: node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const USAGE = "usage: node scripts/pack-harness-release.mjs RELEASE.json INDEX.json OUT_DIR";
const TARGET = "linux-x64";
const RUNTIME_PKG = "@prismshadow/penguin-runtime-node-linux-x64";
const HMR_PKG = "@prismshadow/penguin-hmr";
const LIBRARY_PREFIX = "@prismshadow/penguin-library-";
const SINGLETON_ROLES = ["runtime", "host", "web"];
const MAIN_ROLES = ["host", "plugin", "library"];
const ROLES = ["runtime", "host", "web", "library", "plugin", "asset"];
const SEMVER_RE =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isSemver = (v) => typeof v === "string" && SEMVER_RE.test(v);
const isPkgName = (n) =>
  typeof n === "string" && n.length > 0 && n.length <= 214 && !n.includes("..") && PKG_RE.test(n);

function check(cond, msg) {
  if (!cond) throw new Error(msg);
}

function isCanonicalSha512(value) {
  const b64 = typeof value === "string" ? INTEGRITY_RE.exec(value)?.[1] : null;
  if (!b64) return false;
  const digest = Buffer.from(b64, "base64");
  return digest.length === 64 && digest.toString("base64") === b64;
}

/** Resolve exact `RELEASE.json` selections against local `INDEX.json` into manifest.json v1. */
export function composeManifest(release, index) {
  check(isObj(release), "RELEASE.json must be a JSON object");
  check(
    release.schemaVersion === undefined || release.schemaVersion === 1,
    "schemaVersion must be 1",
  );
  check(release.target === undefined || release.target === TARGET, `target must be ${TARGET}`);
  check(isSemver(release.version), `RELEASE.json version must be exact semver: ${release.version}`);
  check(isPkgName(release.main), "RELEASE.json main must be a bare package name");
  check(release.main !== HMR_PKG, `RELEASE.json main cannot be resident HMR package ${HMR_PKG}`);
  check(Array.isArray(release.packages), "RELEASE.json packages must be an array");
  check(Array.isArray(index), "INDEX.json must be a JSON array");
  for (const [i, entry] of index.entries()) {
    check(
      isObj(entry) && typeof entry.name === "string" && typeof entry.version === "string",
      `INDEX.json[${i}] must be an object with string name and version`,
    );
  }

  const seen = new Set();
  const singletons = new Set();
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
    if (role === "runtime" || name === RUNTIME_PKG) {
      check(
        role === "runtime" && name === RUNTIME_PKG,
        `packages[${i}]: runtime role must select ${RUNTIME_PKG}`,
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
    if (SINGLETON_ROLES.includes(role)) {
      check(!singletons.has(role), `duplicate ${role} role`);
      singletons.add(role);
    }
    check(!seen.has(name), `duplicate package ${name}`);
    seen.add(name);

    const matches = index.filter((e) => e.name === name && e.version === version);
    const yanked = matches.filter((e) => Boolean(e.yanked));
    const yankedDigests = new Set(yanked.map((e) => e.integrity).filter(Boolean));
    const usable = yanked.some((e) => typeof e.integrity !== "string" || !e.integrity)
      ? []
      : matches.filter((e) => !e.yanked && !yankedDigests.has(e.integrity));
    check(usable.length > 0, `${name}@${version} ${matches.length ? "is yanked" : "not found"}`);

    const digests = new Set();
    for (const e of usable) {
      check(isCanonicalSha512(e.integrity), `${name}@${version}: non-canonical sha512 in index`);
      digests.add(e.integrity);
    }
    if (integrity !== undefined) {
      check(
        digests.has(integrity),
        `${name}@${version}: ${yankedDigests.has(integrity) ? "yanked" : "integrity mismatch"}`,
      );
    } else {
      check(digests.size === 1, `${name}@${version}: ambiguous (${digests.size} distinct digests)`);
    }
    packages.push({ role, name, version, integrity: integrity ?? [...digests][0] });
  }
  for (const role of SINGLETON_ROLES) {
    check(singletons.has(role), `RELEASE.json missing required ${role} package`);
  }
  const mainPkg = packages.find((p) => p.name === release.main);
  check(mainPkg, `RELEASE.json main package ${release.main} is not listed in packages`);
  check(
    MAIN_ROLES.includes(mainPkg.role),
    `RELEASE.json main package ${release.main} has disallowed role ${mainPkg.role}`,
  );

  packages.sort((a, b) => ROLES.indexOf(a.role) - ROLES.indexOf(b.role) || cmp(a.name, b.name));
  return `${JSON.stringify(
    { schemaVersion: 1, version: release.version, target: TARGET, main: release.main, packages },
    null,
    2,
  )}\n`;
}

function sameManifest(manifestPath, expected) {
  let st;
  try {
    st = fs.lstatSync(manifestPath);
  } catch (err) {
    if (err?.code === "ENOENT") return false;
    throw err;
  }
  check(st.isFile(), `refusing to overwrite non-file manifest: ${manifestPath}`);
  check(fs.readFileSync(manifestPath).equals(expected), `conflicting manifest: ${manifestPath}`);
  return true;
}

/** Compose and atomically publish immutable `OUT_DIR/manifest.json` for a Linux x64 release. */
export function packHarnessRelease({ releasePath, indexPath, outDir }) {
  const release = JSON.parse(fs.readFileSync(path.resolve(releasePath), "utf8"));
  const index = JSON.parse(fs.readFileSync(path.resolve(indexPath), "utf8"));
  const expected = Buffer.from(composeManifest(release, index), "utf8");
  const dir = path.resolve(outDir);
  const manifestPath = path.join(dir, "manifest.json");
  fs.mkdirSync(dir, { recursive: true });
  if (sameManifest(manifestPath, expected)) return manifestPath;

  const tmpDir = fs.mkdtempSync(path.join(dir, ".manifest-"));
  try {
    const tmpPath = path.join(tmpDir, "manifest.json");
    fs.writeFileSync(tmpPath, expected, { mode: 0o644 });
    try {
      fs.linkSync(tmpPath, manifestPath);
    } catch (err) {
      if (err?.code !== "EEXIST" || !sameManifest(manifestPath, expected)) throw err;
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  return manifestPath;
}

if (
  process.argv[1] &&
  fs.existsSync(process.argv[1]) &&
  fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url))
) {
  try {
    const args = process.argv.slice(2);
    check(args.length === 3, `expected 3 arguments\n${USAGE}`);
    console.log(packHarnessRelease({ releasePath: args[0], indexPath: args[1], outDir: args[2] }));
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
