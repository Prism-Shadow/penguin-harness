#!/usr/bin/env node
/**
 * Assemble and lock a Linux x64 PenguinHarness release into content-addressed
 * `blob/v1/sha512:<KEY>` tarballs and publish its deterministic immutable `manifest.tsv`.
 *
 * Usage:
 *   node scripts/pack-harness-release.mjs PROGRAM_DIR VERSION OUT_DIR
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { createGzip } from "node:zlib";
import {
  APP_PLUGINS_DIR,
  APP_PLUGINS_MANIFEST,
  declaredAppPluginNames,
} from "./lib/app-plugins.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const USAGE = "usage: node scripts/pack-harness-release.mjs PROGRAM_DIR VERSION OUT_DIR";
const TARGET = "linux-x64";
const RUNTIME_PKG = "@prismshadow/penguin-runtime-node-linux-x64";
const HOST_PKG = "@prismshadow/penguin-host-linux-x64";
const WEB_PKG = "@prismshadow/penguin-web";
const LIBRARY_PREFIX = "@prismshadow/penguin-library-";

const SEMVER_RE =
  /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const INTEGRITY_RE = /^sha512-([A-Za-z0-9+/]{86}==)$/;
const PKG_NAME_RE = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const VALID_ROLES = new Set(["runtime", "host", "web", "library", "plugin", "asset"]);
const ROLE_ORDER = new Map([
  ["library", 0],
  ["plugin", 1],
  ["asset", 2],
]);
const ROOT_META_FILES = new Set(["package-manifest.json", "LICENSE", "THIRD-PARTY-NOTICES.md"]);
const LINK_UNSUPPORTED = new Set(["EPERM", "EXDEV", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"]);
const APP_PLUGIN_DIRS = [
  { rel: `lib/node_modules/@prismshadow/penguin-server/dist/${APP_PLUGINS_DIR}`, required: true },
  { rel: `lib/plugins/${APP_PLUGINS_DIR}`, required: true },
  { rel: `lib/dist/${APP_PLUGINS_DIR}`, required: false },
];
const TAR_BASE_ARGS = [
  "--create",
  "--file=-",
  "--format=posix",
  "--hard-dereference",
  "--no-recursion",
  "--verbatim-files-from",
  "--null",
  "--files-from=-",
  "--mtime=@0",
  "--numeric-owner",
  "--owner=0",
  "--group=0",
  "--no-acls",
  "--no-selinux",
  "--no-xattrs",
  "--pax-option=exthdr.name=%d/PaxHeaders/%f,globexthdr.name=/GlobalHead.%n,delete=atime,delete=ctime,delete=mtime",
  "--transform=flags=rSH;s,^,penguin/,",
];

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isSemver = (v) => typeof v === "string" && SEMVER_RE.test(v);
const isPkgName = (n) =>
  typeof n === "string" &&
  n.length > 0 &&
  n.length <= 214 &&
  !n.includes("..") &&
  PKG_NAME_RE.test(n);
const isLibraryPkgName = (n) =>
  isPkgName(n) && n.startsWith(LIBRARY_PREFIX) && n.length > LIBRARY_PREFIX.length;
const relToAbs = (root, rel) => path.join(root, ...rel.split("/"));
const readDirSorted = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => cmp(a.name, b.name));

function check(cond, msg) {
  if (!cond) throw new Error(msg);
}

function lstatOrNull(p, allowNotDir = false) {
  try {
    return fs.lstatSync(p);
  } catch (err) {
    if (err?.code === "ENOENT" || (allowNotDir && err?.code === "ENOTDIR")) return null;
    throw err;
  }
}

function readJson(absPath, label, requireObject = true) {
  check(lstatOrNull(absPath)?.isFile(), `${label} must be a regular file`);
  let parsed;
  try {
    parsed = JSON.parse(fs.readFileSync(absPath, "utf8"));
  } catch (err) {
    throw new Error(`${label} has invalid JSON: ${err.message}`);
  }
  check(!requireObject || isObj(parsed), `${label} must be a JSON object`);
  return parsed;
}

function blobKey(integrity) {
  const m = typeof integrity === "string" ? INTEGRITY_RE.exec(integrity) : null;
  if (!m) return null;
  const raw = Buffer.from(m[1], "base64");
  return raw.length === 64 && raw.toString("base64") === m[1] ? raw.toString("base64url") : null;
}

function assetName(prefix, rawSlug) {
  let slug =
    rawSlug
      .replace(/^@/, "")
      .replace(/\//g, "-")
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, "-")
      .replace(/\.{2,}/g, ".")
      .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "") || "item";
  const max = 214 - prefix.length;
  if (slug.length > max) {
    const tag = createHash("sha256").update(rawSlug).digest("hex").slice(0, 8);
    slug = `${slug.slice(0, max - 9)}-${tag}`;
  }
  return `${prefix}${slug}`;
}

function isInside(rootReal, candidateAbs) {
  const rel = path.relative(rootReal, candidateAbs);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

async function hashFile(filePath) {
  const hash = createHash("sha512");
  const head = Buffer.alloc(2);
  let size = 0;
  for await (const chunk of fs.createReadStream(filePath)) {
    if (size < 2) chunk.copy(head, size, 0, Math.min(chunk.length, 2 - size));
    size += chunk.length;
    hash.update(chunk);
  }
  const d = hash.digest();
  return {
    integrity: `sha512-${d.toString("base64")}`,
    key: d.toString("base64url"),
    size,
    isGzip: size >= 2 && head[0] === 0x1f && head[1] === 0x8b,
  };
}

/** Verify OUT_DIR/runtime.json pin and exact SHA-512 bytes of its packed runtime blob. */
async function verifyRuntimePin(outDir) {
  const jsonPath = path.join(outDir, "runtime.json");
  const meta = readJson(jsonPath, `runtime metadata ${jsonPath}`);
  check(meta.name === RUNTIME_PKG, `runtime.json name must be ${RUNTIME_PKG}`);
  check(isSemver(meta.version), `runtime.json version must be exact semver: ${meta.version}`);
  const key = blobKey(meta.integrity);
  check(key, `runtime.json has invalid sha512 integrity: ${meta.integrity}`);

  const blobPath = path.join(outDir, "blob", "v1", `sha512:${key}`);
  const st = lstatOrNull(blobPath);
  check(st?.isFile() && st.size >= 2, `missing runtime blob: ${blobPath}`);
  const actual = await hashFile(blobPath);
  check(actual.isGzip, `runtime blob is not gzip: ${blobPath}`);
  check(
    actual.integrity === meta.integrity,
    `runtime blob SHA-512 mismatch: expected ${meta.integrity}, got ${actual.integrity}`,
  );
  return {
    role: "runtime",
    name: meta.name,
    version: meta.version,
    integrity: meta.integrity,
    key,
    size: actual.size,
    entries: 1,
    blobStatus: "verified",
  };
}

function checkSegment(name, ctx) {
  check(
    name && name !== "." && name !== ".." && !/[/\\\0:]/.test(name),
    `unsafe filename ${JSON.stringify(name)} under ${ctx}`,
  );
}

function isAllowedRel(rel, topDirs, topFiles) {
  if (!rel || rel === "." || rel === ".." || rel.startsWith("../")) return false;
  const parts = rel.split("/");
  if (parts.includes(".git") || parts.includes("..") || parts.includes("")) return false;
  const top = parts[0];
  return (
    top !== "node" &&
    top !== "data" &&
    (topDirs.has(top) || (parts.length === 1 && topFiles.has(top)))
  );
}

function checkSymlink(programReal, relPosix, absPath, topDirs, topFiles, confined = null) {
  let curAbs = absPath;
  let curRel = relPosix;
  for (let hop = 0; hop < 32; hop += 1) {
    const target = fs.readlinkSync(curAbs);
    check(
      target && !/[\0\\:]/.test(target) && !target.startsWith("/") && !/^[A-Za-z]:/.test(target),
      `unsafe symlink penguin/${relPosix} -> ${JSON.stringify(target)}`,
    );
    const nextRel = path.posix
      .normalize(path.posix.join(path.posix.dirname(curRel), target))
      .replace(/\/+$/, "");
    check(
      isAllowedRel(nextRel, topDirs, topFiles),
      `symlink penguin/${relPosix} escapes allowed tree (${nextRel})`,
    );
    if (confined && nextRel !== confined && !nextRel.startsWith(`${confined}/`)) {
      const err = new Error(`cross-component symlink penguin/${relPosix} -> ${nextRel}`);
      err.code = "CROSS_COMPONENT_SYMLINK";
      throw err;
    }
    const nextAbs = relToAbs(programReal, nextRel);
    let parentReal;
    try {
      parentReal = fs.realpathSync(path.dirname(nextAbs));
    } catch {
      throw new Error(`dangling symlink penguin/${relPosix} -> ${JSON.stringify(target)}`);
    }
    check(
      parentReal === programReal || isInside(programReal, parentReal),
      `symlink penguin/${relPosix} traverses outside PROGRAM_DIR`,
    );
    const st = lstatOrNull(nextAbs);
    check(st, `dangling symlink penguin/${relPosix} -> ${JSON.stringify(target)}`);
    if (!st.isSymbolicLink()) {
      check(
        st.isFile() || st.isDirectory(),
        `symlink penguin/${relPosix} targets special file ${nextRel}`,
      );
      check(
        isInside(programReal, fs.realpathSync(nextAbs)),
        `symlink penguin/${relPosix} resolves outside PROGRAM_DIR`,
      );
      return;
    }
    curAbs = nextAbs;
    curRel = nextRel;
  }
  throw new Error(`symlink loop at penguin/${relPosix}`);
}

function walkTree(programReal, relRoot, ctx, excluded, outPaths, confined = null) {
  const absRoot = relToAbs(programReal, relRoot);
  let sawChild = false;
  let emitted = false;
  for (const d of readDirSorted(absRoot)) {
    checkSegment(d.name, relRoot);
    const childRel = `${relRoot}/${d.name}`;
    const childAbs = path.join(absRoot, d.name);
    sawChild = true;
    if (d.name === ".git") {
      ctx.ignored.push(`penguin/${childRel} (.git excluded)`);
      continue;
    }
    if (excluded.has(childRel)) continue;
    const st = fs.lstatSync(childAbs);
    if (st.isDirectory()) {
      if (walkTree(programReal, childRel, ctx, excluded, outPaths, confined)) emitted = true;
    } else if (st.isFile() || st.isSymbolicLink()) {
      if (st.isSymbolicLink()) {
        checkSymlink(programReal, childRel, childAbs, ctx.topDirs, ctx.topFiles, confined);
      }
      outPaths.push(childRel);
      emitted = true;
    } else {
      throw new Error(`unsupported special file: penguin/${childRel}`);
    }
  }
  if (!sawChild) {
    outPaths.push(relRoot);
    return true;
  }
  return emitted;
}

function listInstalledPkgs(absBase, relBase) {
  const out = [];
  if (!lstatOrNull(absBase)?.isDirectory()) return out;
  for (const d of readDirSorted(absBase)) {
    if (d.name === "node_modules" || d.name.startsWith(".")) continue;
    const childAbs = path.join(absBase, d.name);
    if (!fs.lstatSync(childAbs).isDirectory()) continue;
    const items = d.name.startsWith("@")
      ? readDirSorted(childAbs)
          .filter((s) => !s.name.startsWith("."))
          .map((s) => [`${d.name}/${s.name}`, path.join(childAbs, s.name)])
      : [[d.name, childAbs]];
    for (const [name, pAbs] of items) {
      if (
        fs.lstatSync(pAbs).isDirectory() &&
        lstatOrNull(path.join(pAbs, "package.json"))?.isFile()
      ) {
        out.push({ name, relDir: `${relBase}/${name}` });
      }
    }
  }
  return out;
}

function listRegularTgz(absDir, relDir) {
  const out = [];
  if (!lstatOrNull(absDir)?.isDirectory()) return out;
  for (const d of readDirSorted(absDir)) {
    if (!d.name.endsWith(".tgz") || d.name.startsWith("._")) continue;
    checkSegment(d.name, relDir);
    if (fs.lstatSync(path.join(absDir, d.name)).isFile()) out.push(d.name);
  }
  return out;
}

function stagedLibraryEntry(pkg, ctxPath) {
  const rootExp = isObj(pkg.exports) ? (pkg.exports["."] ?? pkg.exports) : pkg.exports;
  const raw =
    typeof rootExp === "string"
      ? rootExp
      : isObj(rootExp)
        ? (rootExp.import ?? rootExp.default ?? null)
        : typeof pkg.main === "string"
          ? pkg.main
          : null;
  check(typeof raw === "string", `staged library ${ctxPath} missing module entry`);
  const rel = raw.replace(/^\.\//, "").replace(/\\/g, "/");
  const bad = (s) => !s || s === "." || s === ".." || s === "node_modules" || s === ".git";
  check(
    rel && !rel.startsWith("/") && !rel.split("/").some(bad),
    `staged library ${ctxPath} has invalid entry path ${JSON.stringify(raw)}`,
  );
  return rel;
}

function hashStagedTree(programReal, relDir, relPaths) {
  const hash = createHash("sha256");
  const prefix = `${relDir}/`;
  for (const rel of relPaths) {
    const inner = rel.startsWith(prefix) ? rel.slice(prefix.length) : rel;
    const abs = relToAbs(programReal, rel);
    const st = fs.lstatSync(abs);
    if (st.isFile()) {
      hash.update(`F\0${inner}\0${(st.mode & 0o111) !== 0 ? 1 : 0}\0${st.size}\0`);
      hash.update(fs.readFileSync(abs));
      hash.update("\0");
    } else if (st.isSymbolicLink()) {
      hash.update(`L\0${inner}\0${fs.readlinkSync(abs)}\0`);
    } else {
      hash.update(`D\0${inner}\0`);
    }
  }
  return hash.digest("hex");
}

/** Verify every path segment of a staged `app-plugins` mirror is a real directory. */
function resolveAppPluginsDir(programReal, rel, required) {
  if (!required && !lstatOrNull(relToAbs(programReal, rel), true)) return null;
  let cur = programReal;
  const walked = [];
  for (const seg of rel.split("/")) {
    cur = path.join(cur, seg);
    walked.push(seg);
    const st = lstatOrNull(cur);
    check(st, `missing required staged library directory penguin/${rel}`);
    check(st.isDirectory(), `staged library path penguin/${walked.join("/")} must be a directory`);
  }
  return cur;
}

function validateStagedLibrary(programReal, relDir, dep, declaredVersion, ctx) {
  const dirAbs = relToAbs(programReal, relDir);
  check(lstatOrNull(dirAbs)?.isDirectory(), `missing staged library ${dep} at penguin/${relDir}`);
  check(!lstatOrNull(path.join(dirAbs, "node_modules")), `penguin/${relDir} contains node_modules`);

  const pkgLabel = `penguin/${relDir}/package.json`;
  const pkg = readJson(path.join(dirAbs, "package.json"), pkgLabel);
  check(pkg.name === dep, `${pkgLabel} name mismatch: expected ${dep}`);
  check(
    isSemver(pkg.version) && pkg.version === declaredVersion,
    `${pkgLabel} version mismatch for ${dep}: expected ${declaredVersion}`,
  );
  check(pkg.type === "module", `${pkgLabel} must declare "type": "module"`);

  const entryRel = stagedLibraryEntry(pkg, pkgLabel);
  check(lstatOrNull(relToAbs(dirAbs, entryRel))?.isFile(), `penguin/${relDir} missing ${entryRel}`);
  readJson(path.join(dirAbs, "ifaces.json"), `penguin/${relDir}/ifaces.json`, false);

  const relPaths = [];
  walkTree(programReal, relDir, ctx, new Set(), relPaths, relDir);
  check(relPaths.length > 0, `staged library ${dep} at penguin/${relDir} is empty`);
  relPaths.sort(cmp);
  check(relPaths.includes(`${relDir}/${entryRel}`), `${entryRel} must be inside penguin/${relDir}`);
  return {
    version: pkg.version,
    relPaths,
    treeDigest: hashStagedTree(programReal, relDir, relPaths),
  };
}

/** Split staged first-party library plugins (`app-plugins/`) into `role=library` pins. */
function splitStagedLibraries(programReal, ctx) {
  check(
    lstatOrNull(path.join(REPO_ROOT, APP_PLUGINS_MANIFEST))?.isFile(),
    `missing ${APP_PLUGINS_MANIFEST} under ${REPO_ROOT}`,
  );
  const expectedNames = [...new Set(declaredAppPluginNames(REPO_ROOT))].sort(cmp);
  if (expectedNames.length === 0) {
    for (const { rel } of APP_PLUGIN_DIRS) {
      check(
        !lstatOrNull(relToAbs(programReal, rel), true),
        `staged layout contains penguin/${rel} without declared app plugins`,
      );
    }
    return [];
  }
  for (const name of expectedNames) {
    check(isLibraryPkgName(name), `invalid expected staged library name ${JSON.stringify(name)}`);
  }

  const expectedSet = new Set(expectedNames);
  const byName = new Map();

  for (const { rel: cRel, required } of APP_PLUGIN_DIRS) {
    const cAbs = resolveAppPluginsDir(programReal, cRel, required);
    if (!cAbs) continue;

    const cPkgLabel = `penguin/${cRel}/package.json`;
    const containerPkg = readJson(path.join(cAbs, "package.json"), cPkgLabel);
    check(isObj(containerPkg.dependencies), `${cPkgLabel} must declare a dependencies object`);

    const declaredEntries = Object.entries(containerPkg.dependencies).sort(([a], [b]) => cmp(a, b));
    const declaredMap = new Map(declaredEntries);
    for (const [dep, ver] of declaredEntries) {
      check(isLibraryPkgName(dep), `${cPkgLabel} declares non-library ${JSON.stringify(dep)}`);
      check(expectedSet.has(dep), `${cPkgLabel} declares unexpected library ${dep}`);
      check(isSemver(ver), `${cPkgLabel} declares non-semver version for ${dep}`);
    }
    const missing = expectedNames.filter((name) => !declaredMap.has(name));
    check(
      missing.length === 0,
      `penguin/${cRel} missing expected libraries: ${missing.join(", ")}`,
    );

    for (const d of readDirSorted(cAbs)) {
      if (d.name === "package.json" || d.name === ".git") continue;
      checkSegment(d.name, cRel);
      check(d.name !== "node_modules", `unexpected node_modules in penguin/${cRel}`);
      const childAbs = path.join(cAbs, d.name);
      check(
        fs.lstatSync(childAbs).isDirectory() && d.name.startsWith("@"),
        `unexpected entry penguin/${cRel}/${d.name}`,
      );
      const scoped = readDirSorted(childAbs).filter((s) => s.name !== ".git");
      check(scoped.length > 0, `unexpected empty scope directory penguin/${cRel}/${d.name}`);
      for (const s of scoped) {
        checkSegment(s.name, `${cRel}/${d.name}`);
        const pkgName = `${d.name}/${s.name}`;
        check(declaredMap.has(pkgName), `undeclared staged library penguin/${cRel}/${pkgName}`);
      }
    }

    for (const [dep, declaredVersion] of declaredEntries) {
      check(!ctx.reserved.has(dep) || byName.has(dep), `duplicate coordinate for library ${dep}`);
      const relDir = `${cRel}/${dep}`;
      const staged = validateStagedLibrary(programReal, relDir, dep, declaredVersion, ctx);

      const existing = byName.get(dep);
      if (existing) {
        check(
          existing.version === staged.version,
          `mismatched version for ${dep} between penguin/${existing.relDirs[0]} and penguin/${relDir}`,
        );
        check(
          existing.treeDigest === staged.treeDigest,
          `mismatched contents for ${dep} between penguin/${existing.relDirs[0]} and penguin/${relDir}`,
        );
        existing.relDirs.push(relDir);
        existing.relPaths.push(...staged.relPaths);
      } else {
        byName.set(dep, {
          role: "library",
          name: dep,
          version: staged.version,
          treeDigest: staged.treeDigest,
          relDirs: [relDir],
          relPaths: staged.relPaths,
        });
        ctx.reserved.add(dep);
      }
      ctx.excluded.add(relDir);
    }
  }

  return [...byName.values()].map(({ role, name, version, relPaths }) => ({
    role,
    name,
    version,
    relPaths: relPaths.sort(cmp),
  }));
}

/** Split separately installed `lib/plugins/node_modules/*` plugins into `role=plugin` pins. */
function splitInstalledPlugins(programReal, ctx) {
  const out = [];
  const cRel = "lib/plugins";
  const cAbs = relToAbs(programReal, cRel);
  const cStat = lstatOrNull(cAbs);
  if (!cStat) return out;
  if (!cStat.isDirectory()) {
    ctx.unhandled.push(`penguin/${cRel}: not a directory, kept in host`);
    return out;
  }

  let declared = null;
  const pjAbs = path.join(cAbs, "package.json");
  if (lstatOrNull(pjAbs)?.isFile()) {
    try {
      const parsed = readJson(pjAbs, `penguin/${cRel}/package.json`, false);
      if (isObj(parsed?.dependencies)) declared = Object.keys(parsed.dependencies).sort(cmp);
    } catch (err) {
      ctx.unhandled.push(`${err.message}, kept in host`);
    }
  }

  const candidates = [];
  const installed = listInstalledPkgs(path.join(cAbs, "node_modules"), `${cRel}/node_modules`);
  if (declared?.length) {
    const declaredSet = new Set(declared);
    for (const dep of declared) {
      const depRel = `${cRel}/node_modules/${dep}`;
      if (!isPkgName(dep)) {
        ctx.unhandled.push(`penguin/${cRel}: invalid dependency ${dep}, kept in host`);
      } else if (!lstatOrNull(relToAbs(programReal, depRel))?.isDirectory()) {
        ctx.unhandled.push(`penguin/${cRel}: declared ${dep} not found as directory, kept in host`);
      } else {
        candidates.push({ name: dep, relDir: depRel });
      }
    }
    const hoisted = installed.map((p) => p.name).filter((n) => !declaredSet.has(n));
    if (hoisted.length > 0) {
      ctx.unsplit.push(
        `penguin/${cRel}/node_modules hoisted third-party deps kept in host (${hoisted.length}): ${hoisted.join(", ")}`,
      );
    }
  } else {
    for (const item of installed) {
      const ifaces = path.join(relToAbs(programReal, item.relDir), "ifaces.json");
      if (item.name.startsWith("@penguinharness/") || lstatOrNull(ifaces)?.isFile()) {
        candidates.push(item);
      }
    }
  }

  for (const { name: expectedName, relDir } of candidates) {
    if (ctx.excluded.has(relDir)) continue;
    const pkgAbs = path.join(relToAbs(programReal, relDir), "package.json");
    let pkg;
    try {
      pkg = readJson(pkgAbs, `penguin/${relDir}/package.json`, false);
    } catch (err) {
      ctx.unhandled.push(`${err.message}, kept in host`);
      continue;
    }
    if (
      !isPkgName(pkg?.name) ||
      pkg.name !== expectedName ||
      !isSemver(pkg.version) ||
      ctx.reserved.has(pkg.name)
    ) {
      ctx.unhandled.push(
        `penguin/${relDir}: incompatible or duplicate coordinate (${pkg?.name}@${pkg?.version}), kept in host`,
      );
      continue;
    }
    const relPaths = [];
    const localIgnored = [];
    try {
      walkTree(programReal, relDir, { ...ctx, ignored: localIgnored }, new Set(), relPaths, relDir);
    } catch (err) {
      if (err?.code === "CROSS_COMPONENT_SYMLINK") {
        ctx.unhandled.push(`penguin/${relDir}: ${err.message}, kept in host`);
        continue;
      }
      throw err;
    }
    if (relPaths.length === 0) continue;
    relPaths.sort(cmp);
    ctx.ignored.push(...localIgnored);
    ctx.reserved.add(pkg.name);
    ctx.excluded.add(relDir);
    out.push({ role: "plugin", name: pkg.name, version: pkg.version, relPaths });
  }
  return out;
}

/** Split offline plugin tarballs and carried HMR store entries into `role=asset` pins. */
function splitCarriedAssets(programReal, releaseVersion, ctx) {
  const out = [];
  const addAsset = (rel, name, version, relPaths, excludeSet = ctx.excluded) => {
    if (!isPkgName(name) || ctx.reserved.has(name)) {
      ctx.unhandled.push(`penguin/${rel}: duplicate or invalid asset name ${name}, kept in host`);
      return false;
    }
    ctx.reserved.add(name);
    excludeSet.add(rel);
    out.push({ role: "asset", name, version, relPaths });
    return true;
  };

  const offlineRel = "lib/plugins/offline";
  const offlineAbs = relToAbs(programReal, offlineRel);
  if (lstatOrNull(offlineAbs)?.isDirectory()) {
    const byFile = new Map();
    const idxAbs = path.join(offlineAbs, "index.json");
    if (lstatOrNull(idxAbs)?.isFile()) {
      try {
        const rows = readJson(idxAbs, `penguin/${offlineRel}/index.json`, false);
        if (Array.isArray(rows)) {
          rows.forEach((r) => typeof r?.file === "string" && byFile.set(r.file, r));
        }
      } catch (err) {
        ctx.unhandled.push(err.message);
      }
    }
    for (const file of listRegularTgz(offlineAbs, offlineRel)) {
      const meta = byFile.get(file);
      const version = isSemver(meta?.version) ? meta.version : releaseVersion;
      const slug = typeof meta?.name === "string" ? meta.name : file.slice(0, -4);
      const fileRel = `${offlineRel}/${file}`;
      addAsset(fileRel, assetName("@prismshadow/penguin-offline-", slug), version, [fileRel]);
    }
  }

  const hmrJsonRel = "lib/dist/hmr/harness.json";
  const hmrJsonAbs = relToAbs(programReal, hmrJsonRel);
  let carriedStoreStatus = "absent";
  if (lstatOrNull(hmrJsonAbs, true)) {
    check(
      lstatOrNull(path.join(programReal, "lib", "dist"))?.isDirectory() &&
        lstatOrNull(path.join(programReal, "lib", "dist", "hmr"))?.isDirectory(),
      `penguin/${hmrJsonRel} must live under real directories`,
    );
    readJson(hmrJsonAbs, hmrJsonRel);
    check(
      addAsset(hmrJsonRel, "@prismshadow/penguin-hmr-harness", releaseVersion, [hmrJsonRel]),
      `penguin/${hmrJsonRel}: cannot claim asset name @prismshadow/penguin-hmr-harness`,
    );
    carriedStoreStatus = "present";
  }

  const storeRel = "lib/dist/hmr/store";
  const storeAbs = relToAbs(programReal, storeRel);
  if (!lstatOrNull(storeAbs)?.isDirectory()) return { components: out, carriedStoreStatus };

  for (const kind of readDirSorted(storeAbs)) {
    if (kind.name === ".git") continue;
    checkSegment(kind.name, storeRel);
    const kindRel = `${storeRel}/${kind.name}`;
    const kindAbs = path.join(storeAbs, kind.name);
    if (!fs.lstatSync(kindAbs).isDirectory()) continue;

    const ids = readDirSorted(kindAbs).filter((d) => d.name !== ".git");
    const multiId = ids.length > 1;
    for (const id of ids) {
      checkSegment(id.name, kindRel);
      const idRel = `${kindRel}/${id.name}`;
      const idAbs = path.join(kindAbs, id.name);
      const idStat = fs.lstatSync(idAbs);

      if (kind.name === "assets" && idStat.isDirectory()) {
        const localExcluded = new Set();
        const archRel = `${idRel}/archives`;
        for (const file of listRegularTgz(path.join(idAbs, "archives"), archRel)) {
          const fileRel = `${archRel}/${file}`;
          const slug = multiId ? `${id.name}-${file.slice(0, -4)}` : file.slice(0, -4);
          const name = assetName("@prismshadow/penguin-hmr-archive-", slug);
          const added = addAsset(fileRel, name, releaseVersion, [fileRel], localExcluded);
          if (added && file === "library.tgz") {
            ctx.unsplit.push(
              `penguin/${fileRel}: carried as single skills/hooks asset (${name}), not expanded into independent library/* packages`,
            );
          }
        }
        const rest = [];
        walkTree(programReal, idRel, ctx, localExcluded, rest);
        if (rest.length > 0) {
          rest.sort(cmp);
          const name = multiId
            ? assetName("@prismshadow/penguin-hmr-assets-", id.name)
            : "@prismshadow/penguin-hmr-assets";
          if (!addAsset(idRel, name, releaseVersion, rest)) {
            for (const p of localExcluded) ctx.excluded.add(p);
          }
        } else if (localExcluded.size > 0) {
          ctx.excluded.add(idRel);
        }
        continue;
      }

      const relPaths = [];
      if (idStat.isFile()) {
        relPaths.push(idRel);
      } else if (idStat.isDirectory()) {
        walkTree(programReal, idRel, ctx, new Set(), relPaths);
        relPaths.sort(cmp);
      }
      if (relPaths.length === 0) continue;
      const slug = multiId ? `${kind.name}-${id.name}` : kind.name;
      addAsset(idRel, assetName("@prismshadow/penguin-hmr-", slug), releaseVersion, relPaths);
    }
  }

  return { components: out, carriedStoreStatus };
}

/**
 * Verify disjointness, forbidden roots, and NFC/case-folded file & implicit ancestor directory
 * spellings across all components before packing blobs or publishing `manifest.tsv`.
 */
export function verifyComponentPaths(components) {
  const fold = (p) => p.normalize("NFC").toLowerCase();
  const ownerByPath = new Map();
  const files = new Map();
  const dirs = new Map();
  const trackDir = (dirPath, ctxPath) => {
    const key = fold(dirPath);
    const fileHit = files.get(key);
    check(
      fileHit === undefined,
      `path collision across blobs: ${JSON.stringify(fileHit)} vs ${JSON.stringify(ctxPath)}`,
    );
    const prev = dirs.get(key);
    check(
      prev === undefined || prev === dirPath,
      `path collision across blobs: ${JSON.stringify(prev)} vs ${JSON.stringify(dirPath)}`,
    );
    if (prev === undefined) dirs.set(key, dirPath);
  };

  for (const comp of components) {
    for (const rel of comp.relPaths) {
      check(rel, `empty path in ${comp.name}`);
      const clean = `penguin/${rel}`.replace(/\/+$/, "");
      check(
        clean !== "penguin/node" &&
          !clean.startsWith("penguin/node/") &&
          clean !== "penguin/data" &&
          !clean.startsWith("penguin/data/"),
        `forbidden entry ${clean} in ${comp.name}`,
      );
      const prevOwner = ownerByPath.get(clean);
      check(
        prevOwner === undefined,
        `disjointness violation: ${clean} in ${prevOwner} and ${comp.name}`,
      );
      ownerByPath.set(clean, comp.name);

      const parts = clean.split("/");
      for (let i = 1; i < parts.length; i += 1) trackDir(parts.slice(0, i).join("/"), clean);
      const key = fold(clean);
      const prev = files.get(key) ?? dirs.get(key);
      check(
        prev === undefined,
        `path collision across blobs: ${JSON.stringify(prev)} vs ${JSON.stringify(clean)}`,
      );
      files.set(key, clean);
    }
  }
}

function collectComponents(programDir, programReal, releaseVersion) {
  const ctx = {
    topDirs: new Set(["bin", "lib", "web"]),
    topFiles: new Set(),
    excluded: new Set(),
    reserved: new Set([RUNTIME_PKG, HOST_PKG, WEB_PKG]),
    ignored: [],
    unsplit: [],
    unhandled: [],
  };
  const hostPaths = [];
  const seenDirs = new Set();
  let packageManifestVersion;

  for (const d of readDirSorted(programReal)) {
    checkSegment(d.name, "PROGRAM_DIR");
    const abs = path.join(programReal, d.name);
    const st = fs.lstatSync(abs);
    if (d.name === "node") {
      ctx.ignored.push("penguin/node (ignored: supplied by runtime blob)");
    } else if (d.name === ".git") {
      ctx.ignored.push("penguin/.git (.git excluded)");
    } else if (ctx.topDirs.has(d.name)) {
      check(st.isDirectory(), `PROGRAM_DIR/${d.name} must be a directory`);
      seenDirs.add(d.name);
    } else if (ROOT_META_FILES.has(d.name)) {
      check(st.isFile(), `penguin/${d.name} must be a regular file`);
      if (d.name === "package-manifest.json") {
        const pm = readJson(abs, "package-manifest.json");
        check(
          pm.target === undefined || pm.target === TARGET,
          `package-manifest.json target is ${pm.target}, expected ${TARGET}`,
        );
        if (pm.version !== undefined) {
          check(isSemver(pm.version), `package-manifest.json version must be exact semver`);
          packageManifestVersion = pm.version;
        }
      }
      ctx.topFiles.add(d.name);
      hostPaths.push(d.name);
    } else {
      ctx.unhandled.push(`penguin/${d.name}: unexpected top-level entry excluded`);
    }
  }

  check(seenDirs.size === 3, `PROGRAM_DIR must contain bin/, lib/, and web/: ${programDir}`);
  const launcher = lstatOrNull(path.join(programReal, "bin", "penguin"));
  check(
    launcher?.isFile() && (launcher.mode & 0o111) !== 0,
    "PROGRAM_DIR/bin/penguin must be an executable regular file",
  );

  const hostPkg = readJson(
    path.join(programReal, "lib", "package.json"),
    "PROGRAM_DIR/lib/package.json",
  );
  check(isSemver(hostPkg.version), "PROGRAM_DIR/lib/package.json version must be exact semver");
  check(
    packageManifestVersion === undefined || packageManifestVersion === hostPkg.version,
    `package-manifest.json version (${packageManifestVersion}) mismatches lib/package.json (${hostPkg.version})`,
  );

  const plugins = [
    ...splitInstalledPlugins(programReal, ctx),
    ...splitStagedLibraries(programReal, ctx),
  ];
  const { components: carriedAssets, carriedStoreStatus } = splitCarriedAssets(
    programReal,
    releaseVersion,
    ctx,
  );

  walkTree(programReal, "bin", ctx, ctx.excluded, hostPaths);
  walkTree(programReal, "lib", ctx, ctx.excluded, hostPaths);
  hostPaths.sort(cmp);

  const webPaths = [];
  walkTree(programReal, "web", ctx, new Set(), webPaths);
  webPaths.sort(cmp);

  check(
    hostPaths.some((p) => p.startsWith("lib/")),
    "PROGRAM_DIR/lib has no base host files",
  );
  check(webPaths.length > 0, "PROGRAM_DIR/web has no files");

  ctx.unsplit.unshift(
    "penguin/bin + base penguin/lib (deployed lib/node_modules, lib/plugins/package.json, lib/plugins/offline/index.json, app-plugins/package.json) remain in host",
  );

  const optional = [...plugins, ...carriedAssets].sort(
    (a, b) =>
      (ROLE_ORDER.get(a.role) ?? 99) - (ROLE_ORDER.get(b.role) ?? 99) || cmp(a.name, b.name),
  );
  const components = [
    { role: "host", name: HOST_PKG, version: hostPkg.version, relPaths: hostPaths },
    { role: "web", name: WEB_PKG, version: releaseVersion, relPaths: webPaths },
    ...optional,
  ];
  verifyComponentPaths(components);
  return {
    components,
    carriedStoreStatus,
    ignored: ctx.ignored,
    unsplit: ctx.unsplit,
    unhandled: ctx.unhandled,
  };
}

let tempSeq = 0;

/**
 * Stream a deterministic POSIX `.tgz` via GNU `tar --hard-dereference`, clearing inherited
 * `TAR_OPTIONS` so local builder preferences cannot alter modes or archive bytes.
 */
async function writeTarGz(programReal, relPaths, tmpPath) {
  check(relPaths.length > 0, "cannot archive an empty component");
  const env = { ...process.env, LC_ALL: "C", TZ: "UTC" };
  delete env.TAR_OPTIONS;
  const child = spawn("tar", ["--directory", programReal, ...TAR_BASE_ARGS], {
    stdio: ["pipe", "pipe", "pipe"],
    env,
  });

  const stderrChunks = [];
  let stderrBytes = 0;
  child.stderr.on("data", (chunk) => {
    if (stderrBytes < 65536) {
      stderrChunks.push(chunk);
      stderrBytes += chunk.length;
    }
  });
  const exitPromise = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal }));
  });

  // Normalize RFC 1952 gzip header (MTIME = 0, OS = Unix) and stream-hash in one pass.
  const hash = createHash("sha512");
  let size = 0;
  let hdrOffset = 0;
  const normalizeAndHash = new Transform({
    transform(chunk, _enc, cb) {
      const out = hdrOffset < 10 ? Buffer.from(chunk) : chunk;
      for (let i = 0; i < out.length && hdrOffset < 10; i += 1, hdrOffset += 1) {
        if (hdrOffset >= 4 && hdrOffset <= 7) out[i] = 0x00;
        else if (hdrOffset === 9) out[i] = 0x03;
      }
      size += out.length;
      hash.update(out);
      cb(null, out);
    },
  });

  function* chunks() {
    for (let i = 0; i < relPaths.length; i += 128) {
      yield Buffer.from(`${relPaths.slice(i, i + 128).join("\0")}\0`, "utf8");
    }
  }
  const feedStdin = pipeline(Readable.from(chunks()), child.stdin).catch((err) => {
    if (err?.code !== "EPIPE" && err?.code !== "ERR_STREAM_PREMATURE_CLOSE") throw err;
  });
  const pipeStdout = pipeline(
    child.stdout,
    createGzip({ level: 6 }),
    normalizeAndHash,
    fs.createWriteStream(tmpPath, { mode: 0o644 }),
  );

  try {
    const [, , exit] = await Promise.all([feedStdin, pipeStdout, exitPromise]);
    if (exit.code !== 0 || exit.signal !== null) {
      const detail = Buffer.concat(stderrChunks).toString("utf8").trim();
      throw new Error(
        `tar failed (code=${exit.code}, signal=${exit.signal})${detail ? `: ${detail}` : ""}`,
      );
    }
    const digest = hash.digest();
    return {
      integrity: `sha512-${digest.toString("base64")}`,
      key: digest.toString("base64url"),
      size,
    };
  } catch (err) {
    child.kill("SIGKILL");
    await exitPromise.catch(() => {});
    throw err;
  }
}

async function verifyExistingFile(finalPath, verify, label) {
  const st = lstatOrNull(finalPath);
  if (!st) return false;
  check(st.isFile(), `refusing to overwrite non-file ${label}: ${finalPath}`);
  await verify(finalPath);
  return true;
}

/** Publish `tmpPath` immutably to `finalPath`: reuse identical content, fail closed without linkSync. */
async function publishImmutable(tmpPath, finalPath, verify, label) {
  try {
    if (await verifyExistingFile(finalPath, verify, label)) return false;
    try {
      fs.linkSync(tmpPath, finalPath);
    } catch (err) {
      const code = err?.code;
      const unsupported = LINK_UNSUPPORTED.has(code);
      if (code === "EEXIST" || unsupported) {
        if (await verifyExistingFile(finalPath, verify, label)) return false;
        check(
          !unsupported,
          `refusing non-exclusive publish of immutable ${label} ${finalPath}: hard link unavailable (${code})`,
        );
      }
      throw err;
    }
    return true;
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}

async function packBlob(component, programReal, blobDir) {
  fs.mkdirSync(blobDir, { recursive: true });
  const tmpPath = path.join(blobDir, `.tmp-${process.pid}-${++tempSeq}`);
  try {
    const { integrity, key, size } = await writeTarGz(programReal, component.relPaths, tmpPath);
    fs.chmodSync(tmpPath, 0o644);
    const written = await publishImmutable(
      tmpPath,
      path.join(blobDir, `sha512:${key}`),
      async (p) => {
        const cur = await hashFile(p);
        check(
          cur.integrity === integrity && cur.size === size,
          `existing blob at ${p} fails integrity check`,
        );
      },
      "blob",
    );
    return {
      role: component.role,
      name: component.name,
      version: component.version,
      integrity,
      key,
      size,
      entries: component.relPaths.length,
      blobStatus: written ? "written" : "reused",
    };
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}

function formatManifest(releaseVersion, rows) {
  check(isSemver(releaseVersion), `invalid release version: ${releaseVersion}`);
  check(
    rows.length >= 3 &&
      rows[0].role === "runtime" &&
      rows[1].role === "host" &&
      rows[2].role === "web",
    "manifest must begin with runtime, host, web rows",
  );
  const lines = [`penguin-harness\t1\t${releaseVersion}\t${TARGET}`];
  const seen = new Set();
  for (let i = 0; i < rows.length; i += 1) {
    const { role, name, version, integrity } = rows[i];
    check(VALID_ROLES.has(role), `invalid role: ${role}`);
    check(
      i < 3 || (role !== "runtime" && role !== "host" && role !== "web"),
      `duplicate singleton role: ${role}`,
    );
    check(isPkgName(name) && !seen.has(name), `invalid or duplicate name: ${name}`);
    seen.add(name);
    check(isSemver(version), `invalid semver for ${name}: ${version}`);
    check(blobKey(integrity), `invalid integrity for ${name}: ${integrity}`);
    lines.push(`${role}\t${name}\t${version}\t${integrity}`);
  }
  return `${lines.join("\n")}\n`;
}

async function publishManifest(outDir, text) {
  const manifestPath = path.join(outDir, "manifest.tsv");
  const expected = Buffer.from(text, "utf8");
  const verify = (p) =>
    check(
      fs.readFileSync(p).equals(expected),
      `refusing conflicting overwrite of existing immutable manifest: ${p}`,
    );
  if (await verifyExistingFile(manifestPath, verify, "manifest")) {
    return { manifestPath, status: "unchanged" };
  }
  const tmpPath = path.join(outDir, `.manifest.tsv.${process.pid}.${++tempSeq}.tmp`);
  try {
    fs.writeFileSync(tmpPath, expected, { mode: 0o644 });
    const written = await publishImmutable(tmpPath, manifestPath, verify, "manifest");
    return { manifestPath, status: written ? "written" : "unchanged" };
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}

/** Compose content-addressed blobs and immutable `manifest.tsv` for a Linux x64 release. */
export async function packHarnessRelease({
  programDir: programDirArg,
  version,
  outDir: outDirArg,
}) {
  check(
    isSemver(version),
    `VERSION must be exact semver without "v", got ${JSON.stringify(version)}`,
  );
  const programDir = path.resolve(programDirArg);
  const outDir = path.resolve(outDirArg);
  let programReal;
  try {
    programReal = fs.realpathSync(programDir);
  } catch {
    throw new Error(`PROGRAM_DIR does not exist: ${programDir}`);
  }
  check(fs.lstatSync(programReal).isDirectory(), `PROGRAM_DIR is not a directory: ${programDir}`);
  if (fs.existsSync(outDir)) {
    const outReal = fs.realpathSync(outDir);
    check(
      outReal !== programReal && !isInside(programReal, outReal),
      `OUT_DIR (${outDir}) must not be inside PROGRAM_DIR (${programDir})`,
    );
  }

  const runtimeRow = await verifyRuntimePin(outDir);
  const { components, carriedStoreStatus, ignored, unsplit, unhandled } = collectComponents(
    programDir,
    programReal,
    version,
  );

  const blobDir = path.join(outDir, "blob", "v1");
  const packed = [];
  for (const comp of components) packed.push(await packBlob(comp, programReal, blobDir));

  const rows = [runtimeRow, ...packed];
  const { manifestPath, status } = await publishManifest(outDir, formatManifest(version, rows));
  return {
    version,
    target: TARGET,
    manifestPath,
    status,
    carriedStoreStatus,
    rows,
    ignored,
    unsplit,
    unhandled,
  };
}

async function main() {
  const args = process.argv.slice(2);
  check(args.length === 3, `expected 3 arguments\n${USAGE}`);
  const result = await packHarnessRelease({
    programDir: args[0],
    version: args[1],
    outDir: args[2],
  });

  console.log(`release: penguin-harness ${result.version} (${result.target})`);
  console.log(`manifest: ${result.manifestPath} (${result.status})`);
  console.log(`carried-store: ${result.carriedStoreStatus}`);
  console.log(`components (${result.rows.length}):`);
  for (const r of result.rows) {
    console.log(
      `  ${r.role}\t${r.name}\t${r.version}\tsha512:${r.key}\t${r.entries} entries\t${r.size} bytes\t(${r.blobStatus})`,
    );
  }
  for (const [label, list] of [
    ["unsplit", result.unsplit],
    ["ignored", result.ignored],
    ["unhandled", result.unhandled],
  ]) {
    if (list.length > 0) {
      console.log(`${label} (${list.length}):`);
      for (const item of list) console.log(`  - ${item}`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
