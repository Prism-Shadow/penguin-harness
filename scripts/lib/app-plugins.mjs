/**
 * Selection and dev/release staging helpers for first-party workspace library packages that
 * contribute Penguin Modules via their standard ESM default export (`dist/index.js` +
 * `ifaces.json`), selected solely via `packages/server/package.json` and each package's generated
 * `ifaces.json` declaration (the same rule as `packages/core/src/plugin/kinds.ts`).
 *
 * Package compilation belongs to each package's own `build` script (`pnpm --dir <dir> build`),
 * and tarball packing belongs to stock `npm pack --json --pack-destination <outDir>`.
 */
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";

export const APP_PLUGINS_DIR = "app-plugins";
export const APP_PLUGINS_MANIFEST = path.join("packages", "server", "package.json");
export const REQUIRED_APP_PLUGINS_DEFINE = "__PENGUIN_REQUIRED_APP_PLUGINS__";

const LIBRARY_PREFIX = "@prismshadow/penguin-library-";
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Whether `dir/ifaces.json` declares Penguin Modules (matches `core/src/plugin/kinds.ts`). */
function declaresRuntimeModules(dir, { name, files }) {
  const shipsTable =
    files === undefined || files.includes("ifaces.json") || files.includes("./ifaces.json");
  if (!shipsTable) return false;
  const tablePath = path.join(dir, "ifaces.json");
  let raw;
  try {
    raw = fs.readFileSync(tablePath, "utf8");
  } catch (err) {
    if (err?.code !== "ENOENT") throw err;
    // The pack list promises an artifact; only its contents can declare modules.
    if (files === undefined) return false;
    throw new Error(
      `${name} is missing generated ifaces.json (${tablePath}): run pnpm --filter ${name} build first`,
    );
  }
  const table = JSON.parse(raw);
  const plugin = table?.plugin;
  const modules = Array.isArray(plugin?.modules) ? plugin.modules.length : 0;
  const replaces = Array.isArray(plugin?.replaces) ? plugin.replaces.length : 0;
  return modules + replaces > 0;
}

/** Direct first-party library workspace deps of `packages/server/package.json` declaring modules in `ifaces.json`. */
export function libraryPluginPackages(root) {
  const manifestPath = path.join(root, APP_PLUGINS_MANIFEST);
  if (!fs.existsSync(manifestPath)) return [];
  const serverPkg = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const deps = { ...serverPkg.dependencies, ...serverPkg.devDependencies };
  const out = [];
  for (const [name, spec] of Object.entries(deps)) {
    if (
      !name.startsWith(LIBRARY_PREFIX) ||
      typeof spec !== "string" ||
      !spec.startsWith("workspace:")
    ) {
      continue;
    }
    const slug = name.slice(LIBRARY_PREFIX.length);
    if (!slug || /[/\\]/.test(slug) || slug === "." || slug === "..") continue;
    const dir = path.join(root, "library", slug);
    const pkgFile = path.join(dir, "package.json");
    if (!fs.existsSync(pkgFile)) {
      throw new Error(`Direct library dependency '${name}' not found at ${dir}`);
    }
    const pkg = JSON.parse(fs.readFileSync(pkgFile, "utf8"));
    if (pkg.name !== name) throw new Error(`Expected ${name} at ${pkgFile}, found ${pkg.name}`);
    if (!declaresRuntimeModules(dir, pkg)) continue;
    out.push({ name: pkg.name, version: pkg.version, dir, entry: "dist/index.js" });
  }
  return out;
}

/** Required app-root plugin package names derived from `packages/server/package.json`. */
export function declaredAppPluginNames(root) {
  return libraryPluginPackages(root).map((pkg) => pkg.name);
}

/** Typed esbuild array-literal `define` for pushed platform bundles. */
export function buildAppPluginsDefine(root) {
  return { [REQUIRED_APP_PLUGINS_DEFINE]: JSON.stringify(declaredAppPluginNames(root)) };
}

/** Container `app-plugins/package.json` declaring exact library names and versions (no bodies). */
export function appPluginsContainerManifest(plugins) {
  const dependencies = Object.fromEntries(
    [...plugins].sort((a, b) => cmp(a.name, b.name)).map((p) => [p.name, p.version]),
  );
  return { private: true, dependencies };
}

/** Verifies every plugin in `plugins` has its built manifest, entry, and `ifaces.json` on disk. */
export function assertAppPluginsBuilt(plugins) {
  for (const plugin of plugins) {
    const entry = plugin.entry ?? "dist/index.js";
    for (const rel of ["package.json", entry, "ifaces.json"]) {
      if (rel.split(/[\\/]/).includes("node_modules")) {
        throw new Error(`${plugin.name} artifact '${rel}' must not reference node_modules`);
      }
      const from = path.join(plugin.dir, rel);
      if (!fs.existsSync(from)) {
        throw new Error(
          `${plugin.name} is missing built artifact '${rel}' (${from}): run pnpm --filter ${plugin.name} build first`,
        );
      }
    }
  }
}

/** Verify the complete set before replacing the host's installed app plugins. */
export async function stageAppPlugins(destDir, plugins) {
  assertAppPluginsBuilt(plugins);
  await fsp.rm(destDir, { recursive: true, force: true });
  await fsp.mkdir(destDir, { recursive: true });
  for (const plugin of plugins) {
    const target = path.join(destDir, ...plugin.name.split("/"));
    await fsp.mkdir(target, { recursive: true });
    const rawPkg = JSON.parse(await fsp.readFile(path.join(plugin.dir, "package.json"), "utf8"));
    // Bundled app-plugins carry their runtime code inside `dist/index.js`; omit workspace/private
    // dependency tables so installing them into `<root>/plugins/` never asks npm for `workspace:*`.
    delete rawPkg.dependencies;
    delete rawPkg.devDependencies;
    delete rawPkg.optionalDependencies;
    delete rawPkg.peerDependencies;
    await fsp.writeFile(path.join(target, "package.json"), `${JSON.stringify(rawPkg, null, 2)}\n`);
    await fsp.copyFile(path.join(plugin.dir, "ifaces.json"), path.join(target, "ifaces.json"));
    await fsp.cp(path.join(plugin.dir, "dist"), path.join(target, "dist"), {
      recursive: true,
      // Runtime plugins need JS only: omit sourcemaps, declaration files, and pack markers.
      filter: (src) =>
        !src.endsWith(".map") && !src.endsWith(".d.ts") && path.basename(src) !== ".npmignore",
    });
  }
  const container = appPluginsContainerManifest(plugins);
  await fsp.writeFile(
    path.join(destDir, "package.json"),
    `${JSON.stringify(container, null, 2)}\n`,
  );
  return container.dependencies;
}
