#!/usr/bin/env node
/**
 * Stages the builtin plugin prefix a server run from this checkout loads from:
 * `packages/server/plugins/`, the `<installation>/plugins` base of an entry under
 * `packages/server/{src,dist}/`, and the prefix every other checkout entry falls back to — the
 * CLI's source behind `pnpm penguin`, the dev-linked CLI (packages/server/src/plugin/
 * workspace-prefix.ts). The desktop build and a release stage theirs with
 * scripts/build-plugins.mjs; a checkout had none, so a preinstalled plugin's server module — the
 * agent browser's, in browser-automation — was missing from every server started here. `pnpm
 * build`, the dev prestep and the web e2e runner run it.
 *
 * Which plugins:
 * 1. Built-in plugins under `plugins/*`: preinstalled code plugins (PRFC-0030) and code plugins
 *    that also carry Agent content, so a workspace server can enable their bundled modules from
 *    the market.
 * 2. External `@penguinharness/*` code plugins installed in
 *    `packages/server/node_modules/@penguinharness/*` (that are not already staged from `plugins/*`).
 * 3. Local external plugin directories listed in the optional `PENGUIN_DEV_PLUGINS` environment
 *    variable (separated by `path.delimiter`), overriding any earlier entry with the same package
 *    name.
 *
 * Each is copied as npm would publish it — its package.json and the entries its `files` names —
 * from its own build, which has to have run (the plugin's `build`; dev-prebuild.mjs and the e2e
 * runner build first). They bundle what they run, so nothing is installed beside them; a built-in
 * plugin that declares runtime dependencies is staged by scripts/build-plugins.mjs only.
 *
 *   node scripts/stage-dev-plugins.mjs      # writes packages/server/plugins/
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PLUGINS = path.join(ROOT, "plugins");
const SERVER_SCOPE_DIR = path.join(ROOT, "packages", "server", "node_modules", "@penguinharness");
const PREFIX = path.join(ROOT, "packages", "server", "plugins");
/** The prefix's own manifest, as scripts/build-plugins.mjs writes it. */
const PREFIX_MANIFEST = { name: "penguin-builtin-plugins", private: true, version: "0.0.0" };

const core = await import(
  pathToFileURL(path.join(ROOT, "packages", "core", "dist", "index.js")).href
);

const builtinIndexNames = new Set(
  JSON.parse(
    fs.readFileSync(path.join(ROOT, "library", "plugin", "src", "builtin-index.json"), "utf8"),
  ).map((e) => e.name),
);

/** Whether package.json declares a root entry (`main` or `exports["."]`) for a server code plugin. */
function hasRootEntry(pkg) {
  if (typeof pkg.main === "string" && pkg.main.length > 0) return true;
  if (typeof pkg.exports === "string" && pkg.exports.length > 0) return true;
  if (pkg.exports !== null && typeof pkg.exports === "object" && !Array.isArray(pkg.exports)) {
    return Object.hasOwn(pkg.exports, ".");
  }
  return false;
}

/** Inspects a single plugin directory; returns a stageable descriptor or null to skip. */
function inspectPluginDir(dir, { external = false } = {}) {
  const manifestFile = path.join(dir, "package.json");
  if (!fs.existsSync(manifestFile)) return null;
  const pkg = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  if (typeof pkg.name !== "string" || pkg.name.length === 0) return null;
  if (!external && pkg.private === true) return null;
  if (external ? !hasRootEntry(pkg) : pkg.main === undefined && pkg.exports === undefined) {
    return null;
  }
  if (!external && Object.keys(pkg.dependencies ?? {}).length > 0) return null;
  const table = core.readPluginTable(dir);
  if (table === null) return null;
  const entryFile = core.packageEntry(dir);
  const preinstalled = core.libraryContributions(table, []).card?.preinstall === true;
  const hasServerModules = table.plugin.modules.length + table.plugin.replaces.length > 0;
  let required = true;
  if (external) {
    if (!hasServerModules) return null;
  } else {
    const inBuiltinIndex = builtinIndexNames.has(pkg.name);
    required =
      preinstalled || (core.libraryParts(dir).modules && core.hasLibraryContributions(table));
    if (!required && !inBuiltinIndex) return null;
  }
  if (entryFile === null || !fs.existsSync(entryFile)) {
    if (!required) return null;
    throw new Error(`${pkg.name} is not built (no ${entryFile ?? "entry"}): run its build first`);
  }
  const files = Array.isArray(pkg.files) ? [...pkg.files] : [];
  if (!files.includes(core.IFACES_FILE) && fs.existsSync(path.join(dir, core.IFACES_FILE))) {
    files.push(core.IFACES_FILE);
  }
  return { name: pkg.name, version: pkg.version, dir, files };
}

/** Parses the optional `PENGUIN_DEV_PLUGINS` env var into resolved plugin directories. */
function devPluginDirs(envValue = process.env.PENGUIN_DEV_PLUGINS) {
  if (typeof envValue !== "string" || envValue.trim() === "") return [];
  return envValue
    .split(path.delimiter)
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
    .map((entry) => path.resolve(entry));
}

/** All code plugins staged for a dev checkout: built-ins, installed external `@penguinharness/*`, and `PENGUIN_DEV_PLUGINS`. */
function checkoutCodePlugins() {
  const byName = new Map();
  const builtinNames = new Set();

  if (fs.existsSync(PLUGINS)) {
    for (const entry of fs.readdirSync(PLUGINS).sort()) {
      const dir = path.join(PLUGINS, entry);
      const manifestFile = path.join(dir, "package.json");
      if (fs.existsSync(manifestFile)) {
        const pkg = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
        if (typeof pkg.name === "string" && pkg.name.length > 0) builtinNames.add(pkg.name);
      }
      const candidate = inspectPluginDir(dir, { external: false });
      if (candidate !== null) byName.set(candidate.name, candidate);
    }
  }

  if (fs.existsSync(SERVER_SCOPE_DIR)) {
    for (const entry of fs.readdirSync(SERVER_SCOPE_DIR).sort()) {
      const dir = path.join(SERVER_SCOPE_DIR, entry);
      let resolvedDir;
      try {
        resolvedDir = fs.realpathSync(dir);
      } catch {
        continue;
      }
      const candidate = inspectPluginDir(resolvedDir, { external: true });
      if (
        candidate !== null &&
        !builtinNames.has(candidate.name) &&
        !byName.has(candidate.name)
      ) {
        byName.set(candidate.name, candidate);
      }
    }
  }

  for (const dir of devPluginDirs()) {
    if (!fs.existsSync(dir)) {
      throw new Error(`PENGUIN_DEV_PLUGINS directory does not exist: ${dir}`);
    }
    const candidate = inspectPluginDir(dir, { external: true });
    if (candidate !== null) {
      byName.set(candidate.name, candidate);
    }
  }

  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

const plugins = checkoutCodePlugins();
fs.rmSync(PREFIX, { recursive: true, force: true });
fs.mkdirSync(PREFIX, { recursive: true });
for (const plugin of plugins) {
  const target = path.join(PREFIX, "node_modules", ...plugin.name.split("/"));
  fs.mkdirSync(target, { recursive: true });
  for (const rel of ["package.json", ...plugin.files]) {
    const from = path.join(plugin.dir, rel);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(target, rel), { recursive: true });
  }
  // If a developer built a local native addon (e.g. `pnpm --filter @penguinharness/agent-state-gix
  // build:native`), carry `native/index.node` into the dev prefix so the staged facade can load it.
  const localAddon = path.join(plugin.dir, "native", "index.node");
  if (fs.existsSync(localAddon)) {
    fs.mkdirSync(path.join(target, "native"), { recursive: true });
    fs.copyFileSync(localAddon, path.join(target, "native", "index.node"));
  }
}
const dependencies = Object.fromEntries(plugins.map((p) => [p.name, p.version]));
fs.writeFileSync(
  path.join(PREFIX, "package.json"),
  `${JSON.stringify({ ...PREFIX_MANIFEST, dependencies }, null, 2)}\n`,
);
console.log(
  `[stage-dev-plugins] ${plugins.map((p) => p.name).join(", ") || "no plugins"} -> ${path.relative(ROOT, PREFIX)}`,
);
