/**
 * The plugin domain's port vocabulary moved to the http domain package
 * (`@prismshadow/penguin-library-http/plugin-ports`, workbenches restack S19) — the
 * TypeScript loader and the interface checker it carried read only node and core, and the
 * workbench domain library needs them without reaching into this package. Re-exported here
 * unchanged so the package's own import sites and the `./ports` export keep one place,
 * alongside the route-level agent/session ports.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";

export {
  bindOwnTableListing,
  bindPluginPlatformPorts,
  ownTableListing,
  pluginPlatformPorts,
  PluginChannel,
  PluginChannels,
  PluginHmr,
  PluginProcessConfig,
} from "@prismshadow/penguin-library-http/plugin-ports";
export type {
  OwnTableListingPort,
  PluginPlatformPorts,
  PluginUninstallWorkbenches,
  ReassemblyChange,
} from "@prismshadow/penguin-library-http/plugin-ports";

/** This server's machine identity (the server's `MachinesRepo` satisfies it structurally): the id minted on the data root's first boot, stable ever after. `plugin-modules` writes its own `[plugins.<machineId>]` table with it — the server owns where the id lives, the plugin domain only reads it through this face. */
@Interface()
export abstract class PluginMachineId {
  abstract ownId(): string;
}

/**
 * Minimal key-value settings store for plugin configuration persistence (the server's
 * `Settings` capability satisfies it structurally via `PluginSettingsStoreAdapter`).
 */
@Interface()
export abstract class PluginSettingsStore {
  abstract get(key: string): string | null;
  abstract set(key: string, value: string): void;
}

/**
 * An Agent's config service, as far as the plugin domain's routes read it: that an Agent
 * exists, and the Skills template's placeholder write (the server's `AgentConfig` satisfies
 * this structurally).
 */
@Interface()
export abstract class PluginAgentConfig {
  abstract requireExists(projectId: string, agentId: string): Promise<void>;
  abstract insertTemplatePlaceholder(
    projectId: string,
    agentId: string,
    feature: "vault" | "skills" | "schedules",
  ): Promise<{ config: { skills: unknown } }>;
}

/**
 * The session manager, as far as the plugin domain's routes read it: an install or an
 * uninstall rebuilds the Agent's cached runtimes, so a conversation that is running reads
 * the change from its next Task (the server's `Sessions` satisfies this structurally).
 */
@Interface()
export abstract class PluginSessions {
  abstract invalidateAgentRuntimes(projectId: string, agentId: string): void;
}

/** Minimal session-driver lookup for `session-driver` CLI plugin commands (satisfied structurally by `SessionDrivers`). */
export interface PluginSessionDrivers {
  runDriverOf(sessionId: string): string | null;
}

/** Minimal session lookup for CLI plugin command execution (satisfied structurally by `SessionIndex`). */
export interface PluginSessionIndex {
  findById(sessionId: string): { projectId: string; agentId: string } | null;
}
