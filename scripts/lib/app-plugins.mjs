/**
 * Build and staging helpers for ordinary plugin packages owned by `library/*`
 * (`library/<domain>/plugin/`).
 *
 * Each package builds its own self-contained ESM (`dist/index.js`) and generated `ifaces.json`
 * with zero runtime dependencies, and is staged under an `app-plugins/` directory carrying an
 * ordinary `package.json` (`dependencies`) beside `<pkg>/` directories — no nested `node_modules`
 * (so published npm tarballs keep every file intact) and separated from the optional-plugin
 * prefix manifest so `discoverBuiltinPlugins` does not offer app-root plugins as optional installs.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Directory holding shipped app-root plugins (`package.json` + `<pkg>/`, no nested `node_modules`). */
export const APP_PLUGINS_DIR = "app-plugins";

/** Single authoritative manifest declaring required app-root plugins for staging and runtime. */
export const APP_PLUGINS_MANIFEST = path.join(
  "packages",
  "server",
  "src",
  "app-plugins",
  "package.json",
);

/** Required app-root plugin package names declared in `APP_PLUGINS_MANIFEST`. */
export function declaredAppPluginNames(root) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, APP_PLUGINS_MANIFEST), "utf8"));
  return Object.keys(pkg.dependencies ?? {});
}

/** Required `library/<domain>/plugin` packages selected by `APP_PLUGINS_MANIFEST`, in declaration order. */
export function libraryPluginPackages(root) {
  const libDir = path.join(root, "library");
  const manifestPath = path.join(root, APP_PLUGINS_MANIFEST);
  if (!fs.existsSync(manifestPath)) return [];
  const byName = new Map();
  if (fs.existsSync(libDir)) {
    for (const entry of fs.readdirSync(libDir).sort()) {
      const dir = path.join(libDir, entry, "plugin");
      const manifestFile = path.join(dir, "package.json");
      if (!fs.existsSync(manifestFile)) continue;
      const pkg = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
      if (pkg.main === undefined && pkg.exports === undefined) continue;
      const deps = Object.keys(pkg.dependencies ?? {});
      if (deps.length > 0) {
        throw new Error(
          `${pkg.name} declares runtime dependencies ${deps.join(", ")}: a shipped library plugin must bundle its runtime code`,
        );
      }
      byName.set(pkg.name, {
        name: pkg.name,
        version: pkg.version,
        dir,
        files: Array.isArray(pkg.files) ? pkg.files : [],
      });
    }
  }
  return declaredAppPluginNames(root).map((name) => {
    const found = byName.get(name);
    if (found === undefined) {
      throw new Error(`Declared app plugin '${name}' was not found under library/*/plugin`);
    }
    return found;
  });
}

/** Compiles a `library/<domain>/plugin` package: `penguin-kit` (`ifaces.json`) + `tsup` (ESM). */
export function buildLibraryPlugin(pluginDir, root, env = process.env) {
  const resolvedPlugin = path.resolve(pluginDir);
  const parentDir = path.dirname(resolvedPlugin);
  const kitScript = path.join(root, "scripts", "penguin-kit.mjs");
  const pkg = JSON.parse(fs.readFileSync(path.join(resolvedPlugin, "package.json"), "utf8"));
  const sources = Array.isArray(pkg.penguinPlugin?.sources)
    ? pkg.penguinPlugin.sources
    : ["src", "../src/repos"];
  const excludes = Array.isArray(pkg.penguinPlugin?.exclude) ? pkg.penguinPlugin.exclude : [];
  const kitArgs = [kitScript, "build", "--project", "tsconfig.json"];
  for (const src of sources) kitArgs.push("--sources", src);
  for (const glob of excludes) kitArgs.push("--exclude", glob);
  kitArgs.push("--out", "ifaces.json");
  const kit = spawnSync(process.execPath, kitArgs, {
    cwd: resolvedPlugin,
    stdio: "inherit",
    env,
  });
  if (kit.status !== 0) {
    throw new Error(`penguin-kit build failed for ${pkg.name} (exit ${kit.status ?? 1})`);
  }

  const tsupBin = [
    path.join(parentDir, "node_modules", ".bin", "tsup"),
    path.join(root, "node_modules", ".bin", "tsup"),
    path.join(root, "packages", "server", "node_modules", ".bin", "tsup"),
  ].find((candidate) => fs.existsSync(candidate));
  if (!tsupBin) {
    throw new Error(`tsup binary not found for ${pkg.name}`);
  }
  const nodeBinDir = path.dirname(process.execPath);
  const currentPath = env.PATH ?? "";
  const childEnv = currentPath.split(path.delimiter).includes(nodeBinDir)
    ? env
    : { ...env, PATH: currentPath ? `${nodeBinDir}${path.delimiter}${currentPath}` : nodeBinDir };
  const bundle = spawnSync(tsupBin, [], {
    cwd: resolvedPlugin,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: childEnv,
  });
  if (bundle.status !== 0) {
    throw new Error(`tsup build failed for ${pkg.name} (exit ${bundle.status ?? 1})`);
  }
}

/**
 * Stages built library plugins into `destDir/<name>/` with an ordinary `destDir/package.json`
 * listing `{ private: true, dependencies: { name: version } }` and no nested `node_modules`.
 */
export async function stageAppPlugins(destDir, plugins) {
  await fsp.rm(destDir, { recursive: true, force: true });
  await fsp.mkdir(destDir, { recursive: true });
  const dependencies = {};
  for (const plugin of plugins) {
    const target = path.join(destDir, ...plugin.name.split("/"));
    await fsp.mkdir(target, { recursive: true });
    for (const rel of ["package.json", ...plugin.files]) {
      if (rel.split(/[\\/]/).includes("node_modules")) {
        throw new Error(`${plugin.name} files entry '${rel}' must not reference node_modules`);
      }
      const from = path.join(plugin.dir, rel);
      if (!fs.existsSync(from)) {
        throw new Error(
          `${plugin.name} is missing built artifact '${rel}' (${from}): run its build first`,
        );
      }
      await fsp.cp(from, path.join(target, rel), {
        recursive: true,
        filter: (entry) => path.basename(entry) !== "node_modules",
      });
    }
    dependencies[plugin.name] = plugin.version;
  }
  await fsp.writeFile(
    path.join(destDir, "package.json"),
    `${JSON.stringify({ private: true, dependencies }, null, 2)}\n`,
    "utf8",
  );
  return dependencies;
}

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) {
    console.error("Usage: node scripts/lib/app-plugins.mjs <plugin-dir>");
    process.exit(2);
  }
  buildLibraryPlugin(path.resolve(target), SCRIPT_ROOT);
}
