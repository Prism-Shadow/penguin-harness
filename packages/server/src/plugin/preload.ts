import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import {
  inspectLibraryPackage,
  packageEntry,
  parsePackageJson,
  useInstalledPluginPrefix,
  useLibraryHost,
} from "@prismshadow/penguin-core";
import type { Resources } from "@prismshadow/penguin-core/kernel";
import {
  listInstalledHooks,
  listInstalledSkills,
  listInstalledWorkbenches,
  loadAgentState,
} from "@prismshadow/penguin-core/state";
import { HotResources } from "@prismshadow/penguin-hmr";
import { installedPackageDir, pluginsPrefix } from "@prismshadow/penguin-library-plugin/install";
import { loadRootPluginHost } from "@prismshadow/penguin-library-plugin/loader";
import { NpmPluginPackages } from "@prismshadow/penguin-library-plugin/packages";
import { readTarballPackageJson } from "@prismshadow/penguin-library-plugin/tarball";
import { vetPluginDirectory } from "@prismshadow/penguin-library-plugin/vet";
import {
  getCachedPluginWebState,
  resolvePluginBrowserEntry,
} from "@prismshadow/penguin-library-plugin/web-compile";
import { resolveServerConfig } from "../config.js";
import { registerPlatformHostSharedModules } from "../hmr/host-shared.js";
import { ensurePluginPlatformPorts } from "./platform-ports.js";

/** Cold start and local trials use the same platform bindings and installed package loader. */
export function preloadPlugins(root: string, resources: Resources, names: readonly string[]) {
  ensurePluginPlatformPorts();
  const hostSharedGen = registerPlatformHostSharedModules();
  if (names.length === 0) return undefined;
  return loadRootPluginHost(resources, root, names, undefined, { hostSharedGen });
}

/** Inspect the supplied archive in an empty Home, without starting a listener or a database. */
export async function tryPlugin(root: string, file: string): Promise<string> {
  const text = await readTarballPackageJson(file);
  if (!text) throw new Error("Missing package.json");
  const { name } = parsePackageJson(JSON.parse(text), file).manifest;
  // Before installation, any visible dependency tree belongs to the surrounding machine.
  const fromHome = createRequire(path.join(root, "package.json"));
  const paths = fromHome.resolve.paths(`${name}/package.json`) ?? [];
  const outside = paths.find(fs.existsSync);
  if (outside) throw new Error(`Use a temporary directory outside the reach of ${outside}`);
  // Install the author's bytes, not a repack or a link into their checkout.
  const { version } = await new NpmPluginPackages().installTarball(root, file, name);
  const prefix = pluginsPrefix(root);
  const dir = installedPackageDir(prefix, name);
  const resolved = packageEntry(dir);
  const entry = resolved ? path.relative(dir, resolved) : "package.json";
  const warnings: string[] = [];
  const admitted = vetPluginDirectory(dir, warnings);
  // A full library read includes the table warnings. Vet may have found no valid content left.
  const library = admitted.ok && admitted.library ? inspectLibraryPackage(dir) : undefined;
  const diagnostics = (library?.warnings ?? warnings).map((w) => `\nWarning: ${w}`).join("");
  if (!admitted.ok) throw new Error(`${entry}: ${admitted.reason}${diagnostics}`);
  const entries: string[] = [];
  if (library) {
    // The trial prefix is the entire library: a shipped namesake must not win ${PLUGIN_ROOT}.
    useLibraryHost(prefix);
    useInstalledPluginPrefix(prefix);
    const { projectId, agentId, systemConfig } = await loadAgentState({
      root,
      projectId: "trial",
      agentId: "reader",
      init: { preset: { plugins: [library.plugin] } },
    });
    // Report the fresh Agent's copies, not just what the archive declared.
    const [skills, hooks, installed] = await Promise.all([
      listInstalledSkills(root, projectId, agentId),
      listInstalledHooks(root, projectId, agentId),
      listInstalledWorkbenches(root, projectId, agentId),
    ]);
    for (const skill of skills) entries.push(`skills/${skill.name} (installed)`);
    for (const hook of hooks) entries.push(`hooks/${hook.name} (installed, not run)`);
    for (const server of systemConfig.tools?.mcpServers ?? []) {
      if (server.plugin === library.plugin.name)
        entries.push(`MCP ${server.name} (configured, not started)`);
    }
    for (const desk of library.contributions.workbenches) {
      // Only one preset in this fresh Agent. Update ownership can point to a successor.
      const receipt = installed.find((w) => w.name === desk.name);
      if (!receipt?.version) throw new Error(`${desk.path}: Workbench not installed${diagnostics}`);
      entries.push(`${desk.path}@${receipt.version} (installed, not launched)`);
    }
  }
  if (admitted.modules) {
    const host = await preloadPlugins(root, new HotResources(), [name]);
    if (!host) throw new Error(`No plugin host for ${name}`);
    const failure = host.skipped().get(name);
    if (failure !== undefined) throw new Error(`${entry}: ${failure}`);
    entries.push(`${entry} (loaded)`);

    const browser = resolvePluginBrowserEntry(dir);
    if (browser) {
      const { manifest } = await getCachedPluginWebState(
        host,
        { kind: "dir", dir: resolveServerConfig().webDist },
        path.join(root, "web-cache"),
      );
      const error = manifest.unsatisfied[0]?.error;
      if (error) throw new Error(`${browser}: ${error}`);
      if (!manifest.modules.length) {
        throw new Error(`${browser}: missing host Web types or import map (PENGUIN_WEB_DIST)`);
      }
      entries.push(`${browser} (compiled, not launched)`);
    }
  }
  if (admitted.library) entries.push("ifaces.json");
  if (!entries.length) entries.push("package.json (no runtime modules)");
  return `${name}@${version}: ${entries.join(", ")}${diagnostics}\n`;
}
