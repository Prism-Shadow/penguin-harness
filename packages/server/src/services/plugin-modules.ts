/**
 * The plugin-modules service moved to the plugin library package
 * (@prismshadow/penguin-library-plugin/plugin-modules-service, services+http+cli restack) — it
 * speaks library vocabulary and structural ports. This file keeps the assembly: the Provider
 * binds the service's ports (the kernel does not inject @Use on a hand-built instance),
 * composes the user channel lookup over the server's channel hub and the user channel key,
 * and re-exports the moved shapes for the server's own import paths.
 */
import { Bind, Component, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import {
  type ScopeLifecycleParticipant,
  scopeContainerOf,
} from "@prismshadow/penguin-library-scope";
import type { Clock, DataRoot, Db, EventHub, Hmr, Log, ReassemblyChange } from "../hmr/capabilities.js";
import { userChannelKey } from "../http/user-channel.js";
import { assemblePluginModulesService } from "@prismshadow/penguin-library-plugin/plugin-modules-service";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin-host/library-module";
import type { PluginModules } from "@prismshadow/penguin-library-plugin-host/mechanisms";
import type { PluginModulePreinstalls } from "@prismshadow/penguin-library-plugin/plugin-module-preinstalls";
import type { PluginModuleRequests } from "@prismshadow/penguin-library-plugin/plugin-module-requests";
import type { Members, ProjectConfigStore, Projects } from "@prismshadow/penguin-library-project";
import type { Users } from "@prismshadow/penguin-library-auth";

export * from "@prismshadow/penguin-library-plugin/plugin-modules-service";

/** The plugin-modules assembly: binds the service's ports by hand, then runs its setup. */
@Module({ name: "PluginModulesService" })
export class PluginModulesServiceProvider {
  readonly #apply: (change: ReassemblyChange) => Promise<boolean>;

  constructor(apply: (change: ReassemblyChange) => Promise<boolean>) {
    this.#apply = apply;
  }

  @Use() private readonly dataRoot!: DataRoot;
  @Use() private readonly hmr!: Hmr;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly db!: Db;
  @Use() private readonly library!: PluginLibrary;
  @Use() private readonly ledger!: PluginModuleRequests;
  @Use() private readonly preinstalls!: PluginModulePreinstalls;
  @Use() private readonly projects!: Projects;
  @Use() private readonly members!: Members;
  @Use() private readonly users!: Users;
  @Use() private readonly events!: EventHub;
  @Use() private readonly log!: Log;
  @Use() private readonly clock!: Clock;
  @Provide() pluginModules!: PluginModules;

  setup() {
    const events = this.events;
    this.pluginModules = assemblePluginModulesService({
      config: this.dataRoot,
      hmr: this.hmr,
      apply: this.#apply,
      projectConfig: this.projectConfig,
      db: this.db,
      library: this.library,
      ledger: this.ledger,
      preinstalls: this.preinstalls,
      projects: this.projects,
      members: this.members,
      users: this.users,
      channels: {
        peekUser: (userId: string) => ({
          publish: (data: unknown, event?: string) =>
            events.publish(userChannelKey(userId), data, event),
        }),
      },
      log: this.log,
      clock: this.clock,
    });
  }
}

/** Lists preinstalled built-in modules for a newly created or adopted Project scope. */
@Component({
  name: "PluginModulesScopeParticipant",
  contributes: {
    "ScopeModule.lifecycle": [{ id: "plugin.preinstall", label: "plugin preinstall" }],
  },
})
export class PluginModulesScopeParticipant {
  @Use() private readonly pluginModules!: PluginModules;
  @Use() private readonly db!: Db;
  @Bind("plugin.preinstall") participant!: ScopeLifecycleParticipant;

  setup() {
    this.participant = {
      onScopeCreated: async (scope) => {
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) await this.pluginModules.preinstall(projectId);
      },
      onScopeDeleting: (scope) => {
        const projectId = scopeContainerOf(scope, "project")?.id;
        if (projectId !== undefined) {
          this.db
            .prepare("UPDATE plugin_module_requests SET project_id = NULL WHERE project_id = ?")
            .run(projectId);
        }
      },
    };
  }
}
