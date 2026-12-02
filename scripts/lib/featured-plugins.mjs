/**
 * Conditional staging & pruning of PRFC-0027 featured plugin backing packages for a specific
 * target desktop/CLI bundle.
 *
 * Reads every builtin plugin's `ifaces.json` (`byFeature` + `deps`) inside `<prefixDir>/node_modules/`
 * and evaluates each `dep.when` statically via `@prismshadow/penguin-core`'s PRFC-0027 feature
 * evaluator against the target's `HostEnvironment`:
 *   - Matching backing packages are staged from `sourcesDir` into `<prefixDir>/node_modules/`.
 *   - Non-matching backing packages (e.g. another arch/OS) are pruned so each desktop installer
 *     carries only its own platform's native backing packages.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Maps electron-builder's `(platform, arch)` to a PRFC-0027 `HostEnvironment`. */
export function desktopTargetEnv(platform, arch) {
  // electron-builder passes numeric Arch enum values (ia32=0, x64=1, armv7l=2, arm64=3)
  // or string names depending on caller.
  const archName =
    arch === 1 || arch === "x64"
      ? "x64"
      : arch === 3 || arch === "arm64"
        ? "arm64"
        : arch === 0 || arch === "ia32"
          ? "ia32"
          : String(arch);
  const plat = platform === "mac" ? "darwin" : platform === "win" ? "win32" : platform;
  return {
    platform: plat,
    arch: archName,
    libc: plat === "linux" ? "gnu" : null,
  };
}

function stripSpecVersion(specifier) {
  const at = specifier.startsWith("@")
    ? specifier.indexOf("@", specifier.indexOf("/") + 1)
    : specifier.indexOf("@");
  return at === -1 ? specifier : specifier.slice(0, at);
}

/** Lists installed package roots `{ name, dir }` directly under `<prefixDir>/node_modules/`. */
function listPrefixPackages(prefixDir) {
  const nm = path.join(prefixDir, "node_modules");
  if (!fs.existsSync(nm)) return [];
  const out = [];
  for (const entry of fs.readdirSync(nm).sort()) {
    if (entry.startsWith(".")) continue;
    const full = path.join(nm, entry);
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (!stat.isDirectory()) continue;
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

/**
 * Indexes available prebuilt backing packages under `sourcesDir` (either unpacked `<dir>/<name>/`
 * directories or `.tgz` tarballs at any depth under `sourcesDir`).
 */
async function indexSources(sourcesDir) {
  const dirs = new Map();
  const tarballs = new Map();
  if (!sourcesDir || !fs.existsSync(sourcesDir)) return { dirs, tarballs };

  const scan = async (dir) => {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        const manifest = path.join(full, "package.json");
        if (fs.existsSync(manifest)) {
          try {
            const pkg = JSON.parse(await fsp.readFile(manifest, "utf8"));
            if (typeof pkg.name === "string" && !dirs.has(pkg.name)) {
              dirs.set(pkg.name, { dir: full, version: pkg.version ?? "0.0.0" });
            }
          } catch {
            // Skip unreadable manifests.
          }
        } else {
          await scan(full);
        }
      } else if (e.isFile() && e.name.endsWith(".tgz")) {
        try {
          const raw = execFileSync("tar", ["-xOf", full, "package/package.json"], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
          });
          const pkg = JSON.parse(raw);
          if (typeof pkg.name === "string" && !tarballs.has(pkg.name)) {
            tarballs.set(pkg.name, { file: full, version: pkg.version ?? "0.0.0" });
          }
        } catch {
          // Ignore non-npm tarballs.
        }
      }
    }
  };
  await scan(sourcesDir);
  return { dirs, tarballs };
}

async function unpackTarballTo(tarball, destDir) {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-featured-unpack-"));
  try {
    execFileSync("tar", ["-xzf", tarball, "-C", tmp], { stdio: ["ignore", "pipe", "pipe"] });
    const unpacked = path.join(tmp, "package");
    if (!fs.existsSync(path.join(unpacked, "package.json"))) {
      throw new Error(`${tarball} did not contain package/package.json`);
    }
    await fsp.rm(destDir, { recursive: true, force: true });
    await fsp.mkdir(path.dirname(destDir), { recursive: true });
    await fsp.cp(unpacked, destDir, { recursive: true });
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
}

async function loadCore(coreOverride) {
  if (coreOverride) return coreOverride;
  const distEntry = path.join(REPO_ROOT, "packages", "core", "dist", "index.js");
  return import(pathToFileURL(distEntry).href);
}

/**
 * Evaluates every builtin plugin's PRFC-0027 conditional `deps` in `prefixDir` for `targetEnv`:
 * stages matching backing packages from `sourcesDir` (when available) and prunes non-matching ones.
 */
export async function stageFeaturedPluginsForTarget({
  prefixDir,
  targetEnv,
  sourcesDir = null,
  require = false,
  core: coreOverride,
  log = () => {},
}) {
  const core = await loadCore(coreOverride);
  const partition = core.createBuiltinPartitionEvaluator(targetEnv);

  const matched = new Set();
  const allConditional = new Set();

  for (const pkg of listPrefixPackages(prefixDir)) {
    const table = core.readPluginTable(pkg.dir);
    if (!table || !table.deps || table.deps.length === 0) continue;
    for (const dep of table.deps) {
      const depName = stripSpecVersion(dep.package);
      if (dep.when === undefined) {
        matched.add(depName);
        continue;
      }
      allConditional.add(depName);
      const ok = await core.evaluateFeatureExpr(core.parseFeatureExpr(dep.when), {
        enabledFeatures: new Set(),
        checkPartition: (ns, val) => partition.checkPartition(ns, val),
      });
      if (ok) matched.add(depName);
    }
  }

  const manifestPath = path.join(prefixDir, "package.json");
  const manifest = fs.existsSync(manifestPath)
    ? JSON.parse(await fsp.readFile(manifestPath, "utf8"))
    : { name: "penguin-builtin-plugins", private: true, version: "0.0.0", dependencies: {} };
  manifest.dependencies ??= {};

  const pruned = [];
  for (const depName of allConditional) {
    if (matched.has(depName)) continue;
    const dest = path.join(prefixDir, "node_modules", ...depName.split("/"));
    if (fs.existsSync(dest)) {
      await fsp.rm(dest, { recursive: true, force: true });
      pruned.push(depName);
    }
    if (Object.hasOwn(manifest.dependencies, depName)) {
      delete manifest.dependencies[depName];
    }
  }

  const sources = await indexSources(sourcesDir);
  const staged = [];
  const missing = [];

  for (const depName of [...matched].sort()) {
    const dest = path.join(prefixDir, "node_modules", ...depName.split("/"));
    const fromDir = sources.dirs.get(depName);
    const fromTgz = sources.tarballs.get(depName);
    if (fromDir) {
      await fsp.rm(dest, { recursive: true, force: true });
      await fsp.mkdir(path.dirname(dest), { recursive: true });
      await fsp.cp(fromDir.dir, dest, { recursive: true });
      manifest.dependencies[depName] = fromDir.version;
      staged.push(depName);
    } else if (fromTgz) {
      await unpackTarballTo(fromTgz.file, dest);
      manifest.dependencies[depName] = fromTgz.version;
      staged.push(depName);
    } else if (fs.existsSync(path.join(dest, "package.json"))) {
      const existing = JSON.parse(await fsp.readFile(path.join(dest, "package.json"), "utf8"));
      manifest.dependencies[depName] = existing.version ?? "0.0.0";
      staged.push(depName);
    } else {
      missing.push(depName);
    }
  }

  if (fs.existsSync(manifestPath) && (staged.length > 0 || pruned.length > 0)) {
    const sortedDeps = Object.fromEntries(
      Object.entries(manifest.dependencies).sort(([a], [b]) => a.localeCompare(b)),
    );
    manifest.dependencies = sortedDeps;
    await fsp.writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  }

  const triple =
    core.currentHostTargetTriple(targetEnv) ?? `${targetEnv.platform}-${targetEnv.arch}`;
  if (missing.length > 0) {
    const msg =
      `featured plugin backing package(s) missing for ${triple}: ${missing.join(", ")}` +
      (sourcesDir ? ` (searched ${sourcesDir})` : " (PENGUIN_FEATURED_PLUGINS_DIR not set)");
    if (require) {
      throw new Error(msg);
    }
    log(msg);
  }
  if (staged.length > 0 || pruned.length > 0) {
    log(
      `${triple}: staged [${staged.join(", ") || "none"}], pruned [${pruned.join(", ") || "none"}]`,
    );
  }
  return { matched: [...matched].sort(), staged, pruned, missing };
}
