/**
 * The installed-plugins routes moved to the plugin domain package
 * (@prismshadow/penguin-library-plugin/routes/plugins-installed); this file keeps the platform
 * component that binds that package's port set to the server's capabilities, and re-exports the
 * moved vocabulary so the server's own import paths keep working.
 */
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { Config, Db, Hmr, Reassembly } from "../../hmr/capabilities.js";
import { pluginBases } from "../../plugin/loader.js";
import type { Machines } from "../../machines/service.js";
import { MachinesRepo } from "@prismshadow/penguin-library-machine/machine";
import type { PluginModules, PluginPackages } from "@prismshadow/penguin-library-plugin/mechanisms";
import {
  currentNpmRegistry,
  linkPluginDirectory,
} from "@prismshadow/penguin-library-plugin/install";
import { indexChannelLookup } from "@prismshadow/penguin-library-plugin/registry";
import { IndexSources } from "@prismshadow/penguin-library-plugin/index-config";
import { offlineArchives } from "@prismshadow/penguin-library-plugin/offline-archives";
import { pluginHostFrom } from "@prismshadow/penguin-library-plugin/host";
import { Access, ProjectConfigStore } from "@prismshadow/penguin-library-project";

import {
  installNamedOrChanneled,
  installedPluginRoutes,
} from "@prismshadow/penguin-library-plugin/routes/plugins-installed";
export {
  installNamedOrChanneled,
  installedPluginRoutes,
} from "@prismshadow/penguin-library-plugin/routes/plugins-installed";
export type {
  InstallProgress,
  InstallSource,
  InstallStage,
  InstalledPluginsDeps,
} from "@prismshadow/penguin-library-plugin/routes/plugins-installed";

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "InstalledPluginRoutes.routes",
        prefix: "/api/projects/:projectId/plugins/installed",
        auth: "user",
        // Ahead of the registry group, whose "/" would otherwise answer here.
        order: 60,
      },
    ],
  },
})
export class InstalledPluginRoutes {
  @Use() private readonly config!: Config;
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly sources!: IndexSources;
  @Use() private readonly reassembly!: Reassembly;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly access!: Access;
  @Use() private readonly machines!: Machines;
  @Use() private readonly db!: Db;
  @Use() private readonly packages!: PluginPackages;
  @Use() private readonly pluginModules!: PluginModules;
  @Bind("InstalledPluginRoutes.routes") routes!: Hono<AppEnv>;
  setup() {
    const hmr = this.hmr;
    const root = this.config.root;
    // Its own cache of the published index: read only when a pinned download is chosen.
    // The sources are the plugin-index settings group's document, read per lookup — a save
    // changes what the next install sees without a restart.
    const registries = resolveRegistries({
      indexUrl: () => this.sources.urls(),
      root,
      assetsDir: () => hmr.assetsDir(),
      bases: () => [...pluginBases(root), ...shippedBases(hmr.assetsDir())],
    });
    this.routes = installedPluginRoutes({
      root,
      machineId: new MachinesRepo(this.db as unknown as DatabaseSync).ownId(),
      assetsDir: () => hmr.assetsDir(),
      index: async () => (await mergeIndexes(registries)).entries,
      // Claimed per call rather than captured: the host belongs to the process, and a hot
      // swap hands the same one to the next platform.
      running: () => {
        const host = pluginHostFrom(hmr.resources);
        return {
          loaded: new Set(host.entries().keys()),
          skipped: host.skipped(),
          // A host registered by a generation older than this record has none to give.
          unsatisfied: typeof host.unsatisfied === "function" ? host.unsatisfied() : new Map(),
        };
      },
      projectConfig: this.projectConfig,
      access: this.access,
      apply: (change) => this.reassembly.reassemble(change),
      packages: this.packages,
      // The configured index sources' github channels, for a name npm has no answer for; looked
      // up only then, cached at the listing's cadence (indexChannelLookup). The sources are
      // read per lookup: the plugin-index settings group's document, changed without a restart.
      // One attempt per address, 10 s each: the install has already waited on npm, and a source
      // that does not answer must not hold the answer for the three tries a listing gives it.
      channelOf: indexChannelLookup(() => this.sources.urls(), { attempts: 1, timeoutMs: 10_000 }),
      // The plugin list rides the same trip the model config takes to a Project's machines.
      syncFleet: (projectId) => void this.machines.syncConfigEverywhere(projectId),
      // `penguin plugin link`: the npm prefix is this server's own disk, so a local directory
      // links straight into it.
      link: (dir, overwrite) => linkPluginDirectory(this.config.root, dir, overwrite),
      modules: (projectId, viewer) => this.pluginModules.status(projectId, viewer),
      // Read per install: a push moves the builtin prefix, and the archives with it.
      offline: () => offlineArchives(pluginBases(this.config.root, hmr.assetsDir())),
      registry: () => currentNpmRegistry(),
    });
  }
}
