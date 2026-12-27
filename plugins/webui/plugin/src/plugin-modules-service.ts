/**
 * Assembly of the plugin-modules service. The service's own logic is `plugin-modules.ts`;
 * this file is the shapes a server binds it with — the capabilities its fields take, as one
 * plain object — and the factory that writes them onto a fresh instance and runs its setup
 * (the kernel does not inject @Use on a hand-built instance). The server's provider
 * (@Module in packages/server) injects the capabilities with @Use, composes the user
 * channel lookup over its own channel hub and the user channel key, and calls the factory.
 */
import type { Users } from "@prismshadow/penguin-library-auth";
import type { Members, ProjectConfigStore, Projects } from "@prismshadow/penguin-library-project";
import type {
  PluginModulePreinstalls,
  PluginModuleRequests,
} from "@prismshadow/penguin-library-setting";
import type { PluginLibrary } from "@prismshadow/penguin-library-plugin/library-module";
import type {
  PluginChannels,
  PluginClock,
  PluginHmr,
  PluginLog,
  PluginProcessConfig,
  ReassemblyChange,
} from "@prismshadow/penguin-library-http/plugin-ports";
import type { PluginMachineId } from "./ports.js";
import { PluginModulesService } from "./plugin-modules.js";

export * from "./plugin-modules.js";

/** The plugin-modules service's capabilities, as one plain object. */
export interface PluginModulesServiceDeps {
  config: PluginProcessConfig;
  hmr: PluginHmr;
  apply: (change: ReassemblyChange) => Promise<boolean>;
  projectConfig: ProjectConfigStore;
  machineIdSource: PluginMachineId;
  library: PluginLibrary;
  ledger: PluginModuleRequests;
  /** Which Projects each preinstalled module was handled for (PRFC-0030). */
  preinstalls: PluginModulePreinstalls;
  projects: Projects;
  members: Members;
  users: Users;
  /** One user's live channel, by user id — the server composes this over its channel hub and the user channel key. */
  channels: PluginChannels;
  log: PluginLog;
  clock: PluginClock;
}

/** Builds the service: keeps `apply` private on the instance, writes the remaining ports, then runs setup. */
export function assemblePluginModulesService(deps: PluginModulesServiceDeps): PluginModulesService {
  const { apply, ...ports } = deps;
  const service: PluginModulesService = new PluginModulesService(apply);
  Object.assign(service, ports);
  service.setup();
  return service;
}
