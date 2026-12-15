/**
 * Discovery, build, and staging helpers for harness platform code plugins owned by `library/*`
 * packages (`library/<domain>/plugin/`).
 *
 * Unlike optional user-installable plugins under `plugins/*` (listed in `<prefix>/package.json`
 * `dependencies` so `discoverBuiltinPlugins` offers them to users), platform code plugins are
 * required inputs selected explicitly by host compositions. They are staged under the same
 * builtin prefix's `node_modules/<name>/` and recorded under `platformPlugins` in the prefix
 * manifest so optional user plugin discovery never confuses them with user plugins.
 *
 * Any `library/*` package adopts the same mechanism by shipping a `plugin/` directory with
 * `package.json`, `tsconfig.json`, `tsup.config.ts`, and `src/index.ts` (zero runtime
 * dependencies; bundled self-contained ESM + compiler-generated `ifaces.json`).
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Subdirectory under a published host's `dist/` holding required platform plugin packages (never `node_modules`). */
export const PLATFORM_PLUGIN_PAYLOAD_DIR = "platform-plugins";
/** Trusted manifest inside `PLATFORM_PLUGIN_PAYLOAD_DIR` naming staged `{ platformPlugins: { name: version } }`. */
export const PLATFORM_PLUGIN_PAYLOAD_MANIFEST = "manifest.json";

/** Every `library/<domain>/plugin` package with a code entry and zero runtime dependencies. */
export function platformPluginPackages(root) {
  const libDir = path.join(root, "library");
  if (!fs.existsSync(libDir)) return [];
  const out = [];
  for (const entry of fs.readdirSync(libDir).sort()) {
    const dir = path.join(libDir, entry, "plugin");
    const manifestFile = path.join(dir, "package.json");
    if (!fs.existsSync(manifestFile)) continue;
    const pkg = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
    if (pkg.main === undefined && pkg.exports === undefined) continue;
    const deps = Object.keys(pkg.dependencies ?? {});
    if (deps.length > 0) {
      throw new Error(
        `${pkg.name} declares runtime dependencies ${deps.join(", ")}: a platform code plugin must bundle its runtime code`,
      );
    }
    out.push({
      name: pkg.name,
      version: pkg.version,
      dir,
      files: Array.isArray(pkg.files) ? pkg.files : [],
    });
  }
  return out;
}

/**
 * Compiles a platform code plugin in `pluginDir`: generates `ifaces.json` with `penguin-kit` and
 * bundles self-contained ESM with `tsup`. Runs synchronously or asynchronously with local offline
 * binaries (no network or package-manager invocation required).
 */
export function buildPlatformPlugin(pluginDir, root, env = process.env) {
  const resolvedPlugin = path.resolve(pluginDir);
  const parentDir = path.dirname(resolvedPlugin);
  const kitScript = path.join(root, "scripts", "penguin-kit.mjs");
  const pkg = JSON.parse(fs.readFileSync(path.join(resolvedPlugin, "package.json"), "utf8"));
  const sources = Array.isArray(pkg.penguinPlugin?.sources)
    ? pkg.penguinPlugin.sources
    : ["src", "../src/repos"];

  const kitArgs = [kitScript, "build", "--project", "tsconfig.json"];
  for (const src of sources) kitArgs.push("--sources", src);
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

async function copyPlatformPluginArtifacts(plugin, target) {
  await fsp.rm(target, { recursive: true, force: true });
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
}

/** Copies built platform plugins into `<prefixDir>/node_modules/<name>/` and returns `{ name: version }`. */
export async function stagePlatformPlugins(prefixDir, plugins) {
  const staged = {};
  for (const plugin of plugins) {
    const target = path.join(prefixDir, "node_modules", ...plugin.name.split("/"));
    await copyPlatformPluginArtifacts(plugin, target);
    staged[plugin.name] = plugin.version;
  }
  return staged;
}

/**
 * Copies built platform plugins into a non-`node_modules` host-owned payload directory
 * (`<payloadDir>/<name>/` + `<payloadDir>/manifest.json`) so published npm packages retain every
 * plugin artifact (`package.json`, generated `ifaces.json`, and bundled ESM).
 */
export async function stagePlatformPluginPayload(payloadDir, plugins) {
  await fsp.rm(payloadDir, { recursive: true, force: true });
  await fsp.mkdir(payloadDir, { recursive: true });
  const staged = {};
  for (const plugin of plugins) {
    const target = path.join(payloadDir, ...plugin.name.split("/"));
    await copyPlatformPluginArtifacts(plugin, target);
    staged[plugin.name] = plugin.version;
  }
  await fsp.writeFile(
    path.join(payloadDir, PLATFORM_PLUGIN_PAYLOAD_MANIFEST),
    `${JSON.stringify({ platformPlugins: staged }, null, 2)}\n`,
    "utf8",
  );
  return staged;
}

const SCRIPT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const target = process.argv[2];
  if (!target) {
    console.error("Usage: node scripts/lib/platform-plugins.mjs <plugin-dir>");
    process.exit(2);
  }
  buildPlatformPlugin(path.resolve(target), SCRIPT_ROOT);
}
