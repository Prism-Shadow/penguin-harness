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
 * Which plugins: preinstalled code plugins (PRFC-0030) and code plugins that also carry Agent
 * content, so a workspace server can enable their bundled modules from the market. Each is copied as npm would
 * publish it — its package.json and the entries its `files` names — from its own build, which has
 * to have run (the plugin's `build`; dev-prebuild.mjs and the e2e runner build first). They bundle
 * what they run, so nothing is installed beside them; a plugin that declares runtime dependencies
 * is staged by scripts/build-plugins.mjs only. An external built-in plugin
 * (scripts/lib/external-plugins.mjs) is taken from where pnpm installed it for packages/server.
 *
 *   node scripts/stage-dev-plugins.mjs      # writes packages/server/plugins/
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  APP_PLUGINS_DIR,
  assertAppPluginsBuilt,
  libraryPluginPackages,
  stageAppPlugins,
} from "./lib/app-plugins.mjs";
import { externalPins } from "./lib/external-plugins.mjs";
import { readPnpmLock } from "./lib/locked-prefix.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PLUGINS = path.join(ROOT, "plugins");
const PREFIX = path.join(ROOT, "packages", "server", "plugins");
/** The prefix's own manifest, as scripts/build-plugins.mjs writes it. */
const PREFIX_MANIFEST = { name: "penguin-builtin-plugins", private: true, version: "0.0.0" };

const core = await import(
  pathToFileURL(path.join(ROOT, "packages", "core", "dist", "index.js")).href
);

/** Where the shipped plugins are: this repository's own, then the external ones as installed. */
function pluginDirs() {
  const own = fs
    .readdirSync(PLUGINS)
    .sort()
    .map((entry) => path.join(PLUGINS, entry));
  const installed = path.join(ROOT, "packages", "server", "node_modules");
  const external = externalPins(ROOT, readPnpmLock(ROOT)).map(({ name }) =>
    path.join(installed, ...name.split("/")),
  );
  return [...own, ...external];
}

/** The code plugins this checkout stages under plugins/: `{ name, version, dir, files }`. */
const builtinIndexNames = new Set(
  JSON.parse(
    fs.readFileSync(path.join(ROOT, "library", "plugin", "src", "builtin-index.json"), "utf8"),
  ).map((e) => e.name),
);

function checkoutCodePlugins() {
  const out = [];
  for (const dir of pluginDirs()) {
    const manifestFile = path.join(dir, "package.json");
    if (!fs.existsSync(manifestFile)) continue;
    const pkg = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
    if (pkg.private === true) continue;
    if (pkg.main === undefined && pkg.exports === undefined) continue;
    if (Object.keys(pkg.dependencies ?? {}).length > 0) continue;
    const table = core.readPluginTable(dir);
    if (table === null) continue;
    const entryFile = core.packageEntry(dir);
    const preinstalled = core.libraryContributions(table, []).card?.preinstall === true;
    const inBuiltinIndex = builtinIndexNames.has(pkg.name);
    const required =
      preinstalled || (core.libraryParts(dir).modules && core.hasLibraryContributions(table));
    if (!required && !inBuiltinIndex) continue;
    if (entryFile === null || !fs.existsSync(entryFile)) {
      if (!required) continue;
      throw new Error(`${pkg.name} is not built (no ${entryFile ?? "entry"}): run its build first`);
    }
    out.push({ name: pkg.name, version: pkg.version, dir, files: pkg.files ?? [] });
  }
  return out;
}

const plugins = checkoutCodePlugins();
const appPlugins = libraryPluginPackages(ROOT);
assertAppPluginsBuilt(appPlugins);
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
if (appPlugins.length > 0) {
  await stageAppPlugins(path.join(PREFIX, APP_PLUGINS_DIR), appPlugins);
}
const dependencies = Object.fromEntries(plugins.map((p) => [p.name, p.version]));
const manifest = { ...PREFIX_MANIFEST, dependencies };
fs.writeFileSync(path.join(PREFIX, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(
  `[stage-dev-plugins] ${[...plugins, ...appPlugins].map((p) => p.name).join(", ") || "no plugins"} -> ${path.relative(ROOT, PREFIX)}`,
);
