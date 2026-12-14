/**
 * The plugins after a restore (PRFC-0049 D7, step 11). A restore copies the plugin prefix
 * (`<root>/plugins/`) as the backup carried it: on the same system and architecture it is used
 * as it is. When either changed, a plugin built there may not run here (a native module), and
 * the report says `plugins.reinstall`: at the server's next start each listed plugin is
 * installed again through the plugin installer — a registry one by name and version, an
 * uploaded one from its package kept in `plugins/archives/` — in the background, never holding
 * up the boot. A plugin that cannot be installed again stays as it was, and is named in the
 * report (`plugins.failed`); `plugins.done` records that it was tried, so it is tried once.
 * When any plugin was installed again, the App re-assembles, so the new copy is the one loaded.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { readRestoreReport, type RestoreReport } from "@prismshadow/penguin-core";
import {
  installedPackageDir,
  pluginsPrefix,
  prefixDependencies,
  STAGING_DIR,
} from "@prismshadow/penguin-library-plugin/install";
import type { PluginPackages } from "@prismshadow/penguin-library-plugin/mechanisms";
import type { Errors } from "@prismshadow/penguin-library-observability";
import type { Log, Paths, Reassembly } from "../hmr/capabilities.js";
import { updateRestoreReport } from "./report-updates.js";

export interface RestoredPluginsDeps {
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
  deps: RestoredPluginsDeps,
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
  deps: RestoredPluginsDeps,
): Promise<{ reinstalled: string[]; failed: string[] } | null> {
  const key = path.resolve(deps.root);
  const inFlight = running.get(key);
  if (inFlight !== undefined) return inFlight.then(() => null);
  const run = reinstall(deps).finally(() => running.delete(key));
  running.set(key, run);
  return run;
}

async function reinstall(
  deps: RestoredPluginsDeps,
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
          `[restore] ${plugin.name} could not be installed again: ${err instanceof Error ? err.message : String(err)}`,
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

/** Starts the reinstall as the App comes up, in the background. */
@Component()
export class RestoredPlugins {
  @Use() private readonly paths!: Paths;
  @Use() private readonly packages!: PluginPackages;
  @Use() private readonly reassembly!: Reassembly;
  @Use() private readonly log!: Log;
  @Use() private readonly errors!: Errors;
  setup() {
    const reassembly = this.reassembly;
    void reinstallRestoredPlugins({
      root: this.paths.root,
      packages: this.packages,
      apply: () => reassembly.reassemble(),
      log: (line) => this.log.line(line),
    }).catch((err: unknown) => {
      this.errors.record({ source: "process", err, code: "restore_plugins_failed" });
    });
  }
}
