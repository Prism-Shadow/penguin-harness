/**
 * The seeds a built-in plugin ships for a system app's data (PRFC-0036
 * `ProjectsModule.appSeeds`): the copy machinery moved to the setting domain library
 * (@prismshadow/penguin-library-plugin/app-seeds, services+routes restack S14). This file
 * keeps the @Component that holds this server's machine id, plugin bases and AppData — the
 * server-side half the moved group takes through its SeedTarget — and re-exports the moved
 * shapes for the server's own import paths.
 */
import type { DatabaseSync } from "node:sqlite";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import { MachinesRepo } from "@prismshadow/penguin-library-machine/machine";
import type { Config, Db, Hmr, Log } from "../hmr/capabilities.js";
import { pluginBases } from "@prismshadow/penguin-library-plugin/loader";
import type { AppData } from "@prismshadow/penguin-library-setting/app-data";
import { AppSeeds, copyAppSeeds } from "@prismshadow/penguin-library-plugin/app-seeds";

export {
  APP_SEEDS_SLOT,
  AppSeeds,
  copyAppSeeds,
  type AppSeedData,
  type AppSeedsSlots,
  type SeedTarget,
} from "@prismshadow/penguin-library-plugin/app-seeds";

@Component()
export class HostAppSeeds implements AppSeeds {
  @Use() private readonly config!: Config;
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly db!: Db;
  @Use() private readonly log!: Log;
  @Use() private readonly appData!: AppData;

  async seedProject(projectId: string): Promise<void> {
    const log = (line: string) => this.log.line(line);
    try {
      await copyAppSeeds({
        root: this.config.root,
        projectId,
        machineId: new MachinesRepo(this.db as unknown as DatabaseSync).ownId(),
        bases: pluginBases(this.config.root, this.hmr.assetsDir()),
        dataDirOf: async (app) => (await this.appData.dataPaths(projectId, app)).dataDir,
        log,
      });
    } catch (err) {
      // The Project exists by now: a seed it could not get is logged, never its creation's failure.
      log(`[app-seeds] ${projectId}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
