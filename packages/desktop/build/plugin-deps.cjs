/**
 * electron-builder afterPack hook: evaluates every built-in plugin's PRFC-0027 conditional
 * `ifaces.json#deps` for this desktop bundle's `(platform, arch)`, pruning other targets and
 * unpacking matching target tarballs from `PENGUIN_PLUGIN_TARBALLS` via the shared
 * `scripts/lib/external-plugins.mjs` `unpackPackage` helper.
 */
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const { createRequire } = require("node:module");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const REPO_ROOT = path.resolve(__dirname, "..", "..", "..");
const semver = createRequire(path.join(REPO_ROOT, "packages/core/package.json"))("semver");

function desktopTargetEnv(platform, arch) {
  const archName =
    arch === 1 || arch === "x64"
      ? "x64"
      : arch === 3 || arch === "arm64"
        ? "arm64"
        : arch === 0 || arch === "ia32"
          ? "ia32"
          : String(arch);
  const plat = platform === "mac" ? "darwin" : platform === "win" ? "win32" : platform;
  return { platform: plat, arch: archName, libc: plat === "linux" ? "gnu" : null };
}

function satisfiesConstraint(candidateVersion, constraint) {
  if (typeof candidateVersion !== "string" || !semver.valid(candidateVersion)) return false;
  if (constraint.op === "=") return candidateVersion === constraint.version;
  const cmp = semver.compare(candidateVersion, constraint.version);
  return constraint.op === ">=" ? cmp >= 0 : cmp > 0;
}

function tarballPrefix(name) {
  return `${name.replace(/^@/, "").replace(/\//g, "-")}-`;
}

/** Finds the highest-version tarball in `tarballsDir` matching `(name, constraint)`. */
function findMatchingTarball(tarballsDir, name, constraint, tarballName) {
  if (!tarballsDir || !fs.existsSync(tarballsDir)) return null;
  if (constraint.op === "=") {
    const exact = path.resolve(tarballsDir, tarballName({ name, version: constraint.version }));
    return fs.existsSync(exact) ? exact : null;
  }
  const prefix = tarballPrefix(name);
  const candidates = [];
  for (const file of fs.readdirSync(tarballsDir)) {
    if (!file.startsWith(prefix) || !file.endsWith(".tgz")) continue;
    const version = file.slice(prefix.length, -".tgz".length);
    if (satisfiesConstraint(version, constraint)) {
      candidates.push({ version, file: path.resolve(tarballsDir, file) });
    }
  }
  candidates.sort((a, b) => semver.compare(b.version, a.version));
  return candidates[0]?.file ?? null;
}

/** Validates an unpacked backing package directory against `(name, constraint)`. */
async function validateBackingDir(dest, name, constraint) {
  const manifestPath = path.join(dest, "package.json");
  if (!fs.existsSync(manifestPath)) {
    return `${dest}: missing package.json`;
  }
  let manifest;
  try {
    manifest = JSON.parse(await fsp.readFile(manifestPath, "utf8"));
  } catch (err) {
    return `${dest}: unreadable package.json (${err instanceof Error ? err.message : String(err)})`;
  }
  if (manifest?.name !== name) {
    return `${dest}: package.json name ${JSON.stringify(manifest?.name)} does not match ${name}`;
  }
  if (!satisfiesConstraint(manifest?.version, constraint)) {
    return `${dest}: version ${JSON.stringify(manifest?.version)} does not satisfy ${constraint.op}${constraint.version}`;
  }
  if (manifest.main === "./index.node" && !fs.existsSync(path.join(dest, "index.node"))) {
    return `${dest}: declares main "./index.node" but index.node is missing`;
  }
  return null;
}

function listPrefixPackages(prefixDir) {
  const nm = path.join(prefixDir, "node_modules");
  if (!fs.existsSync(nm)) return [];
  const out = [];
  for (const entry of fs.readdirSync(nm).sort()) {
    if (entry.startsWith(".")) continue;
    const full = path.join(nm, entry);
    if (!fs.statSync(full).isDirectory()) continue;
    if (entry.startsWith("@")) {
      for (const child of fs.readdirSync(full).sort()) {
        const sub = path.join(full, child);
        if (fs.existsSync(path.join(sub, "package.json"))) {
          out.push({ name: `${entry}/${child}`, dir: sub });
        }
      }
    } else if (fs.existsSync(path.join(full, "package.json"))) {
      out.push({ name: entry, dir: full });
    }
  }
  return out;
}

async function syncTargetPluginDeps({
  prefixDir,
  targetEnv,
  tarballsDir = null,
  core: coreOverride,
  log = () => {},
}) {
  const core =
    coreOverride ??
    (await import(pathToFileURL(path.join(REPO_ROOT, "packages/core/dist/index.js")).href));
  const { tarballName, unpackPackage } = await import(
    pathToFileURL(path.join(REPO_ROOT, "scripts/lib/external-plugins.mjs")).href
  );
  const partition = core.createBuiltinPartitionEvaluator(targetEnv);

  const matched = new Map();
  const allConditional = new Set();

  for (const pkg of listPrefixPackages(prefixDir)) {
    const table = core.readPluginTable(pkg.dir);
    if (!table?.deps?.length) continue;
    for (const dep of table.deps) {
      const constraint = core.parseDepVersionConstraint(dep.version);
      if (constraint === null) {
        throw new Error(
          `${pkg.name}: dep ${dep.package} has invalid version constraint ${JSON.stringify(dep.version)}`,
        );
      }
      if (dep.when === undefined) {
        matched.set(dep.package, constraint);
        continue;
      }
      allConditional.add(dep.package);
      const ok = await core.evaluateFeatureExpr(core.parseFeatureExpr(dep.when), {
        enabledFeatures: new Set(),
        checkPartition: (ns, val) => partition.checkPartition(ns, val),
      });
      if (ok) matched.set(dep.package, constraint);
    }
  }

  const manifestPath = path.join(prefixDir, "package.json");
  let manifestDirty = false;
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(await fsp.readFile(manifestPath, "utf8"))
    : null;

  const pruned = [];
  for (const name of allConditional) {
    if (matched.has(name)) continue;
    const dest = path.join(prefixDir, "node_modules", ...name.split("/"));
    if (fs.existsSync(dest)) {
      await fsp.rm(dest, { recursive: true, force: true });
      pruned.push(name);
    }
    if (manifest?.dependencies && Object.hasOwn(manifest.dependencies, name)) {
      delete manifest.dependencies[name];
      manifestDirty = true;
    }
  }

  const staged = [];
  const missing = [];
  for (const [name, constraint] of [...matched.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const dest = path.join(prefixDir, "node_modules", ...name.split("/"));
    const tgz = findMatchingTarball(tarballsDir, name, constraint, tarballName);
    if (tgz) {
      await fsp.rm(dest, { recursive: true, force: true });
      await unpackPackage(tgz, dest);
      const fault = await validateBackingDir(dest, name, constraint);
      if (fault !== null) {
        await fsp.rm(dest, { recursive: true, force: true });
        throw new Error(`invalid plugin target dep tarball ${path.basename(tgz)}: ${fault}`);
      }
      staged.push(name);
    } else if (fs.existsSync(path.join(dest, "package.json"))) {
      const fault = await validateBackingDir(dest, name, constraint);
      if (fault !== null) {
        throw new Error(`pre-staged plugin target dep ${name} is invalid: ${fault}`);
      }
      staged.push(name);
    } else {
      const want =
        constraint.op === "="
          ? tarballName({ name, version: constraint.version })
          : `${name}@${constraint.op}${constraint.version}`;
      missing.push(want);
    }
  }

  if (manifest && manifestDirty) {
    manifest.dependencies = Object.fromEntries(
      Object.entries(manifest.dependencies).sort(([a], [b]) => a.localeCompare(b)),
    );
    await fsp.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  const triple =
    core.currentHostTargetTriple(targetEnv) ?? `${targetEnv.platform}-${targetEnv.arch}`;
  if (missing.length > 0) {
    const msg =
      `plugin target dep tarball(s) missing for ${triple}: ${missing.join(", ")}` +
      (tarballsDir ? ` in ${path.resolve(tarballsDir)}` : " (PENGUIN_PLUGIN_TARBALLS not set)");
    if (tarballsDir) throw new Error(msg);
    log(msg);
  }
  if (staged.length > 0 || pruned.length > 0) {
    log(
      `${triple}: staged [${staged.join(", ") || "none"}], pruned [${pruned.join(", ") || "none"}]`,
    );
  }
  return { matched: [...matched.keys()].sort(), staged, pruned, missing };
}

function resolveAppDir(context) {
  if (context.electronPlatformName === "darwin") {
    const appName = context.packager.appInfo.productFilename;
    return path.join(context.appOutDir, `${appName}.app`, "Contents", "Resources", "app");
  }
  return path.join(context.appOutDir, "resources", "app");
}

async function syncDesktopPluginDeps(context) {
  const prefixDir = path.join(resolveAppDir(context), "plugins");
  if (!fs.existsSync(prefixDir)) return;
  await syncTargetPluginDeps({
    prefixDir,
    targetEnv: desktopTargetEnv(context.electronPlatformName, context.arch),
    tarballsDir: process.env.PENGUIN_PLUGIN_TARBALLS || null,
    log: (line) => console.log(`[plugin-deps] ${line}`),
  });
}

syncDesktopPluginDeps.desktopTargetEnv = desktopTargetEnv;
syncDesktopPluginDeps.syncTargetPluginDeps = syncTargetPluginDeps;
module.exports = syncDesktopPluginDeps;
