/**
 * The plugins after a restore (PRFC-0049 D7, step 11). A restore copies the plugin prefix
 * (`<root>/plugins/`) as the backup carried it: on the same system and architecture it is used
 * as it is. When either changed, a plugin built there may not run here (a native module), and
 * the report says `plugins.reinstall`: when the plugin's server module comes up, each listed
 * plugin is installed again through the host's plugin installer (`PluginPackages`) — a registry
 * one by name and version, an uploaded one from its package kept in `plugins/archives/` — in the
 * background, never holding up the boot. A plugin that cannot be installed again stays as it
 * was, and is named in the report (`plugins.failed`); `plugins.done` records that it was tried,
 * so it is tried once. When any plugin was installed again, the App re-assembles
 * (`Reassembly`), so the new copy is the one loaded.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { PluginPackages } from "@prismshadow/penguin-server/plugin";
import { readRestoreReport, type RestoreReport } from "../restore/report.js";
import { updateRestoreReport } from "./report-updates.js";

// The plugin prefix's layout, named as the plugin library names it (library/plugin/src/install.ts:
// `pluginsPrefix`, `STAGING_DIR`, `installedPackageDir`, `prefixDependencies`). Restated here, as
// archive/layout.ts does: importing that module would bundle the whole installer, and core's
// model clients with it, into the plugin's one server file.
const pluginsPrefix = (root: string): string => path.join(root, "plugins");
const STAGING_DIR = ".staging";
const installedPackageDir = (prefix: string, name: string): string =>
  path.join(prefix, "node_modules", ...name.split("/"));

/** The prefix manifest's `dependencies`: what the prefix records as installed, by name. */
async function prefixDependencies(prefix: string): Promise<Record<string, string>> {
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(prefix, "package.json"), "utf8")) as {
      dependencies?: Record<string, unknown>;
    };
    return Object.fromEntries(
      Object.entries(manifest.dependencies ?? {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

export interface ReinstallDeps {
  root: string;
  packages: Pick<PluginPackages, "install" | "installTarball">;
  /** Loads what was installed (the App's re-assembly). */
  apply: () => Promise<unknown>;
  log: (line: string) => void;
}

type ListedPlugin = RestoreReport["plugins"]["list"][number];

async function exists(p: string): Promise<boolean> {
  return (await fs.lstat(p).catch(() => null)) !== null;
}

/** Installs one listed plugin again, with what the backup carried moved aside meanwhile. */
async function reinstallOne(
  deps: ReinstallDeps,
  plugin: ListedPlugin,
  recorded: Readonly<Record<string, string>>,
  scratch: string,
): Promise<void> {
  const prefix = pluginsPrefix(deps.root);
  const installed = installedPackageDir(prefix, plugin.name);
  // Moved aside, not removed: the installer would otherwise find the package in place and
  // install nothing, and a failed install puts it back as it was.
  const aside = path.join(scratch, "aside", encodeURIComponent(plugin.name));
  const hadCopy = await exists(installed);
  if (hadCopy) {
    await fs.mkdir(path.dirname(aside), { recursive: true });
    await fs.rename(installed, aside);
  }
  try {
    if (plugin.source === "archive") {
      const spec = recorded[plugin.name];
      if (spec === undefined || !spec.startsWith("file:")) {
        throw new Error(`no package of ${plugin.name} is kept in plugins/archives/`);
      }
      const kept = path.resolve(prefix, spec.slice("file:".length));
      // The installer copies the package into archives/; a copy onto itself would empty it.
      const copy = path.join(scratch, "archives", path.basename(kept));
      await fs.mkdir(path.dirname(copy), { recursive: true });
      await fs.copyFile(kept, copy);
      await deps.packages.installTarball(deps.root, copy, plugin.name);
    } else {
      await deps.packages.install(deps.root, `${plugin.name}@${plugin.version}`);
    }
  } catch (err) {
    if (hadCopy && !(await exists(installed))) {
      await fs.mkdir(path.dirname(installed), { recursive: true });
      await fs.rename(aside, installed).catch(() => {});
    }
    throw err;
  }
}

/** One reinstall per data root at a time: a re-assembly meanwhile must not start another. */
const running = new Map<string, Promise<unknown>>();

/**
 * Reinstalls the plugins the last restore's report asks for, once; answers what was done, or
 * null when there was nothing to do (no report, nothing to reinstall, already tried).
 */
export function reinstallRestoredPlugins(
  deps: ReinstallDeps,
): Promise<{ reinstalled: string[]; failed: string[] } | null> {
  const key = path.resolve(deps.root);
  const inFlight = running.get(key);
  if (inFlight !== undefined) return inFlight.then(() => null);
  const run = reinstall(deps).finally(() => running.delete(key));
  running.set(key, run);
  return run;
}

async function reinstall(
  deps: ReinstallDeps,
): Promise<{ reinstalled: string[]; failed: string[] } | null> {
  const report = await readRestoreReport(deps.root);
  if (report === null || !report.plugins.reinstall || report.plugins.done === true) return null;
  const prefix = pluginsPrefix(deps.root);
  const recorded = await prefixDependencies(prefix);
  const scratch = path.join(prefix, STAGING_DIR, `restore-${randomUUID()}`);
  const reinstalled: string[] = [];
  const failed: string[] = [];
  try {
    for (const plugin of report.plugins.list) {
      try {
        await reinstallOne(deps, plugin, recorded, scratch);
        reinstalled.push(plugin.name);
      } catch (err) {
        failed.push(plugin.name);
        deps.log(
          `[backup] ${plugin.name} could not be installed again: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  } finally {
    await fs.rm(scratch, { recursive: true, force: true }).catch(() => {});
  }
  await updateRestoreReport(deps.root, (r) => {
    r.plugins.done = true;
    r.plugins.failed = failed;
  });
  if (reinstalled.length > 0) await deps.apply();
  return { reinstalled, failed };
}
