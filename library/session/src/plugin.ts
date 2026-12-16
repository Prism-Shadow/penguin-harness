/**
 * Session package code plugin (`@prismshadow/penguin-library-session`):
 * provides `SdkAgentModule` (`CoreSdkAgentAcquisition`) implementing `SdkAgentAcquisition`.
 * Opens an existing Agent on disk without initializing a missing Agent or importing server/HMR/HTTP/DB.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { Component, Module, type Opaque } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import {
  Agent,
  agentDir,
  assertValidId,
  ensureDataRootLayout,
  loadAgentState,
  loadProjectConfig,
  systemConfigPath,
} from "@prismshadow/penguin-core";
import {
  AgentNotFoundError,
  SdkAgentAcquisition,
  type SdkAgentBindings,
  type SdkAgentOpenTarget,
} from "./sdk-agent.js";

function isNotFoundErrno(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | null)?.code === "ENOENT";
}

async function assertExistingConfigFile(
  configPath: string,
  projectId: string,
  agentId: string,
): Promise<void> {
  let cfgStat;
  try {
    cfgStat = await fs.stat(configPath);
  } catch (err) {
    if (isNotFoundErrno(err)) throw new AgentNotFoundError(projectId, agentId);
    throw err;
  }
  if (!cfgStat.isFile()) {
    throw new Error(`Agent State config path is not a regular file: ${configPath}`);
  }
}

/**
 * Opens an existing Agent on disk and constructs a fresh SDK `Agent` bound with `bindings`.
 * Never initializes a missing Agent; throws `AgentNotFoundError` when absent.
 */
export async function openExistingSdkAgent(
  target: SdkAgentOpenTarget,
  bindings: SdkAgentBindings = {},
): Promise<Agent> {
  assertValidId("project_id", target.projectId);
  assertValidId("agent_id", target.agentId);
  const canonicalDir = path.resolve(agentDir(target.root, target.projectId, target.agentId));
  if (target.agentDir !== undefined && path.resolve(target.agentDir) !== canonicalDir) {
    throw new Error(
      `Supplied agentDir '${target.agentDir}' does not match canonical Agent directory '${canonicalDir}'`,
    );
  }
  await ensureDataRootLayout(target.root);

  const configPath = systemConfigPath(target.root, target.projectId, target.agentId);
  await assertExistingConfigFile(configPath, target.projectId, target.agentId);

  let state;
  try {
    state = await loadAgentState({
      root: target.root,
      projectId: target.projectId,
      agentId: target.agentId,
    });
  } catch (err) {
    // Re-check for concurrent deletion without masking damaged layouts, invalid config, or
    // operational filesystem errors.
    await assertExistingConfigFile(configPath, target.projectId, target.agentId);
    throw err;
  }

  const projectConfig = await loadProjectConfig(state.root, state.projectId);
  return new Agent(
    state,
    projectConfig,
    bindings.proxyEnv,
    bindings.controlEnv,
    bindings.pathPrepend,
    bindings.confineSpawn,
    bindings.assembly,
  );
}

@Component()
export class CoreSdkAgentAcquisition implements SdkAgentAcquisition {
  openExisting(
    target: SdkAgentOpenTarget,
    bindings?: SdkAgentBindings,
  ): Promise<Opaque<"Agent", Agent>> {
    return openExistingSdkAgent(target, bindings);
  }
}

@Module({
  children: [CoreSdkAgentAcquisition],
  exports: [SdkAgentAcquisition],
})
export class SdkAgentModule {}

export default { modules: [SdkAgentModule] } satisfies Plugin;
