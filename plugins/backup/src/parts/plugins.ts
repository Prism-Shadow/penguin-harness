/**
 * The plugin-list part: which packages the server's plugin folder holds, at which version, from
 * which kind of source, and which Projects' plugin tables list each. A list only: the packages are
 * fetched again on restore (native modules differ per system), and an uploaded package or a
 * linked folder is named for the person to bring back.
 *
 * Restoring it has no route of its own. The plan names the host installs to make, one per Project
 * that listed the package in the backup, is here and does not list it now; the client makes them
 * through the host's own `POST /api/projects/:projectId/plugins/installed`, which vets the
 * package, lists it in that Project's table and applies it without a restart. A package no
 * Project listed (Skills alone) goes through any one Project when this server lacks it. Another
 * installed version is left as it is and reported.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { DataLayout, ProjectConfigStore, Projects } from "@prismshadow/penguin-server/plugin";
import type { BackedUpPlugin, BackupSummary, PlannedPlugin } from "../types.js";
import { PLUGINS_ENTRY } from "../format/format.js";
import type { TarGzWriter } from "../format/tar-write.js";

export interface PluginsPartDeps {
  layout: Pick<DataLayout, "pluginsDir">;
  projects: Pick<Projects, "listAll" | "findById">;
  projectConfig: Pick<ProjectConfigStore, "getPluginTables">;
}

/** A link npm fetches itself (a git repository or a tarball), as the plugin folder records it. */
const URL_SPEC = /^(?:git\+|https:|github:)/;

interface InstalledPackage {
  name: string;
  version: string;
  source: BackedUpPlugin["source"];
  url?: string;
}

/** The packages of the plugin folder (an npm prefix): name, installed version, and source. */
export async function installedPlugins(prefix: string): Promise<InstalledPackage[]> {
  let deps: Record<string, string>;
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(prefix, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
    };
    deps = manifest.dependencies ?? {};
  } catch {
    return [];
  }
  const out: InstalledPackage[] = [];
  for (const [name, spec] of Object.entries(deps).sort(([a], [b]) => a.localeCompare(b))) {
    let version = spec;
    try {
      const pkg = JSON.parse(
        await fs.readFile(path.join(prefix, "node_modules", name, "package.json"), "utf8"),
      ) as { version?: unknown };
      if (typeof pkg.version === "string") version = pkg.version;
    } catch {
      // Recorded but not installed: its recorded spec stands in.
    }
    if (spec.startsWith("file:")) out.push({ name, version, source: "archive" });
    else if (spec.startsWith("link:")) out.push({ name, version, source: "link" });
    else if (URL_SPEC.test(spec)) out.push({ name, version, source: "registry", url: spec });
    else out.push({ name, version, source: "registry" });
  }
  return out;
}

/** Whether a Project's plugin tables (the shared one or a machine's own) list `name`. */
async function lists(deps: PluginsPartDeps, projectId: string, name: string): Promise<boolean> {
  const tables = await deps.projectConfig.getPluginTables(projectId).catch(() => null);
  if (tables === null) return false;
  return name in tables.all || Object.values(tables.machines).some((table) => name in table);
}

export async function writePlugins(
  deps: PluginsPartDeps,
  tar: TarGzWriter,
  summary: BackupSummary,
): Promise<void> {
  const projectIds = deps.projects
    .listAll()
    .map((row) => row.projectId)
    .sort();
  const packages: BackedUpPlugin[] = [];
  for (const pkg of await installedPlugins(deps.layout.pluginsDir())) {
    const projects: string[] = [];
    for (const projectId of projectIds) {
      if (await lists(deps, projectId, pkg.name)) projects.push(projectId);
    }
    packages.push({ ...pkg, projects });
  }
  await tar.addJson(PLUGINS_ENTRY, { packages });
  summary.counts.plugins = packages.length;
}

/**
 * What each package would do here. `created` are the Projects an earlier part of the same restore
 * creates: they count as here, and list nothing yet.
 */
export async function planPlugins(
  deps: PluginsPartDeps,
  wanted: readonly BackedUpPlugin[],
  created: ReadonlySet<string>,
): Promise<PlannedPlugin[]> {
  const installed = new Map(
    (await installedPlugins(deps.layout.pluginsDir())).map((pkg) => [pkg.name, pkg]),
  );
  const indexed = (id: string) => deps.projects.findById(id) !== null;
  const here = (id: string) => indexed(id) || created.has(id);
  const anyProject = deps.projects.listAll()[0]?.projectId ?? [...created][0];
  const out: PlannedPlugin[] = [];
  for (const pkg of wanted) {
    const base = { name: pkg.name, version: pkg.version, installs: [] };
    const have = installed.get(pkg.name);
    if (have !== undefined && have.version !== pkg.version) {
      out.push({
        ...base,
        action: "skip",
        reason: "other_version",
        installedVersion: have.version,
      });
      continue;
    }
    if (pkg.source !== "registry" && have === undefined) {
      out.push({
        ...base,
        action: "skip",
        reason: pkg.source === "archive" ? "needs_file" : "linked",
      });
      continue;
    }
    if (pkg.source !== "registry") {
      out.push({ ...base, action: "skip", reason: "present" });
      continue;
    }
    const specifier = pkg.url ?? `${pkg.name}@${pkg.version}`;
    if (pkg.projects.length === 0) {
      if (have !== undefined) out.push({ ...base, action: "skip", reason: "present" });
      else if (anyProject === undefined) {
        out.push({ ...base, action: "skip", reason: "projects_missing" });
      } else {
        out.push({ ...base, action: "add", installs: [{ projectId: anyProject, specifier }] });
      }
      continue;
    }
    const existing = pkg.projects.filter(here);
    if (existing.length === 0) {
      out.push({ ...base, action: "skip", reason: "projects_missing" });
      continue;
    }
    const targets: string[] = [];
    for (const projectId of existing) {
      if (!indexed(projectId) || !(await lists(deps, projectId, pkg.name))) targets.push(projectId);
    }
    if (targets.length === 0) {
      out.push({ ...base, action: "skip", reason: "present" });
      continue;
    }
    out.push({
      ...base,
      action: "add",
      installs: targets.map((projectId) => ({ projectId, specifier })),
    });
  }
  return out;
}
