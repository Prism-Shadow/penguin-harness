/**
 * Route-level narrow structural ports for the WebUI plugin management surface.
 * Shared runtime/platform ports (`PluginProcessConfig`, `PluginHmr`, `PluginChannels`,
 * `PluginUninstallWorkbenches`, `ReassemblyChange`) live directly in
 * `@prismshadow/penguin-library-http/plugin-ports`.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { AgentConfigView } from "@prismshadow/penguin-library-agent/types";

/**
 * This server's machine identity (satisfied structurally by the host's machine identity repo):
 * the id minted on the data root's first boot, stable ever after. `plugin-modules` writes its
 * own `[plugins.<machineId>]` table with it.
 */
@Interface()
export abstract class PluginMachineId {
  abstract ownId(): string;
}

/**
 * An Agent's config service, as far as the plugin routes read it: that an Agent exists, and
 * the Skills template's placeholder write.
 */
@Interface()
export abstract class PluginAgentConfig {
  abstract requireExists(projectId: string, agentId: string): Promise<void>;
  abstract insertTemplatePlaceholder(
    projectId: string,
    agentId: string,
    feature: "vault" | "skills" | "schedules",
  ): Promise<AgentConfigView>;
}

/**
 * The session manager, as far as the plugin routes read it: an install or uninstall rebuilds
 * the Agent's cached runtimes so a running conversation picks up the change on its next Task.
 */
@Interface()
export abstract class PluginSessions {
  abstract invalidateAgentRuntimes(projectId: string, agentId: string): void;
}
