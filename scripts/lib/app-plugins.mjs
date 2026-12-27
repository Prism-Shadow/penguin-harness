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
const SLIM_APP_PLUGIN_ENTRY = "dist/app-plugin.js";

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
    out.push({ name: pkg.name, version: pkg.version, dir, entry: SLIM_APP_PLUGIN_ENTRY });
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

/** Verifies every plugin in `plugins` has its built manifest, slim entry, and `ifaces.json` on disk. */
export function assertAppPluginsBuilt(plugins) {
  for (const plugin of plugins) {
    const entry = plugin.entry ?? SLIM_APP_PLUGIN_ENTRY;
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

/**
 * Verify the complete set before replacing the host's installed app plugins.
 * Stages strictly 3 deterministic files per library plugin (`package.json`, `ifaces.json`, and
 * single-file `dist/index.js` copied from `dist/app-plugin.js`) so runtime plugins carry zero
 * orphan chunks, advertise only the files they actually ship, and opt into the host-shared bridge.
 */
export async function stageAppPlugins(destDir, plugins) {
  assertAppPluginsBuilt(plugins);
  await fsp.rm(destDir, { recursive: true, force: true });
  await fsp.mkdir(destDir, { recursive: true });
  for (const plugin of plugins) {
    await stageAppPlugin(plugin.dir, path.join(destDir, ...plugin.name.split("/")), plugin.entry);
  }
  const container = appPluginsContainerManifest(plugins);
  const containerPath = path.join(destDir, "package.json");
  await fsp.writeFile(containerPath, `${JSON.stringify(container, null, 2)}\n`);
  await fsp.chmod(containerPath, 0o644);
  return container.dependencies;
}

/** Produce the same runtime artifact from a workspace build or an unpacked npm library.
 * Packages already shipped as runtime entries need no projection. Never mutate the input. */
export async function stageAppPlugin(dir, target, entryRel = SLIM_APP_PLUGIN_ENTRY) {
  if (!fs.existsSync(path.join(dir, entryRel))) return dir;
  await fsp.mkdir(path.join(target, "dist"), { recursive: true });
  const rawPkg = JSON.parse(await fsp.readFile(path.join(dir, "package.json"), "utf8"));
  // Slim staged plugins carry only their runtime module entry (`dist/index.js`) + `ifaces.json`
  // and resolve host-shared runtime specifiers via the host bridge. Strip workspace/private
  // dependency tables and unshipped subpath exports so staged manifests never advertise missing files.
  delete rawPkg.dependencies;
  delete rawPkg.devDependencies;
  delete rawPkg.optionalDependencies;
  delete rawPkg.peerDependencies;
  delete rawPkg.types;
  delete rawPkg.typesVersions;
  rawPkg.main = "./dist/index.js";
  rawPkg.exports = {
    ".": "./dist/index.js",
    "./package.json": "./package.json",
    "./ifaces.json": "./ifaces.json",
  };
  rawPkg.files = ["dist/index.js", "ifaces.json"];
  rawPkg.penguinHostShared = true;
  const manifestDest = path.join(target, "package.json");
  await fsp.writeFile(manifestDest, `${JSON.stringify(rawPkg, null, 2)}\n`);
  await fsp.chmod(manifestDest, 0o644);
  const ifacesDest = path.join(target, "ifaces.json");
  await fsp.copyFile(path.join(dir, "ifaces.json"), ifacesDest);
  await fsp.chmod(ifacesDest, 0o644);
  const entryDest = path.join(target, "dist", "index.js");
  await fsp.copyFile(path.join(dir, ...entryRel.split("/")), entryDest);
  await fsp.chmod(entryDest, 0o644);
  return target;
}
