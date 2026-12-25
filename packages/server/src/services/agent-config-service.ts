/**
 * The agent-config service moved to the agent domain package
 * (@prismshadow/penguin-library-agent/agent-config-service, services+http+cli restack S3) —
 * it speaks library vocabulary and a structural paths port. This file keeps the assembly:
 * the provider binds the service's paths port to the server's `Paths` capability and provides
 * the AgentConfig mechanism, and re-exports the moved shapes for the server's own import paths.
 */
import { Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { Config, Paths } from "../hmr/capabilities.js";
import { AgentConfig } from "@prismshadow/penguin-library-agent/contract";
import {
  agentConfigFile,
  AgentConfigService,
} from "@prismshadow/penguin-library-agent/agent-config-service";

export {
  agentConfigFile,
  agentScope,
  agentVaultConfigFile,
  AgentConfigService,
} from "@prismshadow/penguin-library-agent/agent-config-service";
export type { AgentConfigView } from "@prismshadow/penguin-library-agent/types";

/** The agent-config assembly: binds the service's paths port and mounts agent scopes on Config. */
@Module()
export class AgentConfigServiceProvider {
  @Use() private readonly paths!: Paths;
  @Use() private readonly config?: Config;
  @Provide() agentConfig!: AgentConfig;
  @Provide() service!: AgentConfigService;
  private unmountConfig: (() => void) | null = null;

  setup() {
    // The service's ports are decorator-injected fields; the server binds them by hand here.
    this.service = Object.assign(new AgentConfigService(), { paths: this.paths });
    this.agentConfig = this.service;
    this.unmountConfig =
      this.config?.mount((scope) =>
        scope.length === 4 && scope[0] === "projects" && scope[2] === "agents"
          ? agentConfigFile(this.paths.root, scope[1]!, scope[3]!)
          : null,
      ) ?? null;
  }

  dispose() {
    this.unmountConfig?.();
    this.unmountConfig = null;
  }
}
