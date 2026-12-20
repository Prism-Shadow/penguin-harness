#!/usr/bin/env node
/**
 * Assemble and lock a Linux x64 PenguinHarness release into content-addressed
 * `blob/v1/sha512:<KEY>` tarballs and publish its deterministic immutable `manifest.tsv`.
 *
 * Usage:
 *   node scripts/pack-harness-release.mjs PROGRAM_DIR VERSION OUT_DIR
 */
import { spawn, spawnSync } from "node:child_process";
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
const ROLE_ORDER = new Map([
  ["library", 0],
  ["plugin", 1],
  ["asset", 2],
]);
const TOP_DIRS = new Set(["bin", "lib", "web"]);
const ROOT_META_FILES = new Set(["package-manifest.json", "LICENSE", "THIRD-PARTY-NOTICES.md"]);
const LINK_UNSUPPORTED = new Set(["EPERM", "EXDEV", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"]);
const APP_PLUGINS_REL = `lib/node_modules/@prismshadow/penguin-server/dist/${APP_PLUGINS_DIR}`;
const FORBIDDEN_APP_PLUGIN_MIRRORS = [
  `lib/plugins/${APP_PLUGINS_DIR}`,
  `lib/dist/${APP_PLUGINS_DIR}`,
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

function isAllowedRel(rel, topFiles) {
  if (!rel || rel === "." || rel === ".." || rel.startsWith("../")) return false;
  const parts = rel.split("/");
  if (parts.includes(".git") || parts.includes("..") || parts.includes("")) return false;
  return TOP_DIRS.has(parts[0]) || (parts.length === 1 && topFiles.has(parts[0]));
}

function checkSymlink(programReal, relPosix, absPath, topFiles, confined = null) {
  let curAbs = absPath;
  let curRel = relPosix;
  for (let hop = 0; hop < 32; hop += 1) {
    const target = fs.readlinkSync(curAbs);
    check(
      target && !/[\0\\:]/.test(target) && !target.startsWith("/"),
      `unsafe symlink penguin/${relPosix} -> ${JSON.stringify(target)}`,
    );
    const nextRel = path.posix
      .normalize(path.posix.join(path.posix.dirname(curRel), target))
      .replace(/\/+$/, "");
    check(
      isAllowedRel(nextRel, topFiles),
      `symlink penguin/${relPosix} escapes allowed tree (${nextRel})`,
    );
    check(
      !confined || nextRel === confined || nextRel.startsWith(`${confined}/`),
      `cross-component symlink penguin/${relPosix} -> ${nextRel}`,
    );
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

function walkTree(
  programReal,
  relRoot,
  ctx,
  excluded,
  outPaths,
  confined = null,
  forbidNodeModules = false,
) {
  const absRoot = relToAbs(programReal, relRoot);
  let sawChild = false;
  let emitted = false;
  for (const d of readDirSorted(absRoot)) {
    checkSegment(d.name, relRoot);
    const childRel = `${relRoot}/${d.name}`;
    const childAbs = path.join(absRoot, d.name);
    sawChild = true;
    if (d.name === ".git" || excluded.has(childRel)) continue;
    check(
      !forbidNodeModules || d.name !== "node_modules",
      `unsupported nested node_modules at penguin/${childRel}; expected flat package under penguin/${confined ?? relRoot}`,
    );
    const st = fs.lstatSync(childAbs);
    if (st.isDirectory()) {
      if (walkTree(programReal, childRel, ctx, excluded, outPaths, confined, forbidNodeModules)) {
        emitted = true;
      }
    } else if (st.isFile() || st.isSymbolicLink()) {
      if (st.isSymbolicLink()) {
        checkSymlink(programReal, childRel, childAbs, ctx.topFiles, confined);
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

/** Verify every path segment of `rel` under `programReal` is a real directory. */
function resolveRealDir(programReal, rel, label = `penguin/${rel}`, optional = false) {
  let cur = programReal;
  const walked = [];
  for (const seg of rel.split("/")) {
    checkSegment(seg, label);
    cur = path.join(cur, seg);
    walked.push(seg);
    const st = lstatOrNull(cur);
    if (!st && optional) return null;
    check(st, `missing required directory ${label}`);
    check(st.isDirectory(), `path penguin/${walked.join("/")} must be a directory`);
  }
  return cur;
}

function reserveComponent(ctx, role, name, version, relPaths) {
  check(
    isPkgName(name) && !ctx.reserved.has(name),
    `invalid or duplicate ${role} coordinate: ${name}`,
  );
  ctx.reserved.add(name);
  return { role, name, version, relPaths };
}

function readPackageTree(programReal, relDir, name, expectedVersion, ctx, optional = false) {
  const dirAbs = resolveRealDir(programReal, relDir, `penguin/${relDir}`, optional);
  if (!dirAbs) return null;
  const label = `penguin/${relDir}/package.json`;
  const pkg = readJson(path.join(dirAbs, "package.json"), label);
  check(pkg.name === name, `${label} name mismatch: expected ${name}`);
  check(
    isSemver(pkg.version) && pkg.version === expectedVersion,
    `${label} version mismatch for ${name}: expected ${expectedVersion}`,
  );
  const relPaths = [];
  walkTree(programReal, relDir, ctx, new Set(), relPaths, relDir, true);
  check(relPaths.length > 0, `package ${name} at penguin/${relDir} is empty`);
  relPaths.sort(cmp);
  return { version: pkg.version, pkg, relPaths };
}

/** Split staged first-party library plugins (`dist/app-plugins/`) into `role=library` pins. */
function splitStagedLibraries(programReal, ctx, hostPaths) {
  for (const mirrorRel of FORBIDDEN_APP_PLUGIN_MIRRORS) {
    check(
      !lstatOrNull(relToAbs(programReal, mirrorRel), true),
      `duplicate app-plugins mirror penguin/${mirrorRel} must not exist; authoritative path is penguin/${APP_PLUGINS_REL}`,
    );
  }
  check(
    lstatOrNull(path.join(REPO_ROOT, APP_PLUGINS_MANIFEST))?.isFile(),
    `missing ${APP_PLUGINS_MANIFEST} under ${REPO_ROOT}`,
  );
  const expectedNames = [...new Set(declaredAppPluginNames(REPO_ROOT))].sort(cmp);
  if (expectedNames.length === 0) {
    check(
      !lstatOrNull(relToAbs(programReal, APP_PLUGINS_REL), true),
      `staged layout contains penguin/${APP_PLUGINS_REL} without declared app plugins`,
    );
    return [];
  }
  for (const name of expectedNames) {
    check(isLibraryPkgName(name), `invalid expected staged library name ${JSON.stringify(name)}`);
  }

  const expectedSet = new Set(expectedNames);
  const cRel = APP_PLUGINS_REL;
  const cAbs = resolveRealDir(programReal, cRel);
  ctx.excluded.add(cRel);
  const cPkgRel = `${cRel}/package.json`;
  const cPkgLabel = `penguin/${cPkgRel}`;
  const containerPkg = readJson(path.join(cAbs, "package.json"), cPkgLabel);
  check(isObj(containerPkg.dependencies), `${cPkgLabel} must declare a dependencies object`);
  hostPaths.push(cPkgRel);

  const declaredEntries = Object.entries(containerPkg.dependencies).sort(([a], [b]) => cmp(a, b));
  const declaredMap = new Map(declaredEntries);
  for (const [dep, ver] of declaredEntries) {
    check(expectedSet.has(dep), `${cPkgLabel} declares unexpected library ${dep}`);
    check(isSemver(ver), `${cPkgLabel} declares non-semver version for ${dep}`);
  }
  const missing = expectedNames.filter((name) => !declaredMap.has(name));
  check(missing.length === 0, `penguin/${cRel} missing expected libraries: ${missing.join(", ")}`);

  return declaredEntries.map(([dep, declaredVersion]) => {
    const relDir = `${cRel}/${dep}`;
    const staged = readPackageTree(programReal, relDir, dep, declaredVersion, ctx);
    const rootExp = isObj(staged.pkg.exports)
      ? (staged.pkg.exports["."] ?? staged.pkg.exports)
      : staged.pkg.exports;
    const rawEntry =
      typeof rootExp === "string"
        ? rootExp
        : isObj(rootExp)
          ? (rootExp.import ?? rootExp.default)
          : staged.pkg.main;
    check(typeof rawEntry === "string", `staged library penguin/${relDir} missing module entry`);
    const entryRel = rawEntry.replace(/^\.\//, "");
    check(
      entryRel &&
        !entryRel.startsWith("/") &&
        !entryRel.includes("\\") &&
        !entryRel.split("/").some((s) => !s || s === "." || s === ".." || s === "node_modules"),
      `staged library penguin/${relDir} has invalid entry ${JSON.stringify(rawEntry)}`,
    );
    const entryFullRel = `${relDir}/${entryRel}`;
    check(
      staged.relPaths.includes(entryFullRel) &&
        lstatOrNull(relToAbs(programReal, entryFullRel))?.isFile(),
      `staged library penguin/${relDir} missing entry ${entryRel}`,
    );
    readJson(
      relToAbs(programReal, `${relDir}/ifaces.json`),
      `penguin/${relDir}/ifaces.json`,
      false,
    );
    return reserveComponent(ctx, "library", dep, staged.version, staged.relPaths);
  });
}

/**
 * Split declared `lib/plugins/package.json` dependencies into `role=plugin` pins and carry
 * present producer-selected flat hoists from `overrides` in the host blob.
 */
function splitInstalledPlugins(programReal, ctx, hostPaths) {
  const cRel = "lib/plugins";
  if (!lstatOrNull(relToAbs(programReal, cRel), true)) return [];
  const cAbs = resolveRealDir(programReal, cRel);
  const nmRel = `${cRel}/node_modules`;
  ctx.excluded.add(nmRel);

  const pkgLabel = `penguin/${cRel}/package.json`;
  const manifest = readJson(path.join(cAbs, "package.json"), pkgLabel);
  check(
    manifest.dependencies === undefined || isObj(manifest.dependencies),
    `${pkgLabel} dependencies must be an object`,
  );
  check(
    manifest.overrides === undefined || isObj(manifest.overrides),
    `${pkgLabel} overrides must be an object`,
  );
  const declaredEntries = Object.entries(manifest.dependencies ?? {}).sort(([a], [b]) => cmp(a, b));
  if (declaredEntries.length === 0) return [];

  const declaredSet = new Set(declaredEntries.map(([dep]) => dep));
  const out = [];
  const consumed = [];
  for (const [dep, ver] of declaredEntries) {
    check(isPkgName(dep), `${pkgLabel} declares invalid dependency ${JSON.stringify(dep)}`);
    check(isSemver(ver), `${pkgLabel} declares non-semver version for ${dep}`);
    const relDir = `${nmRel}/${dep}`;
    const staged = readPackageTree(programReal, relDir, dep, ver, ctx);
    out.push(reserveComponent(ctx, "plugin", dep, staged.version, staged.relPaths));
    consumed.push({ relDir, pkg: staged.pkg });
  }
  // Producer (`build-plugins.mjs` + `locked-prefix.mjs`) pins the flat native closure in `overrides`.
  const presentHoists = new Set();
  for (const [name, ver] of Object.entries(manifest.overrides ?? {}).sort(([a], [b]) =>
    cmp(a, b),
  )) {
    check(
      isPkgName(name),
      `${pkgLabel} overrides declares invalid package ${JSON.stringify(name)}`,
    );
    check(isSemver(ver), `${pkgLabel} overrides entry ${name} must be exact semver`);
    check(!declaredSet.has(name), `${pkgLabel} lists ${name} in both dependencies and overrides`);
    const relDir = `${nmRel}/${name}`;
    const staged = readPackageTree(programReal, relDir, name, ver, ctx, true);
    if (staged) {
      hostPaths.push(...staged.relPaths);
      presentHoists.add(name);
      consumed.push({ relDir, pkg: staged.pkg });
    }
  }
  for (const { relDir, pkg } of consumed) {
    check(
      pkg.dependencies === undefined || isObj(pkg.dependencies),
      `penguin/${relDir}/package.json dependencies must be an object`,
    );
    const optional = isObj(pkg.optionalDependencies) ? pkg.optionalDependencies : null;
    for (const req of Object.keys(pkg.dependencies ?? {}).sort(cmp)) {
      if (optional && Object.hasOwn(optional, req)) continue;
      check(
        isPkgName(req),
        `penguin/${relDir}/package.json declares invalid dependency ${JSON.stringify(req)}`,
      );
      check(
        declaredSet.has(req) || presentHoists.has(req),
        `missing required dependency ${req} of penguin/${relDir}`,
      );
    }
  }
  return out;
}

function archiveHasAppPlugins(tarPath) {
  const env = { ...process.env, LC_ALL: "C", TZ: "UTC" };
  delete env.TAR_OPTIONS;
  const res = spawnSync("tar", ["--force-local", "-tzf", tarPath], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    env,
  });
  check(!res.error, `failed to inspect archive ${tarPath}: ${res.error?.message}`);
  check(
    res.status === 0 && res.signal === null,
    `tar -tzf failed for ${tarPath} (code=${res.status}, signal=${res.signal})${res.stderr?.trim() ? `: ${res.stderr.trim()}` : ""}`,
  );
  return res.stdout.split(/\r?\n/).some((line) => {
    const parts = path.posix
      .normalize(line.replace(/\\/g, "/"))
      .replace(/^\/+/, "")
      .replace(/\/+$/, "")
      .split("/");
    return (
      parts[0] === APP_PLUGINS_DIR ||
      ((parts[0] === "plugins" || parts[0] === "dist") && parts[1] === APP_PLUGINS_DIR)
    );
  });
}

/** Split declared offline plugin tarballs and carried HMR store entries into `role=asset` pins. */
function splitCarriedAssets(programReal, releaseVersion, ctx, hostPaths) {
  const out = [];
  const addAsset = (name, version, relPaths) =>
    out.push(reserveComponent(ctx, "asset", name, version, relPaths));

  const offlineRel = "lib/plugins/offline";
  if (lstatOrNull(relToAbs(programReal, offlineRel), true)) {
    const offlineAbs = resolveRealDir(programReal, offlineRel);
    ctx.excluded.add(offlineRel);
    const idxRel = `${offlineRel}/index.json`;
    const rows = readJson(path.join(offlineAbs, "index.json"), `penguin/${idxRel}`, false);
    check(Array.isArray(rows), `penguin/${idxRel} must be a JSON array`);
    hostPaths.push(idxRel);

    const seenMetas = new Set();
    for (const meta of [...rows].sort((a, b) =>
      cmp(String(a?.file ?? ""), String(b?.file ?? "")),
    )) {
      check(isObj(meta), `penguin/${idxRel} entries must be JSON objects`);
      const file = meta.file;
      check(
        typeof file === "string" && file.endsWith(".tgz") && !file.startsWith("._"),
        `penguin/${idxRel}: invalid archive entry ${JSON.stringify(file)}`,
      );
      checkSegment(file, offlineRel);
      const fileRel = `${offlineRel}/${file}`;
      check(
        lstatOrNull(path.join(offlineAbs, file))?.isFile(),
        `missing declared offline archive penguin/${fileRel}`,
      );
      const version = isSemver(meta.version) ? meta.version : releaseVersion;
      const slug = typeof meta.name === "string" ? meta.name : file.slice(0, -4);
      addAsset(assetName("@prismshadow/penguin-offline-", slug), version, [fileRel]);

      if (meta.meta !== undefined) {
        check(
          typeof meta.meta === "string",
          `penguin/${idxRel}: invalid meta dir ${JSON.stringify(meta.meta)}`,
        );
        checkSegment(meta.meta, offlineRel);
        if (!seenMetas.has(meta.meta)) {
          seenMetas.add(meta.meta);
          const metaRel = `${offlineRel}/${meta.meta}`;
          resolveRealDir(programReal, metaRel);
          walkTree(programReal, metaRel, ctx, new Set(), hostPaths, metaRel);
        }
      }
    }
  }

  const hmrRel = "lib/dist/hmr";
  if (!lstatOrNull(relToAbs(programReal, hmrRel), true)) {
    return { components: out, carriedStoreStatus: "absent" };
  }

  resolveRealDir(programReal, hmrRel);
  ctx.excluded.add(hmrRel);
  const hmrJsonRel = `${hmrRel}/harness.json`;
  const hmrManifest = readJson(relToAbs(programReal, hmrJsonRel), hmrJsonRel);
  addAsset("@prismshadow/penguin-hmr-harness", releaseVersion, [hmrJsonRel]);

  const resolveHmrTarget = (rawRel, kind, field) => {
    check(
      typeof rawRel === "string" && rawRel.length > 0 && !rawRel.includes("\\"),
      `${hmrJsonRel} missing or invalid ${field}`,
    );
    const parts = rawRel.split("/");
    for (const seg of parts) checkSegment(seg, `${hmrJsonRel} ${field}`);
    check(
      parts.length >= 3 && parts[0] === "store" && parts[1] === kind,
      `${hmrJsonRel} ${field} must stay under store/${kind}/, got ${JSON.stringify(rawRel)}`,
    );
    const rel = `${hmrRel}/${rawRel}`;
    resolveRealDir(programReal, rel.slice(0, rel.lastIndexOf("/")), `${hmrJsonRel} ${field}`);
    const abs = relToAbs(programReal, rel);
    const st = lstatOrNull(abs);
    check(st, `${hmrJsonRel} ${field} target missing: penguin/${rel}`);
    return { rel, abs, st };
  };

  for (const [kind, rawRel, field] of [
    ["platform", hmrManifest.platform?.bundle, "platform.bundle"],
    ["cli", hmrManifest.cli?.bundle, "cli.bundle"],
    ["web", hmrManifest.web?.manifest, "web.manifest"],
  ]) {
    const target = resolveHmrTarget(rawRel, kind, field);
    check(
      target.st.isFile(),
      `${hmrJsonRel} ${field} must target a regular file: penguin/${target.rel}`,
    );
    addAsset(assetName("@prismshadow/penguin-hmr-", kind), releaseVersion, [target.rel]);
  }

  if (hmrManifest.assets !== undefined && hmrManifest.assets !== null) {
    const target = resolveHmrTarget(hmrManifest.assets?.dir, "assets", "assets.dir");
    check(
      target.st.isDirectory(),
      `${hmrJsonRel} assets.dir must be a directory: penguin/${target.rel}`,
    );
    const localExcluded = new Set([`${target.rel}/.unpacked`]);
    for (const d of readDirSorted(target.abs)) {
      if (d.name.startsWith(".unpacked.") && d.name.endsWith(".tmp")) {
        localExcluded.add(`${target.rel}/${d.name}`);
      }
    }
    const archRel = `${target.rel}/archives`;
    const archAbs = path.join(target.abs, "archives");
    check(
      !lstatOrNull(path.join(archAbs, `${APP_PLUGINS_DIR}.tgz`), true),
      `carried HMR store penguin/${archRel}/${APP_PLUGINS_DIR}.tgz must not duplicate ${APP_PLUGINS_DIR}`,
    );
    check(
      !lstatOrNull(path.join(target.abs, "plugins", APP_PLUGINS_DIR), true) &&
        !lstatOrNull(path.join(target.abs, APP_PLUGINS_DIR), true),
      `carried HMR store penguin/${target.rel} must not duplicate ${APP_PLUGINS_DIR}`,
    );
    if (lstatOrNull(archAbs)?.isDirectory()) {
      for (const d of readDirSorted(archAbs)) {
        if (!d.name.endsWith(".tgz") || d.name.startsWith("._")) continue;
        checkSegment(d.name, archRel);
        const fileAbs = path.join(archAbs, d.name);
        if (!fs.lstatSync(fileAbs).isFile()) continue;
        const fileRel = `${archRel}/${d.name}`;
        check(
          !archiveHasAppPlugins(fileAbs),
          `carried HMR archive penguin/${fileRel} must not duplicate ${APP_PLUGINS_DIR}`,
        );
        addAsset(
          assetName("@prismshadow/penguin-hmr-archive-", d.name.slice(0, -4)),
          releaseVersion,
          [fileRel],
        );
        localExcluded.add(fileRel);
      }
    }
    const rest = [];
    walkTree(programReal, target.rel, ctx, localExcluded, rest, target.rel);
    if (rest.length > 0) {
      rest.sort(cmp);
      addAsset("@prismshadow/penguin-hmr-assets", releaseVersion, rest);
    }
  }

  return { components: out, carriedStoreStatus: "present" };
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
        !/^penguin\/(?:node|data)(?:\/|$)/.test(clean),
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
    topFiles: new Set(),
    excluded: new Set(),
    reserved: new Set([RUNTIME_PKG, HOST_PKG, WEB_PKG]),
  };
  const hostPaths = [];
  const seenDirs = new Set();
  let packageManifestVersion;

  for (const d of readDirSorted(programReal)) {
    checkSegment(d.name, "PROGRAM_DIR");
    const abs = path.join(programReal, d.name);
    const st = fs.lstatSync(abs);
    if (d.name === "node" || d.name === ".git") {
      continue;
    } else if (TOP_DIRS.has(d.name)) {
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
      throw new Error(`unexpected top-level entry: penguin/${d.name}`);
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
    ...splitInstalledPlugins(programReal, ctx, hostPaths),
    ...splitStagedLibraries(programReal, ctx, hostPaths),
  ];
  const { components: carriedAssets, carriedStoreStatus } = splitCarriedAssets(
    programReal,
    releaseVersion,
    ctx,
    hostPaths,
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
  return { components, carriedStoreStatus };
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

const formatManifest = (releaseVersion, rows) =>
  `${[
    `penguin-harness\t1\t${releaseVersion}\t${TARGET}`,
    ...rows.map((r) => `${r.role}\t${r.name}\t${r.version}\t${r.integrity}`),
  ].join("\n")}\n`;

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
  const { components, carriedStoreStatus } = collectComponents(programDir, programReal, version);

  const blobDir = path.join(outDir, "blob", "v1");
  fs.mkdirSync(blobDir, { recursive: true });
  const packed = [];
  for (const comp of components) packed.push(await packBlob(comp, programReal, blobDir));

  const rows = [runtimeRow, ...packed];
  const { manifestPath, status } = await publishManifest(outDir, formatManifest(version, rows));
  return { version, target: TARGET, manifestPath, status, carriedStoreStatus, rows };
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
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
