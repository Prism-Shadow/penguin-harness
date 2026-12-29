/**
 * Session package code plugin (`@prismshadow/penguin-library-session`) providing `AgentOpenerModule`.
 */
import path from "node:path";
import { Component, Module } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import {
  AgentNotFoundError,
  AgentOpener,
  type AgentOpenOptions,
  type AgentSessions,
} from "./agent.js";
import { SessionSchema } from "./schema.js";

/**
 * Open an existing Agent directory and bind host callbacks without initializing state.
 *
 * Resolves `agentDir`, validates existing `agent_state/system_config.yaml`, and delegates to
 * `Agent.fromDirectory` without calling `options.projectConfig` at open time.
 */
@Component()
export class DirectoryAgentOpener implements AgentOpener {
  /**
   * Validate `agentDir` on disk and bind host callbacks without reading Project config.
   *
   * Rejects blank paths with an `Error`, raises `AgentNotFoundError` when the directory or
   * `agent_state/system_config.yaml` is missing, and propagates malformed-config or filesystem
   * errors unchanged.
   */
  async openExisting(agentDir: string, options: AgentOpenOptions = {}): Promise<AgentSessions> {
    if (!agentDir.trim()) {
      throw new Error("Agent directory path must be non-empty.");
    }
    const resolvedDir = path.resolve(agentDir);
    // Loading the opener should not initialize the Agent runtime in every Home.
    const { Agent, readExistingAgentDirState } = await import("@prismshadow/penguin-core");
    const existing = await readExistingAgentDirState(resolvedDir);
    if (existing === null) throw new AgentNotFoundError(resolvedDir);

    return Agent.fromDirectory(existing, {
      agentDir: resolvedDir,
      ...(options.projectConfig !== undefined ? { projectConfig: options.projectConfig } : {}),
      ...(options.identity !== undefined ? { identity: options.identity } : {}),
      ...(options.proxyEnv !== undefined ? { proxyEnv: options.proxyEnv } : {}),
      ...(options.controlEnv !== undefined ? { controlEnv: options.controlEnv } : {}),
      ...(options.pathPrepend !== undefined ? { pathPrepend: options.pathPrepend } : {}),
      ...(options.confineSpawn !== undefined ? { confineSpawn: options.confineSpawn } : {}),
      ...(options.restorationPolicy !== undefined
        ? { restorationPolicy: options.restorationPolicy }
        : {}),
      ...(options.assembly !== undefined ? { assembly: options.assembly } : {}),
    });
  }
}

/**
 * Export `AgentOpener` from `@prismshadow/penguin-library-session`.
 *
 * The host resolves the Agent directory and supplies any Project config reader; this module does
 * not discover Projects, initialize missing Agent directories, or own host persistence.
 */
@Module({
  children: [DirectoryAgentOpener],
  exports: [AgentOpener],
})
export class AgentOpenerModule {}

export default { modules: [SessionSchema, AgentOpenerModule] } satisfies Plugin;
